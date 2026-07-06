"""/api/advances/* and /api/admin/advances/* — demandes d'acompte."""
from datetime import datetime, timezone
from typing import List, Optional
import uuid

from fastapi import Depends, HTTPException, Query

from core import db, get_current_user, log_activity, require_admin
from models import AdvanceDecisionIn, AdvanceOut, AdvanceRequestIn

from routes import admin_router, api_router

ADVANCE_STATUSES = {"pending", "approved", "refused", "paid"}


async def _to_out(doc: dict) -> AdvanceOut:
    cand = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0}) or {}
    mission_title = None
    if doc.get("mission_id"):
        m = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0, "title": 1})
        mission_title = (m or {}).get("title")
    return AdvanceOut(
        id=doc["id"],
        candidate_id=doc["candidate_id"],
        candidate_name=cand.get("full_name") or cand.get("email"),
        amount=float(doc["amount"]),
        reason=doc.get("reason"),
        mission_id=doc.get("mission_id"),
        mission_title=mission_title,
        status=doc["status"],
        notes=doc.get("notes"),
        created_at=doc["created_at"],
        decided_at=doc.get("decided_at"),
        decided_by=doc.get("decided_by"),
    )


@api_router.post("/advances", response_model=AdvanceOut)
async def request_advance(payload: AdvanceRequestIn, user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    now = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "candidate_id": user["id"],
        "amount": round(float(payload.amount), 2),
        "reason": payload.reason,
        "mission_id": payload.mission_id,
        "status": "pending",
        "created_at": now,
        "decided_at": None,
        "decided_by": None,
        "notes": None,
    }
    await db.advances.insert_one(doc)
    await log_activity(
        "advance.request",
        actor_id=user["id"],
        target_type="advance",
        target_id=doc["id"],
        meta={"amount": doc["amount"]},
    )
    return await _to_out(doc)


@api_router.get("/advances/me", response_model=List[AdvanceOut])
async def my_advances(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    docs = await db.advances.find({"candidate_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return [await _to_out(d) for d in docs]


@admin_router.get("/advances", response_model=List[AdvanceOut])
async def admin_list_advances(
    status_filter: Optional[str] = Query(None, alias="status"),
    admin=Depends(require_admin),
):
    q: dict = {}
    if status_filter and status_filter in ADVANCE_STATUSES:
        q["status"] = status_filter
    docs = await db.advances.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return [await _to_out(d) for d in docs]


@admin_router.patch("/advances/{advance_id}", response_model=AdvanceOut)
async def admin_decide_advance(
    advance_id: str, payload: AdvanceDecisionIn, admin=Depends(require_admin)
):
    if payload.status not in ADVANCE_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    doc = await db.advances.find_one({"id": advance_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Demande introuvable")
    now = datetime.now(timezone.utc)
    update = {
        "status": payload.status,
        "decided_at": now,
        "decided_by": admin["id"],
    }
    if payload.notes is not None:
        update["notes"] = payload.notes
    await db.advances.update_one({"id": advance_id}, {"$set": update})
    await log_activity(
        f"admin.advance.{payload.status}",
        actor_id=admin["id"],
        target_type="advance",
        target_id=advance_id,
        meta={"amount": doc.get("amount"), "candidate_id": doc.get("candidate_id")},
    )
    fresh = await db.advances.find_one({"id": advance_id}, {"_id": 0})
    return await _to_out(fresh)


@admin_router.delete("/advances/{advance_id}")
async def admin_delete_advance(advance_id: str, admin=Depends(require_admin)):
    res = await db.advances.delete_one({"id": advance_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Demande introuvable")
    return {"ok": True}
