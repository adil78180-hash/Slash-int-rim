"""/api/availabilities/* — dispos intérimaire."""
from datetime import datetime, timezone
from typing import List
import uuid

from fastapi import Depends, HTTPException

from core import db, get_current_user, log_activity, require_admin
from models import AvailabilityIn, AvailabilityOut

from routes import admin_router, api_router


async def _to_out(doc: dict) -> AvailabilityOut:
    cand = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0, "full_name": 1, "email": 1}) or {}
    return AvailabilityOut(
        id=doc["id"],
        candidate_id=doc["candidate_id"],
        candidate_name=cand.get("full_name") or cand.get("email"),
        start_date=doc["start_date"],
        end_date=doc["end_date"],
        kind=doc.get("kind", "available"),
        note=doc.get("note"),
        created_at=doc["created_at"],
    )


@api_router.post("/availabilities", response_model=AvailabilityOut)
async def add_availability(payload: AvailabilityIn, user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="end_date doit être >= start_date")
    if payload.kind not in {"available", "unavailable"}:
        raise HTTPException(status_code=400, detail="kind invalide")
    now = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "candidate_id": user["id"],
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "kind": payload.kind,
        "note": payload.note,
        "created_at": now,
    }
    await db.availabilities.insert_one(doc)
    await log_activity(
        "availability.add", actor_id=user["id"],
        target_type="availability", target_id=doc["id"],
        meta={"kind": payload.kind},
    )
    return await _to_out(doc)


@api_router.get("/availabilities/me", response_model=List[AvailabilityOut])
async def my_availabilities(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    docs = await db.availabilities.find({"candidate_id": user["id"]}, {"_id": 0}).sort("start_date", 1).to_list(200)
    return [await _to_out(d) for d in docs]


@api_router.delete("/availabilities/{a_id}")
async def delete_availability(a_id: str, user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    res = await db.availabilities.delete_one({"id": a_id, "candidate_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Créneau introuvable")
    return {"ok": True}


@admin_router.get("/availabilities/{candidate_id}", response_model=List[AvailabilityOut])
async def admin_candidate_availabilities(candidate_id: str, admin=Depends(require_admin)):
    docs = await db.availabilities.find({"candidate_id": candidate_id}, {"_id": 0}).sort("start_date", 1).to_list(500)
    return [await _to_out(d) for d in docs]
