"""/api/admin/timesheets/*."""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import Depends, HTTPException, Query

from core import TIMESHEET_STATUSES, db, log_activity, require_admin
from models import AdminTimesheetUpdateIn, TimesheetOut
from services import _monday_of, _ts_to_out

from routes import admin_router


@admin_router.get("/timesheets", response_model=List[TimesheetOut])
async def admin_list_timesheets(
    status_filter: Optional[str] = Query(None, alias="status"),
    admin=Depends(require_admin),
):
    q: dict = {}
    if status_filter and status_filter in TIMESHEET_STATUSES:
        q["status"] = status_filter
    cursor = db.timesheets.find(q, {"_id": 0}).sort("week_start", -1).limit(300)
    items = []
    async for d in cursor:
        items.append(await _ts_to_out(d))
    return items


@admin_router.patch("/timesheets/{ts_id}", response_model=TimesheetOut)
async def admin_update_timesheet(
    ts_id: str, payload: AdminTimesheetUpdateIn, admin=Depends(require_admin)
):
    """Full timesheet edit — hours per day, notes, status, week override.

    Admins can modify any timesheet, including validated ones (used to correct
    payroll after the fact).
    """
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")

    now = datetime.now(timezone.utc)
    update: dict = {"updated_at": now}
    meta: dict = {}

    if payload.status is not None:
        if payload.status not in TIMESHEET_STATUSES:
            raise HTTPException(status_code=400, detail="Statut invalide")
        update["status"] = payload.status
        meta["status"] = payload.status
        if payload.status == "validated":
            update["validated_at"] = now
            update["validated_by"] = admin["id"]
        elif payload.status in {"draft", "submitted"}:
            # Un-validate resets validation info
            update["validated_at"] = None
            update["validated_by"] = None

    if payload.hours_by_day is not None:
        if len(payload.hours_by_day) != 7:
            raise HTTPException(status_code=400, detail="hours_by_day doit contenir 7 valeurs")
        for h in payload.hours_by_day:
            if h < 0 or h > 24:
                raise HTTPException(status_code=400, detail="Heures invalides (0-24)")
        hbd = [float(h) for h in payload.hours_by_day]
        update["hours_by_day"] = hbd
        update["total_hours"] = round(sum(hbd), 2)
        meta["hours_by_day"] = hbd
        meta["total_hours"] = update["total_hours"]

    if payload.notes is not None:
        update["notes"] = payload.notes
        meta["notes"] = payload.notes

    if payload.week_start is not None:
        update["week_start"] = _monday_of(payload.week_start)
        meta["week_start"] = update["week_start"].isoformat()

    if len(update) == 1:  # only updated_at
        raise HTTPException(status_code=400, detail="Aucune valeur à mettre à jour")

    await db.timesheets.update_one({"id": ts_id}, {"$set": update})
    await log_activity(
        "admin.timesheet.update",
        actor_id=admin["id"],
        target_type="timesheet",
        target_id=ts_id,
        meta=meta,
    )
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))


@admin_router.delete("/timesheets/{ts_id}")
async def admin_delete_timesheet(ts_id: str, admin=Depends(require_admin)):
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    await db.timesheets.delete_one({"id": ts_id})
    await log_activity(
        "admin.timesheet.delete",
        actor_id=admin["id"],
        target_type="timesheet",
        target_id=ts_id,
        meta={
            "candidate_id": doc.get("candidate_id"),
            "mission_id": doc.get("mission_id"),
            "week_start": doc["week_start"].isoformat()
            if hasattr(doc.get("week_start"), "isoformat")
            else str(doc.get("week_start")),
            "total_hours": doc.get("total_hours"),
        },
    )
    return {"ok": True}
