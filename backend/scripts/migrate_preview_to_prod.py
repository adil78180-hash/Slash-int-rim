"""Migrate all data from the local (preview) MongoDB to the deployed
production backend via the /api/admin/data/import endpoint.

Usage:
    PROD_URL=https://booking-interim.emergent.host \
    ADMIN_EMAIL=admin@slash-interim.fr \
    ADMIN_PASSWORD=admin1234 \
    python /app/backend/scripts/migrate_preview_to_prod.py

The script will:
1. Connect to the local pod MongoDB (preview data)
2. Dump every whitelisted collection to JSON
3. Login on the production backend to obtain an admin JWT
4. POST the payload to /api/admin/data/import in chunks
5. Print a summary of what was upserted
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List

import httpx
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

COLLECTIONS = [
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
]

# Documents in these collections may be huge (base64 PDFs / photos).
# We chunk them so the payload never exceeds ~4 MB per request.
HEAVY_COLLECTIONS = {"contracts", "users", "invoices"}
CHUNK_HEAVY = 5
CHUNK_LIGHT = 200


def _serialize(v: Any) -> Any:
    """Convert Mongo types (ObjectId, datetime) into JSON-safe values."""
    if isinstance(v, ObjectId):
        return None  # drop _id, we use `id`
    if isinstance(v, datetime):
        # Force timezone-aware UTC ISO
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        return v.isoformat()
    if isinstance(v, dict):
        return {k: _serialize(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_serialize(x) for x in v]
    return v


async def dump_collection(client: AsyncIOMotorClient, db_name: str, coll: str) -> List[dict]:
    docs: List[dict] = []
    async for d in client[db_name][coll].find({}):
        d.pop("_id", None)
        docs.append({k: _serialize(v) for k, v in d.items()})
    return docs


async def login(prod_url: str, email: str, password: str) -> str:
    async with httpx.AsyncClient(timeout=30) as h:
        r = await h.post(
            f"{prod_url.rstrip('/')}/api/auth/login",
            json={"email": email, "password": password},
        )
        r.raise_for_status()
        return r.json()["access_token"]


async def push_chunk(prod_url: str, token: str, coll: str, docs: List[dict]) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=120) as h:
        r = await h.post(
            f"{prod_url.rstrip('/')}/api/admin/data/import",
            headers={"Authorization": f"Bearer {token}"},
            json={"payload": {coll: docs}, "dry_run": False},
        )
        if r.status_code >= 300:
            print(f"  ⚠️  {coll}: HTTP {r.status_code} — {r.text[:200]}")
        return r.json() if r.status_code < 300 else {}


async def main() -> None:
    prod_url = os.environ.get("PROD_URL", "https://booking-interim.emergent.host")
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@slash-interim.fr")
    admin_password = os.environ.get("ADMIN_PASSWORD", "admin1234")
    mongo_url = os.environ["MONGO_URL"]
    db_name = os.environ.get("DB_NAME", "test_database")

    print(f"→ Source (preview): mongodb {db_name}")
    print(f"→ Target (prod)   : {prod_url}")

    client = AsyncIOMotorClient(mongo_url)

    # 1. Login on production
    print("→ Login sur production…")
    token = await login(prod_url, admin_email, admin_password)
    print("  ✅ OK")

    # 2. For each collection, dump and push in chunks
    total: Dict[str, int] = {}
    for coll in COLLECTIONS:
        docs = await dump_collection(client, db_name, coll)
        if not docs:
            print(f"→ {coll}: 0 doc (skip)")
            continue
        chunk_size = CHUNK_HEAVY if coll in HEAVY_COLLECTIONS else CHUNK_LIGHT
        print(f"→ {coll}: {len(docs)} doc(s) → chunks de {chunk_size}")
        pushed = 0
        for i in range(0, len(docs), chunk_size):
            chunk = docs[i : i + chunk_size]
            res = await push_chunk(prod_url, token, coll, chunk)
            summary = res.get("summary", {}).get(coll, {})
            pushed += summary.get("upserted", 0)
            print(f"  · {i+len(chunk)}/{len(docs)} envoyés")
        total[coll] = pushed
        print(f"  ✅ {coll}: {pushed} upsert(s)")

    print("\n===== Résumé migration =====")
    for coll, count in total.items():
        print(f"  {coll}: {count} document(s)")
    print("=============================")

    # 3. Verify with counts endpoint
    async with httpx.AsyncClient(timeout=30) as h:
        r = await h.get(
            f"{prod_url.rstrip('/')}/api/admin/data/counts",
            headers={"Authorization": f"Bearer {token}"},
        )
        if r.status_code < 300:
            print("→ Counts en production après import :")
            for k, v in r.json().items():
                print(f"  {k}: {v}")


if __name__ == "__main__":
    asyncio.run(main())
