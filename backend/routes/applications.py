"""/api/missions/{id}/apply, /api/applications/*, /api/bookings/me."""
from datetime import datetime, timezone
from typing import List
import uuid

from fastapi import Depends, HTTPException

from core import db, get_current_user, log_activity
from models import ApplicationIn, ApplicationOut, BookingCancelIn, BookingOut
from services import _build_app_context, _enrich_application

from routes import api_router


@api_router.post("/missions/{mission_id}/apply", response_model=ApplicationOut)
async def apply_to_mission(
    mission_id: str, payload: ApplicationIn, user=Depends(get_current_user)
):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    mission = await db.missions.find_one({"id": mission_id})
    if not mission:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    existing = await db.applications.find_one(
        {"mission_id": mission_id, "candidate_id": user["id"]}
    )
    if existing:
        raise HTTPException(status_code=400, detail="Vous avez déjà postulé à cette mission")
    aid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": aid,
        "mission_id": mission_id,
        "candidate_id": user["id"],
        "status": "pending",
        "message": payload.message,
        "created_at": now,
    }
    await db.applications.insert_one(doc)
    await log_activity(
        "application.create",
        actor_id=user["id"],
        target_type="application",
        target_id=aid,
        meta={"mission_id": mission_id, "mission_title": mission.get("title")},
    )
    return await _enrich_application(doc)


@api_router.get("/applications/me", response_model=List[ApplicationOut])
async def my_applications(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    docs = (
        await db.applications.find({"candidate_id": user["id"]}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    mmap, cmap = await _build_app_context(docs)
    return [await _enrich_application(d, mmap, cmap) for d in docs]


@api_router.get("/missions/{mission_id}/applications", response_model=List[ApplicationOut])
async def list_mission_applications(mission_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    mission = await db.missions.find_one({"id": mission_id})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    docs = (
        await db.applications.find({"mission_id": mission_id}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    mmap, cmap = await _build_app_context(docs)
    return [await _enrich_application(d, mmap, cmap) for d in docs]


@api_router.post("/applications/{application_id}/accept", response_model=BookingOut)
async def accept_application(application_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    appli = await db.applications.find_one({"id": application_id})
    if not appli:
        raise HTTPException(status_code=404, detail="Candidature introuvable")
    mission = await db.missions.find_one({"id": appli["mission_id"]})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")

    await db.applications.update_one(
        {"id": application_id}, {"$set": {"status": "accepted"}}
    )

    bid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    candidate = await db.users.find_one({"id": appli["candidate_id"]})
    booking = {
        "id": bid,
        "mission_id": mission["id"],
        "mission_title": mission["title"],
        "candidate_id": appli["candidate_id"],
        "candidate_name": (candidate or {}).get("full_name"),
        "company_id": user["id"],
        "company_name": user.get("company_name"),
        "location": mission["location"],
        "start_date": mission["start_date"],
        "end_date": mission["end_date"],
        "hourly_rate": mission["hourly_rate"],
        "status": "confirmed",
        "created_at": now,
    }
    await db.bookings.insert_one(booking)
    # Auto-generate mission + mise-à-disposition contracts
    try:
        from services.contracts import generate_contracts_for_booking
        await generate_contracts_for_booking(booking)
    except Exception:
        pass
    await log_activity(
        "booking.create",
        actor_id=user["id"],
        target_type="booking",
        target_id=bid,
        meta={"mission_id": mission["id"], "candidate_id": appli["candidate_id"]},
    )
    return BookingOut(**{k: v for k, v in booking.items() if k != "_id"})


@api_router.post("/applications/{application_id}/reject")
async def reject_application(application_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    appli = await db.applications.find_one({"id": application_id})
    if not appli:
        raise HTTPException(status_code=404, detail="Candidature introuvable")
    mission = await db.missions.find_one({"id": appli["mission_id"]})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    await db.applications.update_one(
        {"id": application_id}, {"$set": {"status": "rejected"}}
    )
    await log_activity(
        "application.reject",
        actor_id=user["id"],
        target_type="application",
        target_id=application_id,
        meta={"mission_id": appli["mission_id"]},
    )
    return {"ok": True}


@api_router.get("/bookings/me", response_model=List[BookingOut])
async def my_bookings(user=Depends(get_current_user)):
    filt = (
        {"candidate_id": user["id"]} if user["role"] == "candidate"
        else {"company_id": user["id"]}
    )
    docs = await db.bookings.find(filt, {"_id": 0}).sort("start_date", 1).to_list(200)
    return [BookingOut(**d) for d in docs]


@api_router.post("/bookings/{booking_id}/cancel", response_model=BookingOut)
async def cancel_booking(
    booking_id: str,
    payload: BookingCancelIn,
    user=Depends(get_current_user),
):
    """Allow the company or candidate involved to cancel their own booking."""
    doc = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Réservation introuvable")

    role = user["role"]
    if role == "candidate" and doc.get("candidate_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if role == "company" and doc.get("company_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if role not in {"candidate", "company"}:
        raise HTTPException(status_code=403, detail="Réservé aux candidats et entreprises")

    if doc.get("status") == "cancelled":
        raise HTTPException(status_code=400, detail="Réservation déjà annulée")
    if doc.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Impossible d'annuler une réservation terminée")

    now = datetime.now(timezone.utc)
    update = {
        "status": "cancelled",
        "cancelled_at": now,
        "cancelled_by": user["id"],
        "cancelled_by_role": role,
        "cancel_reason": (payload.reason or "").strip() or None,
    }
    await db.bookings.update_one({"id": booking_id}, {"$set": update})
    await log_activity(
        f"booking.cancel.{role}",
        actor_id=user["id"],
        target_type="booking",
        target_id=booking_id,
        meta={"reason": update["cancel_reason"], "mission_id": doc.get("mission_id")},
    )
    fresh = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    return BookingOut(**fresh)
