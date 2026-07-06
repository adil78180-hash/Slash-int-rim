"""
Backend tests for the new booking cancellation and admin contracts flow.
Covers:
- Admin bookings list
- Admin cancel booking (+ already-cancelled 400)
- Admin delete booking
- Candidate/company self-cancel of own bookings
- Candidate 403 when cancelling other's booking
- Admin contracts list, filtered by status and type
"""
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
).rstrip("/")

ADMIN_EMAIL = "admin@slash-interim.fr"
ADMIN_PASSWORD = "admin1234"
CANDIDATE_EMAIL = "test.candidat@slash.fr"
CANDIDATE_PASSWORD = "password123"


def _hdr(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def _login(email, password):
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login failed for {email}: {r.status_code} {r.text}"
    return r.json()["access_token"], r.json()["user"]


# ---------------- Session-wide fixtures ----------------
@pytest.fixture(scope="module")
def admin():
    tok, user = _login(ADMIN_EMAIL, ADMIN_PASSWORD)
    return {"token": tok, "user": user}


@pytest.fixture(scope="module")
def candidate():
    tok, user = _login(CANDIDATE_EMAIL, CANDIDATE_PASSWORD)
    return {"token": tok, "user": user}


@pytest.fixture(scope="module")
def company(admin):
    """Create a fresh company user via admin endpoint (idempotent per module)."""
    suffix = uuid.uuid4().hex[:6]
    email = f"TEST_company_{suffix}@example.com"
    payload = {
        "email": email,
        "password": "password123",
        "role": "company",
        "company_name": f"TEST Co {suffix}",
        "city": "Paris",
    }
    r = requests.post(f"{BASE_URL}/api/admin/users",
                      json=payload, headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code in (200, 201), f"create company failed: {r.status_code} {r.text}"
    tok, user = _login(email, "password123")
    return {"token": tok, "user": user, "email": email}


@pytest.fixture(scope="module")
def secondary_candidate(admin):
    """Second candidate used to verify 403 cross-cancel."""
    suffix = uuid.uuid4().hex[:6]
    email = f"TEST_cand_{suffix}@example.com"
    payload = {
        "email": email,
        "password": "password123",
        "role": "candidate",
        "full_name": f"TEST Cand {suffix}",
        "city": "Paris",
    }
    r = requests.post(f"{BASE_URL}/api/admin/users",
                      json=payload, headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code in (200, 201), f"create secondary candidate failed: {r.status_code} {r.text}"
    tok, user = _login(email, "password123")
    return {"token": tok, "user": user}


def _create_booking(admin, company, candidate_user):
    """Helper: admin creates a mission for `company`, candidate applies, admin accepts -> booking."""
    now = datetime.now(timezone.utc)
    start = now + timedelta(days=2)
    end = start + timedelta(days=5)
    mission_payload = {
        "company_id": company["user"]["id"],
        "title": f"TEST Mission {uuid.uuid4().hex[:6]}",
        "sector": "restauration",
        "description": "Booking cancel test mission",
        "location": "Paris",
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "hourly_rate": 22.0,
        "required_count": 1,
        "requirements": [],
        "motif": "accroissement_temporaire",
    }
    r = requests.post(f"{BASE_URL}/api/admin/missions",
                      json=mission_payload, headers=_hdr(admin["token"]), timeout=20)
    assert r.status_code in (200, 201), f"admin create mission: {r.status_code} {r.text}"
    mission = r.json()

    r = requests.post(f"{BASE_URL}/api/missions/{mission['id']}/apply",
                      json={"message": "hello"}, headers=_hdr(candidate_user["token"]), timeout=15)
    assert r.status_code == 200, f"apply: {r.status_code} {r.text}"
    application = r.json()

    r = requests.post(f"{BASE_URL}/api/admin/applications/{application['id']}/accept",
                      headers=_hdr(admin["token"]), timeout=20)
    assert r.status_code == 200, f"admin accept: {r.status_code} {r.text}"
    booking = r.json()
    assert booking["status"] == "confirmed"
    return booking, mission


# ---------------- 1. Admin bookings list ----------------
def test_admin_bookings_list_returns_items(admin):
    r = requests.get(f"{BASE_URL}/api/admin/bookings",
                     headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert "items" in data and isinstance(data["items"], list)


# ---------------- 2 & 3. Admin cancel booking + repeat 400 ----------------
def test_admin_cancel_and_repeat_400(admin, company, candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.post(f"{BASE_URL}/api/admin/bookings/{booking['id']}/cancel",
                      json={"reason": "TEST admin cancel"},
                      headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "cancelled"
    assert doc["cancelled_by_role"] == "admin"
    assert doc["cancel_reason"] == "TEST admin cancel"
    assert doc.get("cancelled_at")

    # Repeat -> 400 (already cancelled)
    r2 = requests.post(f"{BASE_URL}/api/admin/bookings/{booking['id']}/cancel",
                       json={"reason": "again"},
                       headers=_hdr(admin["token"]), timeout=15)
    assert r2.status_code == 400, r2.text


# ---------------- 4. Admin delete booking ----------------
def test_admin_delete_booking(admin, company, candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.delete(f"{BASE_URL}/api/admin/bookings/{booking['id']}",
                        headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200, r.text

    # Verify: subsequent cancel should 404
    r2 = requests.post(f"{BASE_URL}/api/admin/bookings/{booking['id']}/cancel",
                       json={"reason": "gone"},
                       headers=_hdr(admin["token"]), timeout=15)
    assert r2.status_code == 404


# ---------------- 5. Candidate cancels own booking ----------------
def test_candidate_self_cancel(admin, company, candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.post(f"{BASE_URL}/api/bookings/{booking['id']}/cancel",
                      json={"reason": "TEST candidate cancel"},
                      headers=_hdr(candidate["token"]), timeout=15)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "cancelled"
    assert doc["cancelled_by_role"] == "candidate"
    assert doc["cancel_reason"] == "TEST candidate cancel"


# ---------------- 6. Company cancels own booking ----------------
def test_company_self_cancel(admin, company, candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.post(f"{BASE_URL}/api/bookings/{booking['id']}/cancel",
                      json={"reason": "TEST company cancel"},
                      headers=_hdr(company["token"]), timeout=15)
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["status"] == "cancelled"
    assert doc["cancelled_by_role"] == "company"
    assert doc["cancel_reason"] == "TEST company cancel"


# ---------------- 7. Candidate cancel other's booking -> 403 ----------------
def test_candidate_cancel_other_booking_forbidden(admin, company, candidate, secondary_candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.post(f"{BASE_URL}/api/bookings/{booking['id']}/cancel",
                      json={"reason": "nope"},
                      headers=_hdr(secondary_candidate["token"]), timeout=15)
    assert r.status_code == 403, r.text


# ---------------- 8. Admin contracts list ----------------
def test_admin_contracts_list(admin):
    r = requests.get(f"{BASE_URL}/api/admin/contracts",
                     headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list)


# ---------------- 9. Admin contracts filter by status ----------------
def test_admin_contracts_filter_status(admin):
    r = requests.get(f"{BASE_URL}/api/admin/contracts?status=pending_candidate",
                     headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list)
    for c in data:
        assert c["status"] == "pending_candidate"


# ---------------- 10. Admin contracts filter by type ----------------
def test_admin_contracts_filter_type(admin):
    r = requests.get(f"{BASE_URL}/api/admin/contracts?type=mission",
                     headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list)
    for c in data:
        assert c["type"] == "mission"


# ---------------- Bonus: contract auto-generated on accept ----------------
def test_contracts_generated_on_booking(admin, company, candidate):
    booking, _ = _create_booking(admin, company, candidate)
    r = requests.get(f"{BASE_URL}/api/admin/contracts",
                     headers=_hdr(admin["token"]), timeout=15)
    assert r.status_code == 200
    contracts_for_booking = [c for c in r.json() if c.get("booking_id") == booking["id"]]
    # Expect both a mission + mise_a_disposition contract
    kinds = {c["type"] for c in contracts_for_booking}
    assert "mission" in kinds
    assert "mise_a_disposition" in kinds
