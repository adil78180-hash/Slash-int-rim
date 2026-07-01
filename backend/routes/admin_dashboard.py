"""/api/admin/stats, /trends, /top-sectors, /top-cities, /logs."""
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import Depends, Query

from core import _is_scoped, _merge_query, _scope_mission_query, _scope_user_query, db, require_admin

from routes import admin_router


@admin_router.get("/stats")
async def admin_stats(admin=Depends(require_admin)):
    user_scope = _scope_user_query(admin)
    mission_scope = _scope_mission_query(admin)
    booking_scope = _scope_mission_query(admin)

    def m(extra: dict) -> dict:
        return _merge_query(user_scope, extra)

    def mm(extra: dict) -> dict:
        return _merge_query(mission_scope, extra)

    def mb(extra: dict) -> dict:
        return _merge_query(booking_scope, extra)

    candidates = await db.users.count_documents(m({"role": "candidate"}))
    companies = await db.users.count_documents(m({"role": "company"}))
    admins = await db.users.count_documents({"role": "admin"})
    active_users = await db.users.count_documents(m({"active": {"$ne": False}}))
    inactive_users = await db.users.count_documents(m({"active": False}))
    missions_open = await db.missions.count_documents(mm({"status": "open"}))
    missions_suspended = await db.missions.count_documents(mm({"status": "suspended"}))
    missions_closed = await db.missions.count_documents(mm({"status": "closed"}))

    scoped_mission_ids: Optional[List[str]] = None
    if _is_scoped(admin):
        scoped_mission_ids = [
            d["id"] async for d in db.missions.find(mission_scope, {"_id": 0, "id": 1})
        ]
        app_match = {"mission_id": {"$in": scoped_mission_ids}}
    else:
        app_match = {}

    apps_pending = await db.applications.count_documents(_merge_query(app_match, {"status": "pending"}))
    apps_accepted = await db.applications.count_documents(_merge_query(app_match, {"status": "accepted"}))
    apps_rejected = await db.applications.count_documents(_merge_query(app_match, {"status": "rejected"}))
    bookings_total = await db.bookings.count_documents(booking_scope)

    pipeline = [
        {"$match": booking_scope} if booking_scope else {"$match": {}},
        {"$project": {
            "hours": {"$divide": [{"$subtract": ["$end_date", "$start_date"]}, 1000 * 3600]},
            "hourly_rate": 1,
        }},
        {"$project": {"total": {"$multiply": ["$hours", "$hourly_rate"]}}},
        {"$group": {"_id": None, "sum": {"$sum": "$total"}}},
    ]
    rev = await db.bookings.aggregate(pipeline).to_list(1)
    gross = float((rev[0]["sum"] if rev else 0) or 0)
    commission = round(gross * 0.12, 2)

    return {
        "users": {
            "candidates": candidates, "companies": companies, "admins": admins,
            "active": active_users, "inactive": inactive_users,
            "total": candidates + companies + admins,
        },
        "missions": {
            "open": missions_open, "suspended": missions_suspended,
            "closed": missions_closed,
            "total": missions_open + missions_suspended + missions_closed,
        },
        "applications": {
            "pending": apps_pending, "accepted": apps_accepted,
            "rejected": apps_rejected,
            "total": apps_pending + apps_accepted + apps_rejected,
        },
        "bookings": {"total": bookings_total},
        "revenue": {"gross": round(gross, 2), "commission": commission, "currency": "EUR"},
        "scope": {
            "is_scoped": _is_scoped(admin),
            "sectors": admin.get("scope_sectors") or [],
            "cities": admin.get("scope_cities") or [],
        },
    }


@admin_router.get("/trends")
async def admin_trends(days: int = Query(7, ge=1, le=90)):
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=days - 1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    async def _series(coll):
        cursor = coll.aggregate([
            {"$match": {"created_at": {"$gte": start}}},
            {"$group": {
                "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                "count": {"$sum": 1},
            }},
        ])
        items = {d["_id"]: d["count"] async for d in cursor}
        out = []
        for i in range(days):
            day = (start + timedelta(days=i)).strftime("%Y-%m-%d")
            out.append({"date": day, "count": int(items.get(day, 0))})
        return out

    return {
        "days": days,
        "registrations": await _series(db.users),
        "missions": await _series(db.missions),
        "applications": await _series(db.applications),
        "bookings": await _series(db.bookings),
    }


@admin_router.get("/top-sectors")
async def admin_top_sectors(admin=Depends(require_admin)):
    pipeline: list = []
    ms = _scope_mission_query(admin)
    if ms:
        pipeline.append({"$match": ms})
    pipeline += [
        {"$group": {"_id": "$sector", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 8},
    ]
    cursor = db.missions.aggregate(pipeline)
    return {"items": [{"sector": d["_id"], "count": d["count"]} async for d in cursor]}


@admin_router.get("/top-cities")
async def admin_top_cities(admin=Depends(require_admin)):
    pipeline: list = []
    ms = _scope_mission_query(admin)
    if ms:
        pipeline.append({"$match": ms})
    pipeline += [
        {"$group": {"_id": "$location", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 8},
    ]
    cursor = db.missions.aggregate(pipeline)
    return {"items": [{"city": d["_id"], "count": d["count"]} async for d in cursor]}


@admin_router.get("/logs")
async def admin_logs(limit: int = Query(50, ge=1, le=300)):
    docs = await db.activity_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)
    actor_ids = list({d.get("actor_id") for d in docs if d.get("actor_id")})
    actors_map = {}
    if actor_ids:
        actor_docs = await db.users.find(
            {"id": {"$in": actor_ids}},
            {"_id": 0, "id": 1, "email": 1, "role": 1, "full_name": 1, "company_name": 1},
        ).to_list(500)
        actors_map = {a["id"]: a for a in actor_docs}
    for d in docs:
        a = actors_map.get(d.get("actor_id") or "")
        d["actor"] = (
            {
                "email": (a or {}).get("email"),
                "role": (a or {}).get("role"),
                "name": (a or {}).get("full_name") or (a or {}).get("company_name"),
            }
            if a
            else None
        )
    return {"items": docs}
