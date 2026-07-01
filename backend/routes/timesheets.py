"""/api/timesheets/*."""
from datetime import datetime, timezone
from typing import List
import uuid

from fastapi import Depends, HTTPException

from core import db, get_current_user
from models import TimesheetIn, TimesheetOut, TimesheetValidateIn
from services import _monday_of, _ts_to_out

from routes import api_router


@api_router.post("/timesheets", response_model=TimesheetOut)
async def upsert_timesheet(payload: TimesheetIn, user=Depends(get_current_user)):
    if user["role"] not in ("candidate", "admin"):
        raise HTTPException(status_code=403, detail="Réservé aux candidats / admins")
    if len(payload.hours_by_day) != 7:
        raise HTTPException(status_code=400, detail="hours_by_day doit contenir 7 valeurs")
    for h in payload.hours_by_day:
        if h < 0 or h > 24:
            raise HTTPException(status_code=400, detail="Heures invalides (0-24)")
    mission = await db.missions.find_one({"id": payload.mission_id}, {"_id": 0})
    if not mission:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    monday = _monday_of(payload.week_start)
    total = round(sum(payload.hours_by_day), 2)
    now = datetime.now(timezone.utc)
    is_admin = user["role"] == "admin"

    target_candidate = user["id"]
    if is_admin and getattr(payload, "candidate_id", None):
        target_candidate = payload.candidate_id  # type: ignore

    existing = await db.timesheets.find_one(
        {
            "candidate_id": target_candidate,
            "mission_id": payload.mission_id,
            "week_start": monday,
        },
        {"_id": 0},
    )

    if existing and existing.get("status") == "validated" and not is_admin:
        raise HTTPException(
            status_code=409,
            detail="Relevé déjà validé, contactez l'admin pour modifier",
        )

    update = {
        "candidate_id": target_candidate,
        "company_id": mission["company_id"],
        "mission_id": payload.mission_id,
        "week_start": monday,
        "hours_by_day": [float(h) for h in payload.hours_by_day],
        "total_hours": total,
        "notes": payload.notes,
        "status": "draft" if not existing else existing.get("status", "draft"),
        "updated_at": now,
    }
    if not existing:
        update["id"] = str(uuid.uuid4())
        update["created_at"] = now
        update["submitted_at"] = None
        update["validated_at"] = None
        update["validated_by"] = None
    await db.timesheets.update_one(
        {
            "candidate_id": target_candidate,
            "mission_id": payload.mission_id,
            "week_start": monday,
        },
        {"$set": update},
        upsert=True,
    )
    fresh = await db.timesheets.find_one(
        {
            "candidate_id": target_candidate,
            "mission_id": payload.mission_id,
            "week_start": monday,
        },
        {"_id": 0},
    )
    return await _ts_to_out(fresh)


@api_router.post("/timesheets/{ts_id}/submit", response_model=TimesheetOut)
async def submit_timesheet(ts_id: str, user=Depends(get_current_user)):
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    if doc["candidate_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if doc.get("status") not in {"draft", "contested"}:
        raise HTTPException(status_code=400, detail=f"Statut actuel: {doc.get('status')}")
    now = datetime.now(timezone.utc)
    await db.timesheets.update_one(
        {"id": ts_id},
        {"$set": {"status": "submitted", "submitted_at": now, "updated_at": now}},
    )
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))


@api_router.get("/timesheets/me", response_model=List[TimesheetOut])
async def my_timesheets(user=Depends(get_current_user)):
    if user["role"] == "admin":
        cursor = db.timesheets.find({}, {"_id": 0}).sort("week_start", -1).limit(300)
    elif user["role"] == "company":
        cursor = (
            db.timesheets.find({"company_id": user["id"]}, {"_id": 0})
            .sort("week_start", -1)
            .limit(200)
        )
    else:
        cursor = (
            db.timesheets.find({"candidate_id": user["id"]}, {"_id": 0})
            .sort("week_start", -1)
            .limit(200)
        )
    items = []
    async for d in cursor:
        items.append(await _ts_to_out(d))
    return items


@api_router.patch("/timesheets/{ts_id}/validate", response_model=TimesheetOut)
async def company_validate_timesheet(
    ts_id: str, payload: TimesheetValidateIn, user=Depends(get_current_user)
):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    if payload.status not in {"validated", "contested"}:
        raise HTTPException(status_code=400, detail="Statut invalide")
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    if doc["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Pas votre mission")
    if doc.get("status") != "submitted":
        raise HTTPException(
            status_code=400, detail="Le relevé doit être soumis pour être validé"
        )
    now = datetime.now(timezone.utc)
    update = {
        "status": payload.status,
        "validated_at": now,
        "validated_by": user["id"],
        "updated_at": now,
    }
    if payload.notes:
        update["notes"] = payload.notes
    await db.timesheets.update_one({"id": ts_id}, {"$set": update})
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))
