"""Global settings services (commission coefficient, working hours, billing)."""
from __future__ import annotations

from core import (
    DEFAULT_BILLING,
    DEFAULT_COMMISSION,
    DEFAULT_DAILY_HOURS,
    DEFAULT_WEEKLY_HOURS,
    db,
)


async def _get_global(key: str, default: float) -> float:
    doc = await db.settings.find_one({"key": "global"}, {"_id": 0})
    if not doc or key not in doc:
        return default
    try:
        return float(doc[key])
    except (TypeError, ValueError):
        return default


async def get_commission() -> float:
    return await _get_global("commission_coefficient", DEFAULT_COMMISSION)


async def get_daily_hours() -> float:
    return await _get_global("daily_hours", DEFAULT_DAILY_HOURS)


async def get_weekly_hours() -> float:
    return await _get_global("weekly_hours", DEFAULT_WEEKLY_HOURS)


async def get_billing_settings() -> dict:
    doc = await db.settings.find_one({"key": "billing"}, {"_id": 0}) or {}
    out = {**DEFAULT_BILLING}
    for k in DEFAULT_BILLING.keys():
        if k in doc and doc[k] is not None:
            out[k] = doc[k]
    return out
