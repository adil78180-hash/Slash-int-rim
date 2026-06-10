"""
Backend tests for Slash Intérim API.
Covers auth, missions, applications, bookings, profile.
"""
import os
import uuid
import time
import pytest
import requests
from datetime import datetime, timezone, timedelta

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")
API = f"{BASE_URL}/api"

# unique suffix to keep test data isolated
SUFFIX = uuid.uuid4().hex[:8]
CAND_EMAIL = f"test_cand_{SUFFIX}@example.com"
COMP_EMAIL = f"test_comp_{SUFFIX}@example.com"
PWD = "Test1234!"


# ---------- shared state ----------
state: dict = {}


def _auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ---------- Health ----------
class TestHealth:
    def test_root(self):
        r = requests.get(f"{API}/")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("status") == "ok"
        assert "Slash" in data.get("app", "")

    def test_sectors(self):
        r = requests.get(f"{API}/sectors")
        assert r.status_code == 200
        sectors = r.json()["sectors"]
        assert isinstance(sectors, list) and len(sectors) >= 5
        assert "Restauration" in sectors


# ---------- Auth ----------
class TestAuth:
    def test_register_candidate(self):
        payload = {
            "email": CAND_EMAIL,
            "password": PWD,
            "role": "candidate",
            "full_name": "TEST Candidate",
            "city": "Paris",
        }
        r = requests.post(f"{API}/auth/register", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert "access_token" in body
        assert body["user"]["email"] == CAND_EMAIL.lower()
        assert body["user"]["role"] == "candidate"
        assert "_id" not in body["user"]
        state["cand_token"] = body["access_token"]
        state["cand_id"] = body["user"]["id"]

    def test_register_company(self):
        payload = {
            "email": COMP_EMAIL,
            "password": PWD,
            "role": "company",
            "company_name": "TEST Co",
            "city": "Lyon",
        }
        r = requests.post(f"{API}/auth/register", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["user"]["role"] == "company"
        assert body["user"]["company_name"] == "TEST Co"
        state["comp_token"] = body["access_token"]
        state["comp_id"] = body["user"]["id"]

    def test_register_duplicate_email(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": CAND_EMAIL, "password": PWD, "role": "candidate"
        })
        assert r.status_code == 400

    def test_login_success(self):
        r = requests.post(f"{API}/auth/login", json={"email": CAND_EMAIL, "password": PWD})
        assert r.status_code == 200, r.text
        body = r.json()
        assert "access_token" in body
        assert body["user"]["email"] == CAND_EMAIL.lower()

    def test_login_bad_password(self):
        r = requests.post(f"{API}/auth/login", json={"email": CAND_EMAIL, "password": "wrongpass"})
        assert r.status_code == 401

    def test_login_unknown_email(self):
        r = requests.post(f"{API}/auth/login", json={"email": f"unknown_{SUFFIX}@x.com", "password": PWD})
        assert r.status_code == 401

    def test_me_with_token(self):
        r = requests.get(f"{API}/auth/me", headers=_auth_header(state["cand_token"]))
        assert r.status_code == 200
        data = r.json()
        assert data["id"] == state["cand_id"]
        assert "_id" not in data

    def test_me_without_token(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401


# ---------- Profile ----------
class TestProfile:
    def test_update_profile(self):
        r = requests.patch(
            f"{API}/profile",
            headers=_auth_header(state["cand_token"]),
            json={"bio": "TEST bio updated", "skills": ["Service", "Caisse"], "city": "Marseille"},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["bio"] == "TEST bio updated"
        assert "Service" in data["skills"]
        assert data["city"] == "Marseille"
        # verify persistence
        r2 = requests.get(f"{API}/auth/me", headers=_auth_header(state["cand_token"]))
        assert r2.json()["bio"] == "TEST bio updated"


# ---------- Missions ----------
class TestMissionsListing:
    def test_list_missions_default(self):
        r = requests.get(f"{API}/missions")
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        # at least 6 seeded missions
        assert len(data) >= 6
        for m in data:
            assert "_id" not in m
            assert m["status"] == "open"
            assert "company_name" in m

    def test_filter_by_sector(self):
        r = requests.get(f"{API}/missions", params={"sector": "Restauration"})
        assert r.status_code == 200
        data = r.json()
        assert len(data) >= 1
        assert all(m["sector"] == "Restauration" for m in data)

    def test_filter_by_query(self):
        r = requests.get(f"{API}/missions", params={"q": "Serveur"})
        assert r.status_code == 200
        data = r.json()
        assert len(data) >= 1
        assert all("serveur" in m["title"].lower() for m in data)

    def test_filter_by_city(self):
        r = requests.get(f"{API}/missions", params={"city": "Paris"})
        assert r.status_code == 200
        data = r.json()
        assert len(data) >= 1
        assert all("paris" in m["location"].lower() for m in data)

    def test_get_single_mission(self):
        r = requests.get(f"{API}/missions")
        mid = r.json()[0]["id"]
        r2 = requests.get(f"{API}/missions/{mid}")
        assert r2.status_code == 200
        m = r2.json()
        assert m["id"] == mid
        assert m["company_name"] is not None
        assert "_id" not in m

    def test_get_mission_not_found(self):
        r = requests.get(f"{API}/missions/{uuid.uuid4()}")
        assert r.status_code == 404


class TestMissionCreation:
    def _payload(self):
        now = datetime.now(timezone.utc)
        return {
            "title": f"TEST Mission {SUFFIX}",
            "sector": "Restauration",
            "description": "Test mission description",
            "location": "Paris 1er",
            "start_date": (now + timedelta(days=3)).isoformat(),
            "end_date": (now + timedelta(days=3, hours=6)).isoformat(),
            "hourly_rate": 15.0,
            "required_count": 2,
            "requirements": ["TEST req"],
        }

    def test_create_mission_forbidden_for_candidate(self):
        r = requests.post(f"{API}/missions", headers=_auth_header(state["cand_token"]),
                          json=self._payload())
        assert r.status_code == 403

    def test_create_mission_as_company(self):
        r = requests.post(f"{API}/missions", headers=_auth_header(state["comp_token"]),
                          json=self._payload())
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["title"] == f"TEST Mission {SUFFIX}"
        assert m["company_id"] == state["comp_id"]
        assert m["status"] == "open"
        assert "_id" not in m
        state["mission_id"] = m["id"]
        # GET-verify persistence
        r2 = requests.get(f"{API}/missions/{m['id']}")
        assert r2.status_code == 200
        assert r2.json()["title"] == m["title"]

    def test_my_missions_as_company(self):
        r = requests.get(f"{API}/missions/mine/list", headers=_auth_header(state["comp_token"]))
        assert r.status_code == 200
        data = r.json()
        assert any(m["id"] == state["mission_id"] for m in data)

    def test_my_missions_forbidden_for_candidate(self):
        r = requests.get(f"{API}/missions/mine/list", headers=_auth_header(state["cand_token"]))
        assert r.status_code == 403


# ---------- Applications ----------
class TestApplications:
    def test_apply_forbidden_for_company(self):
        r = requests.post(
            f"{API}/missions/{state['mission_id']}/apply",
            headers=_auth_header(state["comp_token"]),
            json={"message": "test"},
        )
        assert r.status_code == 403

    def test_apply_as_candidate(self):
        r = requests.post(
            f"{API}/missions/{state['mission_id']}/apply",
            headers=_auth_header(state["cand_token"]),
            json={"message": "Je suis motivé"},
        )
        assert r.status_code == 200, r.text
        a = r.json()
        assert a["mission_id"] == state["mission_id"]
        assert a["candidate_id"] == state["cand_id"]
        assert a["status"] == "pending"
        assert a["mission_title"] == f"TEST Mission {SUFFIX}"
        assert "_id" not in a
        state["application_id"] = a["id"]

    def test_apply_duplicate(self):
        r = requests.post(
            f"{API}/missions/{state['mission_id']}/apply",
            headers=_auth_header(state["cand_token"]),
            json={"message": "again"},
        )
        assert r.status_code == 400

    def test_apply_mission_not_found(self):
        r = requests.post(
            f"{API}/missions/{uuid.uuid4()}/apply",
            headers=_auth_header(state["cand_token"]),
            json={},
        )
        assert r.status_code == 404

    def test_my_applications_candidate(self):
        r = requests.get(f"{API}/applications/me", headers=_auth_header(state["cand_token"]))
        assert r.status_code == 200
        data = r.json()
        assert len(data) >= 1
        item = next((x for x in data if x["id"] == state["application_id"]), None)
        assert item is not None
        assert item["mission_title"] == f"TEST Mission {SUFFIX}"
        assert item["candidate_email"] == CAND_EMAIL.lower()

    def test_my_applications_forbidden_for_company(self):
        r = requests.get(f"{API}/applications/me", headers=_auth_header(state["comp_token"]))
        assert r.status_code == 403

    def test_mission_applications_as_owner(self):
        r = requests.get(
            f"{API}/missions/{state['mission_id']}/applications",
            headers=_auth_header(state["comp_token"]),
        )
        assert r.status_code == 200
        data = r.json()
        assert any(a["id"] == state["application_id"] for a in data)

    def test_mission_applications_forbidden_for_non_owner(self):
        # Register another company
        other_email = f"test_comp2_{SUFFIX}@example.com"
        rr = requests.post(f"{API}/auth/register", json={
            "email": other_email, "password": PWD, "role": "company", "company_name": "TEST Other"
        })
        assert rr.status_code == 200
        other_token = rr.json()["access_token"]
        r = requests.get(
            f"{API}/missions/{state['mission_id']}/applications",
            headers=_auth_header(other_token),
        )
        # Non-owner: server returns 404 (mission not found / not yours)
        assert r.status_code in (403, 404)

    def test_mission_applications_forbidden_for_candidate(self):
        r = requests.get(
            f"{API}/missions/{state['mission_id']}/applications",
            headers=_auth_header(state["cand_token"]),
        )
        assert r.status_code == 403


# ---------- Accept / Reject + Bookings ----------
class TestBookings:
    def test_reject_then_re_accept_flow(self):
        # First test reject on a SECOND application from another candidate
        cand2_email = f"test_cand2_{SUFFIX}@example.com"
        rr = requests.post(f"{API}/auth/register", json={
            "email": cand2_email, "password": PWD, "role": "candidate", "full_name": "TEST C2"
        })
        cand2_token = rr.json()["access_token"]
        rr2 = requests.post(
            f"{API}/missions/{state['mission_id']}/apply",
            headers=_auth_header(cand2_token), json={"message": "hi"},
        )
        assert rr2.status_code == 200
        app2_id = rr2.json()["id"]
        # Reject
        r = requests.post(f"{API}/applications/{app2_id}/reject",
                          headers=_auth_header(state["comp_token"]))
        assert r.status_code == 200
        assert r.json().get("ok") is True
        # Verify status changed via listing
        listing = requests.get(
            f"{API}/missions/{state['mission_id']}/applications",
            headers=_auth_header(state["comp_token"]),
        ).json()
        rejected = next(a for a in listing if a["id"] == app2_id)
        assert rejected["status"] == "rejected"

    def test_accept_application_creates_booking(self):
        r = requests.post(
            f"{API}/applications/{state['application_id']}/accept",
            headers=_auth_header(state["comp_token"]),
        )
        assert r.status_code == 200, r.text
        b = r.json()
        assert b["mission_id"] == state["mission_id"]
        assert b["candidate_id"] == state["cand_id"]
        assert b["company_id"] == state["comp_id"]
        assert b["status"] == "confirmed"
        assert "_id" not in b
        state["booking_id"] = b["id"]

    def test_bookings_me_as_candidate(self):
        r = requests.get(f"{API}/bookings/me", headers=_auth_header(state["cand_token"]))
        assert r.status_code == 200
        data = r.json()
        assert any(b["id"] == state["booking_id"] for b in data)
        assert all(b["candidate_id"] == state["cand_id"] for b in data)

    def test_bookings_me_as_company(self):
        r = requests.get(f"{API}/bookings/me", headers=_auth_header(state["comp_token"]))
        assert r.status_code == 200
        data = r.json()
        assert any(b["id"] == state["booking_id"] for b in data)
        assert all(b["company_id"] == state["comp_id"] for b in data)

    def test_accept_forbidden_for_candidate(self):
        r = requests.post(
            f"{API}/applications/{state['application_id']}/accept",
            headers=_auth_header(state["cand_token"]),
        )
        assert r.status_code == 403

    def test_reject_application_not_found(self):
        r = requests.post(
            f"{API}/applications/{uuid.uuid4()}/reject",
            headers=_auth_header(state["comp_token"]),
        )
        assert r.status_code == 404


# ---------- Seeded demo accounts ----------
_AT = chr(64)  # avoid Cloudflare email obfuscation stripping @ in source


class TestSeededAccounts:
    @pytest.mark.parametrize("email", [
        f"admin{_AT}slash-interim.fr",
        f"contact1{_AT}bistrot.fr",
        f"lucas{_AT}example.fr",
    ])
    def test_seeded_login(self, email):
        pwd = "admin1234" if email.startswith("admin") else "demo1234"
        r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd})
        assert r.status_code == 200, f"{email}: {r.text}"
        body = r.json()
        assert body["user"]["email"] == email
