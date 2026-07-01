"""User-facing helpers: doc summary, UserPublic builder, seed script."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from core import DOCUMENT_TYPES, db, hash_password, logger
from models import UserPublic


def _build_doc_summary(doc: dict) -> dict:
    """Returns {doc_type: {status, uploaded_at, reviewed_at, notes}} (no raw data)."""
    docs = doc.get("documents", {}) or {}
    out: dict = {}
    for key in DOCUMENT_TYPES.keys():
        d = docs.get(key) or {}
        out[key] = {
            "status": d.get("status", "missing"),
            "uploaded_at": d.get("uploaded_at"),
            "reviewed_at": d.get("reviewed_at"),
            "notes": d.get("notes"),
            "has_file": bool(d.get("data")),
            "label": DOCUMENT_TYPES[key],
        }
    return out


def _user_to_public(doc: dict) -> UserPublic:
    return UserPublic(
        id=doc["id"],
        email=doc["email"],
        role=doc["role"],
        full_name=doc.get("full_name"),
        company_name=doc.get("company_name"),
        phone=doc.get("phone"),
        city=doc.get("city"),
        bio=doc.get("bio"),
        skills=doc.get("skills", []) or [],
        sectors=doc.get("sectors", []) or [],
        scope_sectors=doc.get("scope_sectors", []) or [],
        scope_cities=doc.get("scope_cities", []) or [],
        active=doc.get("active", True),
        documents_summary=_build_doc_summary(doc),
        created_at=doc["created_at"],
    )


async def seed_demo_data() -> None:
    """Seed only the admin account if missing.

    No demo companies/candidates/missions. The admin email is built with
    `chr(64)` so Cloudflare's email obfuscation doesn't strip the `@`.
    """
    AT = chr(64)
    admin_email = f"admin{AT}slash-interim.fr"
    existing = await db.users.find_one({"email": admin_email})
    if existing:
        return
    now = datetime.now(timezone.utc)
    await db.users.insert_one({
        "id": str(uuid.uuid4()),
        "email": admin_email,
        "hashed_password": hash_password("admin1234"),
        "role": "admin",
        "full_name": "Sophie Admin",
        "company_name": "Slash Intérim",
        "phone": None,
        "city": None,
        "bio": "Gérante de l'agence",
        "skills": [],
        "sectors": [],
        "scope_sectors": [],
        "scope_cities": [],
        "active": True,
        "created_at": now,
    })
    logger.info("Seeded admin account: %s", admin_email)
