"""/api/admin/data/* — data migration endpoints.

Allows the super-admin to bulk import documents from another environment
(typically preview → production). Documents are inserted using their `id`
so that duplicates are skipped idempotently (upsert on `id`).
"""
from typing import Any, Dict, List

from fastapi import Depends, HTTPException
from pydantic import BaseModel

from core import db, log_activity, require_admin

from routes import admin_router


# Allowlist of collections that can be imported. Others are rejected to keep
# the endpoint safe from stray writes.
ALLOWED_COLLECTIONS = {
    "users",
    "missions",
    "applications",
    "bookings",
    "timesheets",
    "invoices",
    "contracts",
    "advances",
    "availabilities",
    "activities",
    "settings",
    "sectors",
    "counters",
}


class BulkImportIn(BaseModel):
    payload: Dict[str, List[Dict[str, Any]]]
    dry_run: bool = False


@admin_router.post("/data/import")
async def bulk_import(payload: BulkImportIn, admin=Depends(require_admin)):
    """Bulk-import documents from another environment.

    - Only super-admins (no scope restriction) can call this.
    - Each collection is upserted by `id` (existing docs are updated, new ones
      inserted). Documents without `id` are skipped.
    - Set `dry_run=True` to just count without touching MongoDB.
    """
    # Only the true super-admin (no scope) can do this
    if admin.get("scope_sectors") or admin.get("scope_cities"):
        raise HTTPException(
            status_code=403,
            detail="Réservé aux super-admins (aucun scope régional)",
        )

    unknown = [c for c in payload.payload.keys() if c not in ALLOWED_COLLECTIONS]
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Collections non autorisées : {', '.join(unknown)}",
        )

    summary: Dict[str, Dict[str, int]] = {}
    for coll_name, docs in payload.payload.items():
        summary[coll_name] = {"received": len(docs), "upserted": 0, "skipped": 0}
        if not docs:
            continue
        coll = db[coll_name]
        for doc in docs:
            doc_id = doc.get("id") or doc.get("_id")
            if not doc_id:
                summary[coll_name]["skipped"] += 1
                continue
            # Normalise _id to match id (single source of truth)
            doc.pop("_id", None)
            if payload.dry_run:
                summary[coll_name]["upserted"] += 1
                continue
            await coll.update_one(
                {"id": doc_id}, {"$set": doc}, upsert=True
            )
            summary[coll_name]["upserted"] += 1

    if not payload.dry_run:
        await log_activity(
            "admin.data.import",
            actor_id=admin["id"],
            target_type="bulk_import",
            target_id="-",
            meta={k: v["upserted"] for k, v in summary.items()},
        )
    return {"dry_run": payload.dry_run, "summary": summary}


@admin_router.get("/data/counts")
async def data_counts(admin=Depends(require_admin)):
    """Return document counts per collection — useful to verify a migration."""
    result: Dict[str, int] = {}
    for coll in ALLOWED_COLLECTIONS:
        result[coll] = await db[coll].count_documents({})
    return result
