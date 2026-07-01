"""/api/admin/timesheets/*."""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import Depends, HTTPException, Query

from core import TIMESHEET_STATUSES, db, log_activity, require_admin
from models import TimesheetOut, TimesheetValidateIn
from services import _ts_to_out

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
    ts_id: str, payload: TimesheetValidateIn, admin=Depends(require_admin)
):
    if payload.status not in TIMESHEET_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    now = datetime.now(timezone.utc)
    update = {"status": payload.status, "updated_at": now}
    if payload.status == "validated":
        update["validated_at"] = now
        update["validated_by"] = admin["id"]
    if payload.notes is not None:
        update["notes"] = payload.notes
    await db.timesheets.update_one({"id": ts_id}, {"$set": update})
    await log_activity(
        "admin.timesheet.update",
        actor_id=admin["id"],
        target_type="timesheet",
        target_id=ts_id,
        meta={"status": payload.status},
    )
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))
