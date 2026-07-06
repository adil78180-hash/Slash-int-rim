"""/api/missions/*, /api/sectors, /api/candidate/earnings, /api/settings."""
from datetime import datetime, timezone
from typing import List, Optional
import uuid

from fastapi import Depends, HTTPException

from core import db, get_current_user, log_activity
from models import MissionIn, MissionOut
from services import (
    _build_company_map,
    _enrich_mission,
    get_commission,
    get_daily_hours,
    get_weekly_hours,
)

from routes import api_router


@api_router.get("/missions", response_model=List[MissionOut])
async def list_missions(
    sector: Optional[str] = None, city: Optional[str] = None, q: Optional[str] = None
):
    query: dict = {"status": "open"}
    if sector and sector.lower() != "tous":
        query["sector"] = sector
    if city:
        query["location"] = {"$regex": city, "$options": "i"}
    if q:
        query["title"] = {"$regex": q, "$options": "i"}
    docs = await db.missions.find(query, {"_id": 0}).sort("created_at", -1).to_list(200)
    cmap = await _build_company_map(docs)
    return [await _enrich_mission(d, cmap) for d in docs]


@api_router.get("/missions/mine/list", response_model=List[MissionOut])
async def my_missions(user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    docs = (
        await db.missions.find({"company_id": user["id"]}, {"_id": 0})
        .sort("created_at", -1)
        .to_list(200)
    )
    cmap = await _build_company_map(docs)
    return [await _enrich_mission(d, cmap) for d in docs]


@api_router.get("/missions/{mission_id}", response_model=MissionOut)
async def get_mission(mission_id: str):
    doc = await db.missions.find_one({"id": mission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    return await _enrich_mission(doc)


@api_router.get("/public/missions/{mission_id}", response_model=MissionOut)
async def get_mission_public(mission_id: str):
    """Public mission endpoint — no auth required, for shareable links.

    Only returns missions whose status is ``open`` so we don't leak closed /
    suspended ones publicly.
    """
    doc = await db.missions.find_one({"id": mission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    if doc.get("status") != "open":
        raise HTTPException(status_code=404, detail="Mission plus disponible")
    return await _enrich_mission(doc)


@api_router.post("/missions", response_model=MissionOut)
async def create_mission(payload: MissionIn, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    mid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": mid,
        "company_id": user["id"],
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
        "motif": payload.motif,
        "status": "open",
        "created_at": now,
    }
    await db.missions.insert_one(doc)
    await log_activity(
        "mission.create", actor_id=user["id"], target_type="mission",
        target_id=mid, meta={"title": payload.title, "sector": payload.sector},
    )
    return await _enrich_mission(doc)


@api_router.get("/sectors")
async def get_sectors():
    docs = await db.sectors.find({}, {"_id": 0, "name": 1}).sort("name", 1).to_list(100)
    if docs:
        return {"sectors": [d["name"] for d in docs]}
    return {
        "sectors": [
            "Hôtellerie", "Restauration", "Logistique", "BTP",
            "Industrie", "Vente", "Bureau", "Santé",
        ]
    }


@api_router.get("/candidate/earnings")
async def candidate_earnings(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    coef = await get_commission()
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    bookings = await db.bookings.find({"candidate_id": user["id"]}, {"_id": 0}).to_list(500)
    by_company: dict = {}
    total_brut_month = 0.0
    total_brut_all = 0.0
    for b in bookings:
        start = b["start_date"]
        end = b["end_date"]
        if isinstance(start, str):
            start = datetime.fromisoformat(start.replace("Z", "+00:00"))
        if isinstance(end, str):
            end = datetime.fromisoformat(end.replace("Z", "+00:00"))
        hours = max(0.0, (end - start).total_seconds() / 3600.0)
        brut_per_hour = float(b["hourly_rate"]) / max(1.0, coef)
        brut = round(hours * brut_per_hour, 2)
        total_brut_all += brut
        if start >= month_start:
            total_brut_month += brut
            cname = b.get("company_name") or "—"
            agg = by_company.setdefault(
                cname, {"company": cname, "hours": 0.0, "brut": 0.0, "count": 0}
            )
            agg["hours"] += hours
            agg["brut"] += brut
            agg["count"] += 1
    items = [
        {
            "company": v["company"],
            "hours": round(v["hours"], 2),
            "brut": round(v["brut"], 2),
            "count": v["count"],
        }
        for v in by_company.values()
    ]
    items.sort(key=lambda x: x["brut"], reverse=True)
    return {
        "commission_coefficient": coef,
        "current_month": {
            "brut": round(total_brut_month, 2),
            "net": round(total_brut_month * 0.78, 2),
            "by_company": items,
        },
        "all_time": {
            "brut": round(total_brut_all, 2),
            "net": round(total_brut_all * 0.78, 2),
        },
        "available_balance": round(total_brut_month * 0.78, 2),
        "acomptes": 0,
    }


@api_router.get("/settings")
async def public_settings():
    """Public read of the global commission coefficient & default working hours."""
    return {
        "commission_coefficient": await get_commission(),
        "daily_hours": await get_daily_hours(),
        "weekly_hours": await get_weekly_hours(),
    }
