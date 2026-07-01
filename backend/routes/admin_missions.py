"""/api/admin/missions/*, /api/admin/bookings, /api/admin/sectors/*."""
from datetime import datetime, timezone
from typing import Optional
import uuid

from fastapi import Depends, HTTPException

from core import (
    _doc_in_mission_scope,
    _merge_query,
    _scope_mission_query,
    db,
    log_activity,
    require_admin,
)
from models import AdminMissionIn, BookingOut, DatesUpdate, RateUpdate, SectorIn, StatusUpdate
from services import (
    _build_app_context,
    _build_company_map,
    _enrich_application,
    _enrich_mission,
)

from routes import admin_router


# ---- Missions ----
@admin_router.get("/missions")
async def admin_missions(
    status: Optional[str] = None,
    q: Optional[str] = None,
    admin=Depends(require_admin),
):
    query: dict = {}
    if status:
        query["status"] = status
    if q:
        query["$or"] = [
            {"title": {"$regex": q, "$options": "i"}},
            {"location": {"$regex": q, "$options": "i"}},
            {"sector": {"$regex": q, "$options": "i"}},
        ]
    final = _merge_query(_scope_mission_query(admin), query)
    docs = (
        await db.missions.find(final, {"_id": 0})
        .sort("created_at", -1)
        .to_list(500)
    )
    cmap = await _build_company_map(docs)
    items = [(await _enrich_mission(d, cmap)).dict() for d in docs]
    return {"items": items}


@admin_router.post("/missions")
async def admin_create_mission(payload: AdminMissionIn, admin=Depends(require_admin)):
    company = await db.users.find_one({"id": payload.company_id})
    if not company:
        raise HTTPException(status_code=404, detail="Entreprise introuvable")
    if company.get("role") != "company":
        raise HTTPException(status_code=400, detail="L'utilisateur ciblé n'est pas une entreprise")
    mid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": mid,
        "company_id": payload.company_id,
        "title": payload.title,
        "sector": payload.sector,
        "description": payload.description,
        "location": payload.location,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "hourly_rate": payload.hourly_rate,
        "required_count": payload.required_count,
        "requirements": payload.requirements,
        "reference_contact": payload.reference_contact,
        "status": "open",
        "created_at": now,
    }
    await db.missions.insert_one(doc)
    await log_activity(
        "admin.mission.create",
        actor_id=admin["id"],
        target_type="mission",
        target_id=mid,
        meta={"title": payload.title, "company_id": payload.company_id},
    )
    return (await _enrich_mission(doc)).dict()


@admin_router.get("/missions/{mission_id}/full")
async def admin_mission_full(mission_id: str, admin=Depends(require_admin)):
    doc = await db.missions.find_one({"id": mission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    if not _doc_in_mission_scope(doc, admin):
        raise HTTPException(status_code=404, detail="Mission introuvable")
    mission = (await _enrich_mission(doc)).dict()
    apps = (
        await db.applications.find({"mission_id": mission_id}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    bookings = (
        await db.bookings.find({"mission_id": mission_id}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    mmap, cmap = await _build_app_context(apps)
    mission["applications"] = [
        (await _enrich_application(a, mmap, cmap)).dict() for a in apps
    ]
    mission["bookings"] = [BookingOut(**b).dict() for b in bookings]
    return mission


@admin_router.patch("/missions/{mission_id}/status")
async def admin_set_mission_status(
    mission_id: str, payload: StatusUpdate, admin=Depends(require_admin)
):
    if payload.status not in ("open", "suspended", "closed"):
        raise HTTPException(status_code=400, detail="Statut invalide")
    res = await db.missions.update_one(
        {"id": mission_id}, {"$set": {"status": payload.status}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity(
        "admin.mission.status",
        actor_id=admin["id"],
        target_type="mission",
        target_id=mission_id,
        meta={"status": payload.status},
    )
    return {"ok": True, "status": payload.status}


@admin_router.patch("/missions/{mission_id}/rate")
async def admin_set_mission_rate(
    mission_id: str, payload: RateUpdate, admin=Depends(require_admin)
):
    res = await db.missions.update_one(
        {"id": mission_id}, {"$set": {"hourly_rate": payload.hourly_rate}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity(
        "admin.mission.rate",
        actor_id=admin["id"],
        target_type="mission",
        target_id=mission_id,
        meta={"hourly_rate": payload.hourly_rate},
    )
    return {"ok": True, "hourly_rate": payload.hourly_rate}


@admin_router.patch("/missions/{mission_id}/dates")
async def admin_set_mission_dates(
    mission_id: str, payload: DatesUpdate, admin=Depends(require_admin)
):
    if payload.end_date < payload.start_date:
        raise HTTPException(
            status_code=400,
            detail="La date de fin doit être postérieure ou égale à la date de début.",
        )
    res = await db.missions.update_one(
        {"id": mission_id},
        {"$set": {
            "start_date": payload.start_date,
            "end_date": payload.end_date,
        }},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity(
        "admin.mission.dates",
        actor_id=admin["id"],
        target_type="mission",
        target_id=mission_id,
        meta={
            "start_date": payload.start_date.isoformat(),
            "end_date": payload.end_date.isoformat(),
        },
    )
    return {
        "ok": True,
        "start_date": payload.start_date.isoformat(),
        "end_date": payload.end_date.isoformat(),
    }


# ---- Bookings ----
@admin_router.get("/bookings")
async def admin_bookings(q: Optional[str] = None, admin=Depends(require_admin)):
    query: dict = {}
    if q:
        query["$or"] = [
            {"mission_title": {"$regex": q, "$options": "i"}},
            {"candidate_name": {"$regex": q, "$options": "i"}},
            {"company_name": {"$regex": q, "$options": "i"}},
            {"location": {"$regex": q, "$options": "i"}},
        ]
    final = _merge_query(_scope_mission_query(admin), query)
    docs = (
        await db.bookings.find(final, {"_id": 0})
        .sort("start_date", -1)
        .to_list(500)
    )
    return {"items": [BookingOut(**d).dict() for d in docs]}


# ---- Sectors ----
@admin_router.get("/sectors")
async def admin_sectors_list():
    docs = await db.sectors.find({}, {"_id": 0}).sort("name", 1).to_list(100)
    return {"items": docs}


@admin_router.post("/sectors")
async def admin_sector_add(payload: SectorIn, admin=Depends(require_admin)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Nom requis")
    if await db.sectors.find_one({"name": name}):
        raise HTTPException(status_code=400, detail="Ce secteur existe déjà")
    await db.sectors.insert_one({
        "id": str(uuid.uuid4()),
        "name": name,
        "created_at": datetime.now(timezone.utc),
    })
    await log_activity(
        "admin.sector.add", actor_id=admin["id"], target_type="sector", meta={"name": name}
    )
    return {"ok": True, "name": name}


@admin_router.delete("/sectors/{name}")
async def admin_sector_delete(name: str, admin=Depends(require_admin)):
    res = await db.sectors.delete_one({"name": name})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Secteur introuvable")
    await log_activity(
        "admin.sector.delete", actor_id=admin["id"], target_type="sector", meta={"name": name}
    )
    return {"ok": True}
