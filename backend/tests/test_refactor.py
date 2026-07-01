"""
Post-refactor regression tests for Slash Intérim API.

Verifies EVERY endpoint listed in the refactor review request behaves
identically to the previous monolithic server.py. Zero 500s expected.

Grouping mirrors the review-request checklist (1..11).
"""
from __future__ import annotations

import csv
import io
import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests
from dotenv import load_dotenv

load_dotenv(Path("/app/frontend/.env"))
BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")
API = f"{BASE_URL}/api"

AT = chr(64)
ADMIN_EMAIL = f"admin{AT}slash-interim.fr"
ADMIN_PASS = "admin1234"
SUFFIX = uuid.uuid4().hex[:8]
PWD = "Test1234!"

CAND_EMAIL = f"test_ref_cand_{SUFFIX}{AT}example.com"
COMP_EMAIL = f"test_ref_comp_{SUFFIX}{AT}example.com"

state: dict = {}


def _hdr(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def _past_monday_this_month() -> datetime:
    """Return a Monday 00:00 UTC in the current month, in the past."""
    now = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    # find the most recent Monday <= today
    monday = now - timedelta(days=now.weekday())
    if monday.month != now.month:
        # first monday of the current month (may be in the future if month starts on Tue+)
        first = now.replace(day=1)
        # offset from that date to next Monday
        offset = (7 - first.weekday()) % 7
        monday = first + timedelta(days=offset)
    return monday.replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=timezone.utc)


# ============================================================
# 1. HEALTH
# ============================================================
class TestHealth:
    def test_root(self):
        r = requests.get(f"{API}/")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d == {"app": "Slash Intérim API", "status": "ok"}


# ============================================================
# 2. AUTH & PROFILE
# ============================================================
class TestAuth:
    def test_register_candidate(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": CAND_EMAIL, "password": PWD, "role": "candidate",
            "full_name": "TEST Refactor Cand", "city": "Paris",
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert "access_token" in body
        assert body["user"]["role"] == "candidate"
        assert body["user"]["email"] == CAND_EMAIL.lower()
        assert "_id" not in body["user"]
        state["cand_token"] = body["access_token"]
        state["cand_id"] = body["user"]["id"]

    def test_admin_login(self):
        r = requests.post(f"{API}/auth/login", json={
            "email": ADMIN_EMAIL, "password": ADMIN_PASS,
        })
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["user"]["role"] == "admin"
        assert body["user"]["email"] == ADMIN_EMAIL
        assert "access_token" in body
        state["admin_token"] = body["access_token"]
        state["admin_id"] = body["user"]["id"]

    def test_auth_me(self):
        r = requests.get(f"{API}/auth/me", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["role"] == "admin"
        assert d["id"] == state["admin_id"]
        assert "_id" not in d
        assert "hashed_password" not in d

    def test_auth_me_unauthorized(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_profile_patch(self):
        new_name = f"TEST Refactor Renamed {SUFFIX}"
        r = requests.patch(
            f"{API}/profile", headers=_hdr(state["cand_token"]),
            json={"full_name": new_name},
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["full_name"] == new_name
        assert d["id"] == state["cand_id"]
        # verify persistence
        me = requests.get(f"{API}/auth/me", headers=_hdr(state["cand_token"]))
        assert me.json()["full_name"] == new_name


# ============================================================
# 3. MISSIONS (as company)
# ============================================================
class TestMissions:
    def test_register_company(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": COMP_EMAIL, "password": PWD, "role": "company",
            "company_name": f"TEST Refactor Co {SUFFIX}", "city": "Lyon",
        })
        assert r.status_code == 200, r.text
        state["comp_token"] = r.json()["access_token"]
        state["comp_id"] = r.json()["user"]["id"]

    def test_company_login(self):
        r = requests.post(f"{API}/auth/login", json={"email": COMP_EMAIL, "password": PWD})
        assert r.status_code == 200
        state["comp_token"] = r.json()["access_token"]

    def test_create_mission(self):
        now = datetime.now(timezone.utc)
        payload = {
            "title": f"TEST Refactor Mission {SUFFIX}",
            "sector": "Restauration",
            "description": "Refactor regression mission",
            "location": "Paris 1er",
            "start_date": (now + timedelta(days=3)).isoformat(),
            "end_date": (now + timedelta(days=3, hours=6)).isoformat(),
            "hourly_rate": 25.0,
            "required_count": 2,
            "requirements": ["Refactor check"],
        }
        r = requests.post(f"{API}/missions", headers=_hdr(state["comp_token"]), json=payload)
        assert r.status_code == 200, r.text
        m = r.json()
        assert m["title"] == payload["title"]
        assert m["company_id"] == state["comp_id"]
        assert m["status"] == "open"
        assert "_id" not in m
        state["mission_id"] = m["id"]

    def test_public_list_missions_includes(self):
        r = requests.get(f"{API}/missions")
        assert r.status_code == 200
        data = r.json()
        assert any(m["id"] == state["mission_id"] for m in data)

    def test_get_mission_detail(self):
        r = requests.get(f"{API}/missions/{state['mission_id']}")
        assert r.status_code == 200
        m = r.json()
        assert m["id"] == state["mission_id"]
        assert m["company_name"] is not None
        assert "_id" not in m

    def test_missions_mine(self):
        r = requests.get(f"{API}/missions/mine/list", headers=_hdr(state["comp_token"]))
        assert r.status_code == 200
        data = r.json()
        assert any(m["id"] == state["mission_id"] for m in data)


# ============================================================
# 4. SECTORS
# ============================================================
class TestSectors:
    def test_sectors(self):
        r = requests.get(f"{API}/sectors")
        assert r.status_code == 200
        d = r.json()
        assert "sectors" in d
        assert isinstance(d["sectors"], list)
        assert len(d["sectors"]) >= 1


# ============================================================
# 5. APPLICATIONS & BOOKINGS
# ============================================================
class TestApplicationsBookings:
    def test_apply(self):
        r = requests.post(
            f"{API}/missions/{state['mission_id']}/apply",
            headers=_hdr(state["cand_token"]),
            json={"message": "Refactor apply"},
        )
        assert r.status_code == 200, r.text
        a = r.json()
        assert a["mission_id"] == state["mission_id"]
        assert a["candidate_id"] == state["cand_id"]
        assert a["status"] == "pending"
        assert "_id" not in a
        state["app_id"] = a["id"]

    def test_applications_me(self):
        r = requests.get(f"{API}/applications/me", headers=_hdr(state["cand_token"]))
        assert r.status_code == 200
        data = r.json()
        assert any(x["id"] == state["app_id"] for x in data)

    def test_mission_applications_as_company(self):
        r = requests.get(
            f"{API}/missions/{state['mission_id']}/applications",
            headers=_hdr(state["comp_token"]),
        )
        assert r.status_code == 200
        data = r.json()
        assert any(a["id"] == state["app_id"] for a in data)

    def test_accept_returns_booking(self):
        r = requests.post(
            f"{API}/applications/{state['app_id']}/accept",
            headers=_hdr(state["comp_token"]),
        )
        assert r.status_code == 200, r.text
        b = r.json()
        assert b["mission_id"] == state["mission_id"]
        assert b["candidate_id"] == state["cand_id"]
        assert b["company_id"] == state["comp_id"]
        assert b["status"] == "confirmed"
        assert "_id" not in b
        state["booking_id"] = b["id"]

    def test_bookings_me_candidate(self):
        r = requests.get(f"{API}/bookings/me", headers=_hdr(state["cand_token"]))
        assert r.status_code == 200
        assert any(b["id"] == state["booking_id"] for b in r.json())

    def test_bookings_me_company(self):
        r = requests.get(f"{API}/bookings/me", headers=_hdr(state["comp_token"]))
        assert r.status_code == 200
        assert any(b["id"] == state["booking_id"] for b in r.json())


# ============================================================
# 6. TIMESHEETS
# ============================================================
class TestTimesheets:
    def test_create_draft(self):
        monday = _past_monday_this_month()
        state["ts_monday"] = monday
        payload = {
            "mission_id": state["mission_id"],
            "week_start": monday.isoformat(),
            "hours_by_day": [7.0, 7.0, 7.0, 7.0, 7.0, 0.0, 0.0],
            "notes": "Refactor draft",
        }
        r = requests.post(f"{API}/timesheets", headers=_hdr(state["cand_token"]), json=payload)
        assert r.status_code == 200, r.text
        ts = r.json()
        assert ts["mission_id"] == state["mission_id"]
        assert ts["candidate_id"] == state["cand_id"]
        assert ts["status"] == "draft"
        assert ts["total_hours"] == 35.0
        assert "_id" not in ts
        state["ts_id"] = ts["id"]

    def test_timesheets_me(self):
        r = requests.get(f"{API}/timesheets/me", headers=_hdr(state["cand_token"]))
        assert r.status_code == 200
        items = r.json()
        found = next((x for x in items if x["id"] == state["ts_id"]), None)
        assert found is not None
        assert found["status"] == "draft"

    def test_submit(self):
        r = requests.post(
            f"{API}/timesheets/{state['ts_id']}/submit",
            headers=_hdr(state["cand_token"]),
        )
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "submitted"

    def test_validate_by_company(self):
        r = requests.patch(
            f"{API}/timesheets/{state['ts_id']}/validate",
            headers=_hdr(state["comp_token"]),
            json={"status": "validated"},
        )
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "validated"

    def test_repost_validated_conflict(self):
        monday = state["ts_monday"]
        payload = {
            "mission_id": state["mission_id"],
            "week_start": monday.isoformat(),
            "hours_by_day": [1.0, 2.0, 3.0, 4.0, 5.0, 0.0, 0.0],
            "notes": "should be blocked",
        }
        r = requests.post(f"{API}/timesheets", headers=_hdr(state["cand_token"]), json=payload)
        assert r.status_code == 409, f"got {r.status_code}: {r.text}"
        assert "validé" in r.json().get("detail", "").lower()


# ============================================================
# 7. ADMIN DASHBOARD & USERS
# ============================================================
class TestAdminDashboard:
    def test_stats(self):
        r = requests.get(f"{API}/admin/stats", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        for k in ("users", "missions", "applications", "bookings", "revenue"):
            assert k in d

    def test_trends(self):
        r = requests.get(f"{API}/admin/trends?days=7", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert d["days"] == 7
        assert len(d["registrations"]) == 7

    def test_top_sectors(self):
        r = requests.get(f"{API}/admin/top-sectors", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert "items" in r.json()

    def test_top_cities(self):
        r = requests.get(f"{API}/admin/top-cities", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert "items" in r.json()

    def test_logs(self):
        r = requests.get(f"{API}/admin/logs?limit=5", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert "items" in r.json()

    def test_admin_users_list(self):
        r = requests.get(f"{API}/admin/users", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert "items" in d
        assert any(u["id"] == state["cand_id"] for u in d["items"])
        for u in d["items"]:
            assert "hashed_password" not in u
            assert "_id" not in u

    def test_admin_user_detail(self):
        r = requests.get(f"{API}/admin/users/{state['cand_id']}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        assert d["id"] == state["cand_id"]
        assert d["role"] == "candidate"
        assert "applications" in d
        assert "bookings" in d

    def test_admin_user_toggle_active(self):
        r = requests.patch(
            f"{API}/admin/users/{state['cand_id']}/active",
            headers=_hdr(state["admin_token"]),
            json={"active": False},
        )
        assert r.status_code == 200
        assert r.json()["active"] is False
        # re-activate
        r = requests.patch(
            f"{API}/admin/users/{state['cand_id']}/active",
            headers=_hdr(state["admin_token"]),
            json={"active": True},
        )
        assert r.status_code == 200

    def test_admin_users_create_and_promote(self):
        email = f"test_ref_promo_{SUFFIX}{AT}example.com"
        r = requests.post(
            f"{API}/admin/users",
            headers=_hdr(state["admin_token"]),
            json={
                "email": email, "password": PWD, "role": "candidate",
                "full_name": "TEST Promo",
            },
        )
        assert r.status_code == 200, r.text
        uid = r.json()["id"]
        # promote
        r2 = requests.post(
            f"{API}/admin/users/{uid}/promote", headers=_hdr(state["admin_token"])
        )
        assert r2.status_code == 200
        assert r2.json()["role"] == "admin"


# ============================================================
# 8. ADMIN MISSIONS
# ============================================================
class TestAdminMissions:
    def test_admin_missions_list(self):
        r = requests.get(f"{API}/admin/missions", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert any(m["id"] == state["mission_id"] for m in r.json()["items"])

    def test_admin_missions_create(self):
        now = datetime.now(timezone.utc)
        r = requests.post(
            f"{API}/admin/missions",
            headers=_hdr(state["admin_token"]),
            json={
                "company_id": state["comp_id"],
                "title": f"TEST Admin Mission {SUFFIX}",
                "sector": "Logistique",
                "description": "Admin-created",
                "location": "Paris",
                "start_date": (now + timedelta(days=5)).isoformat(),
                "end_date": (now + timedelta(days=6)).isoformat(),
                "hourly_rate": 22.0,
                "required_count": 1,
                "requirements": [],
            },
        )
        assert r.status_code == 200, r.text
        state["admin_mission_id"] = r.json()["id"]

    def test_admin_mission_status(self):
        r = requests.patch(
            f"{API}/admin/missions/{state['admin_mission_id']}/status",
            headers=_hdr(state["admin_token"]),
            json={"status": "suspended"},
        )
        assert r.status_code == 200
        assert r.json()["status"] == "suspended"

    def test_admin_mission_rate(self):
        r = requests.patch(
            f"{API}/admin/missions/{state['admin_mission_id']}/rate",
            headers=_hdr(state["admin_token"]),
            json={"hourly_rate": 30.0},
        )
        assert r.status_code == 200
        assert r.json()["hourly_rate"] == 30.0

    def test_admin_mission_dates(self):
        now = datetime.now(timezone.utc)
        r = requests.patch(
            f"{API}/admin/missions/{state['admin_mission_id']}/dates",
            headers=_hdr(state["admin_token"]),
            json={
                "start_date": (now + timedelta(days=7)).isoformat(),
                "end_date": (now + timedelta(days=8)).isoformat(),
            },
        )
        assert r.status_code == 200

    def test_admin_mission_full(self):
        r = requests.get(
            f"{API}/admin/missions/{state['mission_id']}/full",
            headers=_hdr(state["admin_token"]),
        )
        assert r.status_code == 200
        d = r.json()
        assert d["id"] == state["mission_id"]
        assert "applications" in d and isinstance(d["applications"], list)
        assert "bookings" in d and isinstance(d["bookings"], list)

    def test_admin_bookings(self):
        r = requests.get(f"{API}/admin/bookings", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert "items" in r.json()

    def test_admin_sectors_crud(self):
        name = f"TEST_RefSector_{SUFFIX}"
        r = requests.post(f"{API}/admin/sectors", headers=_hdr(state["admin_token"]),
                          json={"name": name})
        assert r.status_code == 200, r.text
        # list
        r2 = requests.get(f"{API}/admin/sectors", headers=_hdr(state["admin_token"]))
        assert r2.status_code == 200
        assert any(s.get("name") == name for s in r2.json()["items"])
        # delete
        r3 = requests.delete(f"{API}/admin/sectors/{name}", headers=_hdr(state["admin_token"]))
        assert r3.status_code == 200


# ============================================================
# 9. ADMIN TIMESHEETS & SETTINGS
# ============================================================
class TestAdminTimesheetsSettings:
    def test_admin_timesheets_list(self):
        r = requests.get(f"{API}/admin/timesheets", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        assert isinstance(r.json(), list)

    def test_admin_timesheet_patch(self):
        r = requests.patch(
            f"{API}/admin/timesheets/{state['ts_id']}",
            headers=_hdr(state["admin_token"]),
            json={"status": "validated", "notes": "admin note"},
        )
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "validated"

    def test_admin_get_settings(self):
        r = requests.get(f"{API}/admin/settings", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        d = r.json()
        for k in ("commission_coefficient", "daily_hours", "weekly_hours"):
            assert k in d

    def test_admin_patch_settings(self):
        r = requests.patch(
            f"{API}/admin/settings",
            headers=_hdr(state["admin_token"]),
            json={"commission_coefficient": 2.0},
        )
        assert r.status_code == 200, r.text
        assert r.json()["commission_coefficient"] == 2.0

    def test_admin_billing_settings(self):
        r = requests.get(f"{API}/admin/billing-settings", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200
        assert isinstance(r.json(), dict)

    def test_admin_patch_billing_settings(self):
        r = requests.patch(
            f"{API}/admin/billing-settings",
            headers=_hdr(state["admin_token"]),
            json={"payment_terms_days": 30, "vat_rate": 0.20},
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("payment_terms_days") == 30


# ============================================================
# 10. ADMIN INVOICES
# ============================================================
class TestAdminInvoices:
    def _current_month(self) -> str:
        now = datetime.now(timezone.utc)
        return f"{now.year:04d}-{now.month:02d}"

    def test_generate_invoices(self):
        month = self._current_month()
        r = requests.post(
            f"{API}/admin/invoices/generate",
            headers=_hdr(state["admin_token"]),
            json={"month": month, "company_id": state["comp_id"]},
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert "created" in d and "count" in d
        state["invoice_month"] = month

    def test_list_invoices(self):
        r = requests.get(f"{API}/admin/invoices", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        items = r.json()
        # find our company's invoice
        mine = [i for i in items if i["company_id"] == state["comp_id"]]
        assert len(mine) >= 1, f"no invoice for company {state['comp_id']}: {items}"
        state["invoice_id"] = mine[0]["id"]

    def test_invoice_status_issued(self):
        r = requests.patch(
            f"{API}/admin/invoices/{state['invoice_id']}/status",
            headers=_hdr(state["admin_token"]),
            json={"status": "issued"},
        )
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "issued"

    def test_invoice_status_paid(self):
        r = requests.patch(
            f"{API}/admin/invoices/{state['invoice_id']}/status",
            headers=_hdr(state["admin_token"]),
            json={"status": "paid"},
        )
        assert r.status_code == 200
        assert r.json()["status"] == "paid"

    def test_invoices_me_as_company(self):
        r = requests.get(f"{API}/invoices/me", headers=_hdr(state["comp_token"]))
        assert r.status_code == 200
        items = r.json()
        assert any(i["id"] == state["invoice_id"] for i in items)

    def test_invoice_by_id_admin(self):
        r = requests.get(
            f"{API}/invoices/{state['invoice_id']}",
            headers=_hdr(state["admin_token"]),
        )
        assert r.status_code == 200
        assert r.json()["id"] == state["invoice_id"]

    def test_invoice_by_id_company(self):
        r = requests.get(
            f"{API}/invoices/{state['invoice_id']}",
            headers=_hdr(state["comp_token"]),
        )
        assert r.status_code == 200
        assert r.json()["id"] == state["invoice_id"]

    def test_invoice_pdf(self):
        r = requests.get(
            f"{API}/invoices/{state['invoice_id']}/pdf",
            headers=_hdr(state["admin_token"]),
        )
        assert r.status_code == 200, r.text
        ct = r.headers.get("content-type", "")
        assert "text/html" in ct, ct
        assert "Facture" in r.text


# ============================================================
# 11. ADMIN CSV EXPORT
# ============================================================
class TestAdminExport:
    @pytest.mark.parametrize("kind,required_col", [
        ("users", "email"),
        ("missions", "title"),
        ("bookings", "mission_id"),
    ])
    def test_export_basic(self, kind, required_col):
        r = requests.get(f"{API}/admin/export/{kind}", headers=_hdr(state["admin_token"]))
        assert r.status_code == 200, r.text
        ct = r.headers.get("content-type", "")
        assert "text/csv" in ct.lower(), ct
        # strip potential BOM before parsing
        text = r.text.lstrip("\ufeff")
        reader = csv.DictReader(io.StringIO(text))
        assert required_col in (reader.fieldnames or [])

    def test_export_timesheets_current_month(self):
        now = datetime.now(timezone.utc)
        month = f"{now.year:04d}-{now.month:02d}"
        r = requests.get(
            f"{API}/admin/export/timesheets?status=validated&month={month}",
            headers=_hdr(state["admin_token"]),
        )
        assert r.status_code == 200, r.text
        ct = r.headers.get("content-type", "")
        assert "text/csv" in ct.lower()
        # timesheets CSV starts with BOM
        assert r.text.startswith("\ufeff"), "expected BOM for excel compatibility"

    def test_export_invalid_kind_400(self):
        r = requests.get(f"{API}/admin/export/invalid", headers=_hdr(state["admin_token"]))
        assert r.status_code == 400, r.text
