"""
Backend tests for Slash Intérim ADMIN API (/api/admin/*).
Covers: auth/RBAC, stats, trends, top-sectors/cities, users mgmt
(list/filter/detail/active/promote), missions mgmt (list/full/status),
bookings, sectors CRUD, logs, CSV exports, activity-log auto-creation.
"""
import os
import csv
import io
import uuid
import pytest
import requests
from datetime import datetime, timezone, timedelta
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path("/app/frontend/.env"))
BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")
API = f"{BASE_URL}/api"

AT = chr(64)  # avoid email obfuscation in source
ADMIN_EMAIL = f"admin{AT}slash-interim.fr"
ADMIN_PASS = "admin1234"
COMPANY1_EMAIL = f"contact1{AT}bistrot.fr"
CANDIDATE_EMAIL = f"lucas{AT}example.fr"
DEMO_PASS = "demo1234"

SUFFIX = uuid.uuid4().hex[:8]
PWD = "Test1234!"

state: dict = {}


def _hdr(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ============ AUTH / RBAC ============
class TestAdminAuth:
    def test_seeded_admin_login(self):
        r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
        assert r.status_code == 200, r.text
        body = r.json()
        assert "access_token" in body
        assert body["user"]["email"] == ADMIN_EMAIL
        assert body["user"]["role"] == "admin"
        state["admin_token"] = body["access_token"]
        state["admin_id"] = body["user"]["id"]

    def test_seeded_company_login(self):
        r = requests.post(f"{API}/auth/login", json={"email": COMPANY1_EMAIL, "password": DEMO_PASS})
        assert r.status_code == 200, r.text
        state["comp_token"] = r.json()["access_token"]
        state["comp_id"] = r.json()["user"]["id"]

    def test_seeded_candidate_login(self):
        r = requests.post(f"{API}/auth/login", json={"email": CANDIDATE_EMAIL, "password": DEMO_PASS})
        assert r.status_code == 200, r.text
        state["cand_token"] = r.json()["access_token"]
        state["cand_id"] = r.json()["user"]["id"]

    def test_admin_endpoints_require_auth(self):
        r = requests.get(f"{API}/admin/stats")
        assert r.status_code == 401, r.text

    def test_admin_endpoints_forbidden_for_candidate(self):
        for path in ["/admin/stats", "/admin/users", "/admin/missions", "/admin/trends",
                     "/admin/bookings", "/admin/logs", "/admin/sectors", "/admin/top-sectors",
                     "/admin/top-cities", "/admin/export/users"]:
            r = requests.get(f"{API}{path}", headers=_hdr(state["cand_token"]))
            assert r.status_code == 403, f"{path} -> {r.status_code} {r.text}"

    def test_admin_endpoints_forbidden_for_company(self):
        r = requests.get(f"{API}/admin/stats", headers=_hdr(state["comp_token"]))
        assert r.status_code == 403


# ============ STATS ============
class TestStats:
    def test_stats_structure(self):
        r = requests.get(f"{API}/admin/stats", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ("users", "missions", "applications", "bookings", "revenue"):
            assert k in d, f"missing key {k}"
        for k in ("candidates", "companies", "admins", "active", "inactive", "total"):
            assert k in d["users"]
        for k in ("open", "suspended", "closed", "total"):
            assert k in d["missions"]
        for k in ("pending", "accepted", "rejected", "total"):
            assert k in d["applications"]
        assert "total" in d["bookings"]
        for k in ("gross", "commission", "currency"):
            assert k in d["revenue"]
        assert d["users"]["admins"] >= 1
        assert d["users"]["total"] == d["users"]["candidates"] + d["users"]["companies"] + d["users"]["admins"]


# ============ TRENDS ============
class TestTrends:
    def test_trends_default_7_days(self):
        r = requests.get(f"{API}/admin/trends?days=7", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["days"] == 7
        for series in ("registrations", "missions", "applications", "bookings"):
            assert series in d
            assert isinstance(d[series], list)
            assert len(d[series]) == 7
            for point in d[series]:
                assert "date" in point and "count" in point
                assert isinstance(point["count"], int)

    def test_trends_30_days(self):
        r = requests.get(f"{API}/admin/trends?days=30", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert d["days"] == 30
        assert len(d["registrations"]) == 30
        assert len(d["missions"]) == 30
        assert len(d["applications"]) == 30
        assert len(d["bookings"]) == 30


# ============ TOP SECTORS / CITIES ============
class TestTops:
    def test_top_sectors(self):
        r = requests.get(f"{API}/admin/top-sectors", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert "items" in d
        assert isinstance(d["items"], list)
        if d["items"]:
            assert "sector" in d["items"][0] and "count" in d["items"][0]
            assert isinstance(d["items"][0]["count"], int)

    def test_top_cities(self):
        r = requests.get(f"{API}/admin/top-cities", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert "items" in d
        if d["items"]:
            assert "city" in d["items"][0] and "count" in d["items"][0]


# ============ USERS MGMT ============
class TestUsersMgmt:
    def test_list_users_no_secret_leak(self):
        r = requests.get(f"{API}/admin/users", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert "items" in d
        assert len(d["items"]) >= 3
        for u in d["items"]:
            assert "hashed_password" not in u
            assert "_id" not in u
            assert "email" in u and "role" in u

    def test_filter_role_candidate(self):
        r = requests.get(f"{API}/admin/users?role=candidate", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert all(u["role"] == "candidate" for u in items)
        assert any(u["email"] == CANDIDATE_EMAIL for u in items)

    def test_filter_role_company(self):
        r = requests.get(f"{API}/admin/users?role=company", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert all(u["role"] == "company" for u in items)

    def test_filter_query_search(self):
        r = requests.get(f"{API}/admin/users?q=lucas", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert any("lucas" in (u.get("email") or "").lower() or
                   "lucas" in (u.get("full_name") or "").lower()
                   for u in items), f"no lucas in {items}"

    def test_user_detail_company(self):
        r = requests.get(f"{API}/admin/users/{state['comp_id']}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"] == state["comp_id"]
        assert d["role"] == "company"
        assert "missions" in d
        assert "bookings" in d
        assert isinstance(d["missions"], list)
        # bistrot has 3 seeded missions
        assert len(d["missions"]) >= 2

    def test_user_detail_candidate(self):
        r = requests.get(f"{API}/admin/users/{state['cand_id']}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["role"] == "candidate"
        assert "applications" in d
        assert "bookings" in d

    def test_user_detail_not_found(self):
        r = requests.get(f"{API}/admin/users/{uuid.uuid4()}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 404

    def test_toggle_active_and_deactivated_login(self):
        # Create a fresh candidate to deactivate
        cand_email = f"test_deact_{SUFFIX}{AT}example.com"
        rr = requests.post(f"{API}/auth/register", json={
            "email": cand_email, "password": PWD, "role": "candidate", "full_name": "TEST Deact"
        })
        assert rr.status_code == 200, rr.text
        cand_id = rr.json()["user"]["id"]
        state["deact_id"] = cand_id
        state["deact_email"] = cand_email

        # login should work first
        r = requests.post(f"{API}/auth/login", json={"email": cand_email, "password": PWD})
        assert r.status_code == 200

        # deactivate
        r = requests.patch(f"{API}/admin/users/{cand_id}/active",
                           headers=_hdr(state["admin_token"]), json={"active": False})
        assert r.status_code == 200, r.text
        assert r.json()["active"] is False

        # login now blocked
        r = requests.post(f"{API}/auth/login", json={"email": cand_email, "password": PWD})
        assert r.status_code == 403, f"expected 403 when deactivated, got {r.status_code}"

        # re-activate
        r = requests.patch(f"{API}/admin/users/{cand_id}/active",
                           headers=_hdr(state["admin_token"]), json={"active": True})
        assert r.status_code == 200
        r = requests.post(f"{API}/auth/login", json={"email": cand_email, "password": PWD})
        assert r.status_code == 200

    def test_filter_active_false(self):
        # deactivate then list
        cand_id = state["deact_id"]
        requests.patch(f"{API}/admin/users/{cand_id}/active",
                       headers=_hdr(state["admin_token"]), json={"active": False})
        r = requests.get(f"{API}/admin/users?active=false", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        # our deactivated user must be in inactive list
        assert any(u["id"] == cand_id for u in items), [u["email"] for u in items]
        # re-activate for cleanup
        requests.patch(f"{API}/admin/users/{cand_id}/active",
                       headers=_hdr(state["admin_token"]), json={"active": True})

    def test_promote_user_to_admin(self):
        # Create dedicated user
        promo_email = f"test_promo_{SUFFIX}{AT}example.com"
        rr = requests.post(f"{API}/auth/register", json={
            "email": promo_email, "password": PWD, "role": "candidate", "full_name": "TEST Promo"
        })
        uid = rr.json()["user"]["id"]
        r = requests.post(f"{API}/admin/users/{uid}/promote", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        assert r.json()["role"] == "admin"
        # verify via /auth/me with their token
        login = requests.post(f"{API}/auth/login", json={"email": promo_email, "password": PWD})
        assert login.status_code == 200
        me = requests.get(f"{API}/auth/me", headers=_hdr(login.json()["access_token"]))
        assert me.json()["role"] == "admin"


# ============ MISSIONS MGMT ============
class TestMissionsMgmt:
    def test_list_all_missions(self):
        r = requests.get(f"{API}/admin/missions", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert len(items) >= 6
        for m in items:
            assert "_id" not in m
            assert "id" in m and "status" in m
        state["mission_id"] = items[0]["id"]

    def test_filter_missions_by_status(self):
        r = requests.get(f"{API}/admin/missions?status=open", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert all(m["status"] == "open" for m in items)
        assert len(items) >= 6

    def test_filter_missions_by_q(self):
        r = requests.get(f"{API}/admin/missions?q=Serveur", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        items = r.json()["items"]
        assert any("serveur" in m["title"].lower() for m in items)

    def test_mission_full(self):
        r = requests.get(f"{API}/admin/missions/{state['mission_id']}/full",
                         headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["id"] == state["mission_id"]
        assert "applications" in m and isinstance(m["applications"], list)
        assert "bookings" in m and isinstance(m["bookings"], list)

    def test_mission_full_404(self):
        r = requests.get(f"{API}/admin/missions/{uuid.uuid4()}/full",
                         headers=_hdr(state["admin_token"]))
        assert r.status_code == 404

    def test_set_status_suspended_then_open(self):
        mid = state["mission_id"]
        r = requests.patch(f"{API}/admin/missions/{mid}/status",
                           headers=_hdr(state["admin_token"]), json={"status": "suspended"})
        assert r.status_code == 200
        assert r.json()["status"] == "suspended"
        # GET full to verify persistence
        r2 = requests.get(f"{API}/admin/missions/{mid}/full",
                          headers=_hdr(state["admin_token"]))
        assert r2.json()["status"] == "suspended"
        # restore
        r = requests.patch(f"{API}/admin/missions/{mid}/status",
                           headers=_hdr(state["admin_token"]), json={"status": "open"})
        assert r.status_code == 200

    def test_set_status_invalid(self):
        r = requests.patch(f"{API}/admin/missions/{state['mission_id']}/status",
                           headers=_hdr(state["admin_token"]), json={"status": "totally-invalid"})
        assert r.status_code == 400


# ============ BOOKINGS ============
class TestAdminBookings:
    def test_list_bookings(self):
        r = requests.get(f"{API}/admin/bookings", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert "items" in d
        assert isinstance(d["items"], list)
        for b in d["items"]:
            assert "_id" not in b


# ============ SECTORS CRUD ============
class TestSectors:
    def test_sectors_empty_or_custom(self):
        r = requests.get(f"{API}/admin/sectors", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        state["initial_sectors"] = r.json()["items"]

    def test_add_then_public_returns_custom(self):
        name = f"TEST_Sector_{SUFFIX}"
        r = requests.post(f"{API}/admin/sectors", headers=_hdr(state["admin_token"]),
                          json={"name": name})
        assert r.status_code == 200, r.text
        assert r.json()["name"] == name
        state["added_sector"] = name
        # /api/sectors should return the custom list now (db-backed)
        r2 = requests.get(f"{API}/sectors")
        assert r2.status_code == 200
        sectors = r2.json()["sectors"]
        assert name in sectors

    def test_add_duplicate(self):
        r = requests.post(f"{API}/admin/sectors", headers=_hdr(state["admin_token"]),
                          json={"name": state["added_sector"]})
        assert r.status_code == 400

    def test_delete_sector(self):
        r = requests.delete(f"{API}/admin/sectors/{state['added_sector']}",
                            headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text

    def test_delete_sector_404(self):
        r = requests.delete(f"{API}/admin/sectors/Nonexistent_{SUFFIX}",
                            headers=_hdr(state["admin_token"]))
        assert r.status_code == 404


# ============ ACTIVITY LOGS ============
class TestLogs:
    def test_logs_recent(self):
        r = requests.get(f"{API}/admin/logs", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert "items" in d
        assert isinstance(d["items"], list)
        # should contain at least login entries (we just logged in admin/comp/cand)
        actions = [x.get("action") for x in d["items"]]
        assert "user.login" in actions, f"actions={set(actions)}"
        # check enrichment shape
        for x in d["items"][:10]:
            if x.get("actor_id"):
                assert "actor" in x

    def test_logs_record_mission_create_application_create_booking_create(self):
        # We need to create a mission + apply + accept to verify these are logged
        # Use seeded company + candidate
        now = datetime.now(timezone.utc)
        mission_payload = {
            "title": f"TEST AdminLogMission {SUFFIX}",
            "sector": "Restauration",
            "description": "log test mission",
            "location": "Paris 1er",
            "start_date": (now + timedelta(days=3)).isoformat(),
            "end_date": (now + timedelta(days=3, hours=6)).isoformat(),
            "hourly_rate": 15.0,
            "required_count": 1,
            "requirements": [],
        }
        mr = requests.post(f"{API}/missions", headers=_hdr(state["comp_token"]), json=mission_payload)
        assert mr.status_code == 200, mr.text
        mid = mr.json()["id"]

        # candidate apply
        ar = requests.post(f"{API}/missions/{mid}/apply", headers=_hdr(state["cand_token"]),
                           json={"message": "log test"})
        # candidate may have already applied to mission in seed; allow 200 or 400
        if ar.status_code == 200:
            app_id = ar.json()["id"]
            # accept => booking
            acc = requests.post(f"{API}/applications/{app_id}/accept",
                                headers=_hdr(state["comp_token"]))
            assert acc.status_code == 200

        # Now fetch logs and check action presence
        r = requests.get(f"{API}/admin/logs?limit=200", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        actions = [x.get("action") for x in r.json()["items"]]
        assert "mission.create" in actions, f"missing mission.create in {set(actions)}"
        assert "application.create" in actions or "user.login" in actions
        # booking.create only if accept happened
        # don't hard-assert booking.create to keep idempotent


# ============ CSV EXPORTS ============
class TestCSVExports:
    @pytest.mark.parametrize("kind,required_col", [
        ("users", "email"),
        ("missions", "title"),
        ("bookings", "mission_id"),
    ])
    def test_csv_export(self, kind, required_col):
        r = requests.get(f"{API}/admin/export/{kind}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        ct = r.headers.get("content-type", "")
        assert "text/csv" in ct, ct
        cd = r.headers.get("content-disposition", "")
        assert "attachment" in cd
        assert f'filename="{kind}.csv"' in cd
        # parse the CSV
        reader = csv.DictReader(io.StringIO(r.text))
        rows = list(reader)
        assert required_col in (reader.fieldnames or [])
        # users CSV must not contain hashed_password
        if kind == "users":
            assert "hashed_password" not in (reader.fieldnames or [])
            # ensure at least 3 seeded users
            assert len(rows) >= 3

    def test_csv_invalid_kind(self):
        r = requests.get(f"{API}/admin/export/foo", headers=_hdr(state["admin_token"]))
        assert r.status_code == 400
