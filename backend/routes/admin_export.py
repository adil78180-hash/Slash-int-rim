"""/api/admin/export/{kind} — CSV exports for users, missions, bookings, timesheets."""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException, Query
from fastapi.responses import Response

from core import TIMESHEET_STATUSES, db
from services import _csv_escape, get_commission

from routes import admin_router


@admin_router.get("/export/{kind}")
async def admin_export(
    kind: str,
    status: Optional[str] = Query(None),
    month: Optional[str] = Query(None, description="YYYY-MM filter for timesheets"),
):
    if kind == "users":
        cols = [
            "id", "email", "role", "full_name", "company_name",
            "city", "phone", "active", "created_at",
        ]
        docs = await db.users.find({}, {"_id": 0, "hashed_password": 0}).to_list(10000)
    elif kind == "missions":
        cols = [
            "id", "title", "sector", "location", "hourly_rate",
            "required_count", "start_date", "end_date", "status",
            "company_id", "created_at",
        ]
        docs = await db.missions.find({}, {"_id": 0}).to_list(10000)
    elif kind == "bookings":
        cols = [
            "id", "mission_id", "mission_title", "candidate_id",
            "candidate_name", "company_id", "company_name", "location",
            "start_date", "end_date", "hourly_rate", "status", "created_at",
        ]
        docs = await db.bookings.find({}, {"_id": 0}).to_list(10000)
    elif kind == "timesheets":
        q: dict = {}
        if status and status in TIMESHEET_STATUSES:
            q["status"] = status
        else:
            q["status"] = "validated"
        if month:
            try:
                yr, mo = month.split("-")
                start = datetime(int(yr), int(mo), 1, tzinfo=timezone.utc)
                if int(mo) == 12:
                    end = datetime(int(yr) + 1, 1, 1, tzinfo=timezone.utc)
                else:
                    end = datetime(int(yr), int(mo) + 1, 1, tzinfo=timezone.utc)
                q["week_start"] = {"$gte": start, "$lt": end}
            except (ValueError, IndexError):
                raise HTTPException(
                    status_code=400, detail="month doit être au format YYYY-MM"
                )
        ts_docs = await db.timesheets.find(q, {"_id": 0}).sort("week_start", -1).to_list(5000)
        cols = [
            "candidate_name", "candidate_email", "company_name",
            "mission_title", "mission_sector", "location",
            "week_start", "week_end",
            "h_lun", "h_mar", "h_mer", "h_jeu", "h_ven", "h_sam", "h_dim",
            "total_hours", "hourly_rate_gross",
            "estimated_gross", "estimated_net",
            "status", "validated_at", "validated_by",
        ]
        lines = [",".join(cols)]
        coef = await get_commission()
        for d in ts_docs:
            mission = await db.missions.find_one({"id": d["mission_id"]}, {"_id": 0}) or {}
            candidate = await db.users.find_one({"id": d["candidate_id"]}, {"_id": 0}) or {}
            company = await db.users.find_one({"id": d["company_id"]}, {"_id": 0}) or {}
            ws = d["week_start"]
            we = ws + timedelta(days=6) if isinstance(ws, datetime) else None
            entreprise_rate = float(mission.get("hourly_rate", 0))
            brut_rate = entreprise_rate / coef if coef else 0
            net_rate = brut_rate * 0.78
            total = float(d.get("total_hours", 0))
            hbd = list(d.get("hours_by_day", [0] * 7))
            while len(hbd) < 7:
                hbd.append(0)
            row = [
                candidate.get("full_name") or candidate.get("email"),
                candidate.get("email"),
                company.get("company_name") or company.get("email"),
                mission.get("title"),
                mission.get("sector"),
                mission.get("location"),
                ws.isoformat() if isinstance(ws, datetime) else "",
                we.isoformat() if isinstance(we, datetime) else "",
                *[f"{h:.2f}" for h in hbd[:7]],
                f"{total:.2f}",
                f"{entreprise_rate:.2f}",
                f"{total * brut_rate:.2f}",
                f"{total * net_rate:.2f}",
                d.get("status"),
                d.get("validated_at").isoformat() if d.get("validated_at") else "",
                d.get("validated_by"),
            ]
            lines.append(",".join(_csv_escape(c) for c in row))
        csv = "\n".join(lines) + "\n"
        fname = f"timesheets_{month or 'all'}.csv"
        return Response(
            content="\ufeff" + csv,  # BOM for Excel UTF-8
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{fname}"'},
        )
    else:
        raise HTTPException(
            status_code=400,
            detail="kind must be users|missions|bookings|timesheets",
        )
    lines = [",".join(cols)]
    for d in docs:
        lines.append(",".join(_csv_escape(d.get(c)) for c in cols))
    csv = "\n".join(lines) + "\n"
    return Response(
        content=csv,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'},
    )
