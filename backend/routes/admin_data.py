"""/api/admin/data/* — data migration endpoints.

Allows the super-admin to bulk import documents from another environment
(typically preview → production). Documents are inserted using their `id`
so that duplicates are skipped idempotently (upsert on `id`).
"""
import base64
from typing import Any, Dict, List, Optional

import httpx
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


class SyncFromIn(BaseModel):
    source_url: str
    source_email: str
    source_password: str
    collections: Optional[List[str]] = None  # None = all whitelisted
    dry_run: bool = False


@admin_router.post("/data/import")
async def bulk_import(payload: BulkImportIn, admin=Depends(require_admin)):
    """Bulk-import documents from another environment.

    - Only super-admins (no scope restriction) can call this.
    - Each collection is upserted by `id` (existing docs are updated, new ones
      inserted). Documents without `id` are skipped.
    - Set `dry_run=True` to just count without touching MongoDB.
    """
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


@admin_router.post("/data/sync-from")
async def sync_from(payload: SyncFromIn, admin=Depends(require_admin)):
    """Pull all data from a remote Slash Intérim environment (e.g. preview)
    into the CURRENT environment (e.g. production). One-click migration.

    Requires super-admin (no scope). Login is done with the same credentials
    against the source environment; the returned JWT is used to fetch every
    whitelisted collection and upsert it locally.
    """
    if admin.get("scope_sectors") or admin.get("scope_cities"):
        raise HTTPException(
            status_code=403,
            detail="Réservé aux super-admins (aucun scope régional)",
        )

    source_url = payload.source_url.rstrip("/")
    collections = payload.collections or sorted(ALLOWED_COLLECTIONS)
    unknown = [c for c in collections if c not in ALLOWED_COLLECTIONS]
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"Collections non autorisées : {', '.join(unknown)}",
        )

    # 1) Log in to the source environment
    async with httpx.AsyncClient(timeout=60) as h:
        try:
            r = await h.post(
                f"{source_url}/api/auth/login",
                json={
                    "email": payload.source_email,
                    "password": payload.source_password,
                },
            )
        except Exception as exc:
            raise HTTPException(
                status_code=502, detail=f"Source injoignable : {exc}"
            ) from exc
        if r.status_code >= 300:
            raise HTTPException(
                status_code=r.status_code,
                detail=f"Login source refusé : {r.text[:200]}",
            )
        src_token = r.json().get("access_token")
        if not src_token:
            raise HTTPException(status_code=502, detail="Pas de token depuis la source")

        # 2) Fetch source counts and pull each collection
        headers = {"Authorization": f"Bearer {src_token}"}
        try:
            counts_r = await h.get(f"{source_url}/api/admin/data/counts", headers=headers)
            source_counts = counts_r.json() if counts_r.status_code < 300 else {}
        except Exception:
            source_counts = {}

        summary: Dict[str, Dict[str, int]] = {}
        for coll_name in collections:
            summary[coll_name] = {"fetched": 0, "upserted": 0, "skipped": 0}

            # Use the source /api/admin/data/dump/{collection} endpoint (added
            # below) to retrieve raw documents.
            try:
                dump_r = await h.get(
                    f"{source_url}/api/admin/data/dump/{coll_name}",
                    headers=headers,
                    timeout=120,
                )
            except Exception as exc:
                summary[coll_name]["skipped"] = -1
                summary[coll_name]["error"] = str(exc)[:120]  # type: ignore
                continue
            if dump_r.status_code >= 300:
                summary[coll_name]["skipped"] = -1
                summary[coll_name]["error"] = dump_r.text[:120]  # type: ignore
                continue
            docs = dump_r.json().get("items", [])
            summary[coll_name]["fetched"] = len(docs)

            if payload.dry_run:
                summary[coll_name]["upserted"] = len(docs)
                continue

            coll = db[coll_name]
            for doc in docs:
                doc_id = doc.get("id") or doc.get("_id")
                if not doc_id:
                    summary[coll_name]["skipped"] += 1
                    continue
                doc.pop("_id", None)
                await coll.update_one({"id": doc_id}, {"$set": doc}, upsert=True)
                summary[coll_name]["upserted"] += 1

    if not payload.dry_run:
        await log_activity(
            "admin.data.sync_from",
            actor_id=admin["id"],
            target_type="sync",
            target_id=source_url,
            meta={k: v["upserted"] for k, v in summary.items()},
        )
    return {
        "dry_run": payload.dry_run,
        "source_url": source_url,
        "source_counts": source_counts,
        "summary": summary,
    }


@admin_router.get("/data/dump/{collection}")
async def dump_collection(collection: str, admin=Depends(require_admin)):
    """Return every document from a whitelisted collection.

    Used by another environment's ``sync-from`` endpoint to migrate data.
    Requires super-admin. Datetime/ObjectId are serialised into JSON-safe
    values by the FastAPI JSON encoder.
    """
    if admin.get("scope_sectors") or admin.get("scope_cities"):
        raise HTTPException(
            status_code=403,
            detail="Réservé aux super-admins (aucun scope régional)",
        )
    if collection not in ALLOWED_COLLECTIONS:
        raise HTTPException(status_code=400, detail="Collection non autorisée")
    docs: List[dict] = []
    async for d in db[collection].find({}, {"_id": 0}):
        docs.append(d)
    return {"collection": collection, "count": len(docs), "items": docs}


@admin_router.get("/data/counts")
async def data_counts(admin=Depends(require_admin)):
    """Return document counts per collection — useful to verify a migration."""
    result: Dict[str, int] = {}
    for coll in ALLOWED_COLLECTIONS:
        result[coll] = await db[coll].count_documents({})
    return result
