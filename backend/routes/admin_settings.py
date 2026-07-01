"""/api/admin/settings + /api/admin/billing-settings."""
from datetime import datetime, timezone

from fastapi import Depends, HTTPException

from core import (
    DEFAULT_COMMISSION,
    DEFAULT_DAILY_HOURS,
    DEFAULT_WEEKLY_HOURS,
    db,
    log_activity,
    require_admin,
)
from models import BillingSettingsIn, SettingsUpdate
from services import (
    get_billing_settings,
    get_commission,
    get_daily_hours,
    get_weekly_hours,
)

from routes import admin_router


@admin_router.get("/settings")
async def admin_get_settings():
    return {
        "commission_coefficient": await get_commission(),
        "daily_hours": await get_daily_hours(),
        "weekly_hours": await get_weekly_hours(),
        "default": DEFAULT_COMMISSION,
        "default_daily_hours": DEFAULT_DAILY_HOURS,
        "default_weekly_hours": DEFAULT_WEEKLY_HOURS,
    }


@admin_router.patch("/settings")
async def admin_set_settings(payload: SettingsUpdate, admin=Depends(require_admin)):
    update: dict = {"updated_at": datetime.now(timezone.utc)}
    meta: dict = {}
    if payload.commission_coefficient is not None:
        coef = round(float(payload.commission_coefficient), 4)
        update["commission_coefficient"] = coef
        meta["commission_coefficient"] = coef
    if payload.daily_hours is not None:
        dh = round(float(payload.daily_hours), 2)
        update["daily_hours"] = dh
        meta["daily_hours"] = dh
    if payload.weekly_hours is not None:
        wh = round(float(payload.weekly_hours), 2)
        update["weekly_hours"] = wh
        meta["weekly_hours"] = wh
    if not meta:
        raise HTTPException(status_code=400, detail="Aucune valeur à mettre à jour.")
    await db.settings.update_one(
        {"key": "global"}, {"$set": update}, upsert=True
    )
    await log_activity(
        "admin.settings.update",
        actor_id=admin["id"],
        target_type="settings",
        meta=meta,
    )
    return {
        "ok": True,
        "commission_coefficient": await get_commission(),
        "daily_hours": await get_daily_hours(),
        "weekly_hours": await get_weekly_hours(),
    }


@admin_router.get("/billing-settings")
async def admin_get_billing_settings():
    return await get_billing_settings()


@admin_router.patch("/billing-settings")
async def admin_update_billing_settings(
    payload: BillingSettingsIn, admin=Depends(require_admin)
):
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if not update:
        raise HTTPException(status_code=400, detail="Aucune valeur fournie")
    update["updated_at"] = datetime.now(timezone.utc)
    await db.settings.update_one({"key": "billing"}, {"$set": update}, upsert=True)
    await log_activity(
        "admin.billing_settings.update",
        actor_id=admin["id"],
        target_type="billing_settings",
        meta=update,
    )
    return await get_billing_settings()
