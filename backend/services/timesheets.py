"""Timesheet helpers."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from core import db
from models import TimesheetOut
from services.settings import get_commission


def _monday_of(dt: datetime) -> datetime:
    """Returns the Monday 00:00 UTC of the week containing dt."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    days = dt.weekday()  # Mon=0
    monday = (dt - timedelta(days=days)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    return monday


async def _ts_to_out(
    doc: dict,
    *,
    missions_cache: dict | None = None,
    users_cache: dict | None = None,
) -> TimesheetOut:
    if missions_cache and doc.get("mission_id") in missions_cache:
        m = missions_cache[doc["mission_id"]]
    else:
        m = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0})
    if users_cache and doc.get("candidate_id") in users_cache:
        candidate = users_cache[doc["candidate_id"]]
    else:
        candidate = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0})
    company = await db.users.find_one({"id": doc["company_id"]}, {"_id": 0})
    coef = await get_commission()
    rate = float((m or {}).get("hourly_rate", 0.0))
    total = float(doc.get("total_hours", 0.0))
    brut = total * (rate / coef if coef else 0)
    net = brut * 0.78
    return TimesheetOut(
        id=doc["id"],
        mission_id=doc["mission_id"],
        mission_title=(m or {}).get("title"),
        company_id=doc["company_id"],
        company_name=(company or {}).get("company_name") or (company or {}).get("email"),
        candidate_id=doc["candidate_id"],
        candidate_name=(candidate or {}).get("full_name") or (candidate or {}).get("email"),
        week_start=doc["week_start"],
        hours_by_day=list(doc.get("hours_by_day", [0] * 7)),
        total_hours=round(total, 2),
        hourly_rate=rate,
        estimated_gross=round(brut, 2),
        estimated_net=round(net, 2),
        status=doc.get("status", "draft"),
        submitted_at=doc.get("submitted_at"),
        validated_at=doc.get("validated_at"),
        validated_by=doc.get("validated_by"),
        notes=doc.get("notes"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )
