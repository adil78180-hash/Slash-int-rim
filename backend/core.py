"""Core building blocks: config, DB handle, security, activity log,
scope helpers, constants and defaults.

Everything under this module is intentionally free of route definitions —
routers import from here, but nothing here imports routers (no circular
dependency).
"""
from __future__ import annotations

import logging
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Literal, Optional

import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext

# --------------------------------------------------------------------
# Config / env
# --------------------------------------------------------------------
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

JWT_SECRET = os.environ.get(
    "JWT_SECRET",
    # Default fallback must be >= 32 bytes to avoid the JWT InsecureKeyLengthWarning
    # from PyJWT. In production, the operator must set JWT_SECRET explicitly.
    "slash-interim-development-secret-key-change-me-in-production-please",
)
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

logger = logging.getLogger("slash_interim")

# --------------------------------------------------------------------
# DB
# --------------------------------------------------------------------
client: AsyncIOMotorClient = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

# --------------------------------------------------------------------
# Security
# --------------------------------------------------------------------
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer(auto_error=False)

Role = Literal["candidate", "company", "admin", "advisor"]


# Roles that share the admin/back-office interface but at different privilege levels
STAFF_ROLES = {"admin", "advisor"}


def hash_password(p: str) -> str:
    return pwd_context.hash(p)


def verify_password(p: str, h: str) -> bool:
    try:
        return pwd_context.verify(p, h)
    except Exception:
        return False


def create_token(user_id: str, role: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "role": role,
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


async def get_current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
):
    if creds is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "hashed_password": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def require_admin(user=Depends(get_current_user)):
    """Allow both admin (full rights) and advisor (scoped read/write).

    Sensitive endpoints that must remain admin-only use ``require_admin_only``
    below (billing settings, sector management, invoice generation, global
    settings, user promotion, etc.).
    """
    if user.get("role") not in STAFF_ROLES:
        raise HTTPException(
            status_code=403, detail="Réservé au personnel Slash Intérim"
        )
    return user


async def require_admin_only(user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Réservé à l'administrateur")
    return user


# --------------------------------------------------------------------
# Activity log
# --------------------------------------------------------------------
async def log_activity(
    action: str,
    actor_id: Optional[str] = None,
    target_type: Optional[str] = None,
    target_id: Optional[str] = None,
    meta: Optional[dict] = None,
):
    try:
        await db.activity_logs.insert_one({
            "id": str(uuid.uuid4()),
            "action": action,
            "actor_id": actor_id,
            "target_type": target_type,
            "target_id": target_id,
            "meta": meta or {},
            "created_at": datetime.now(timezone.utc),
        })
    except Exception:
        pass


# --------------------------------------------------------------------
# Constants & defaults
# --------------------------------------------------------------------
DOCUMENT_TYPES = {
    "id_card": "Pièce d'identité (CNI / Passeport)",
    "vital_card": "Carte vitale",
    "address_proof": "Justificatif de domicile",
    "rib": "RIB (relevé d'identité bancaire)",
    "cv": "CV (Curriculum Vitae)",
}
DOC_STATUSES = {"missing", "pending", "verified", "rejected"}
MAX_DOC_SIZE = 6 * 1024 * 1024  # ~6 MB of base64 payload

TIMESHEET_STATUSES = {"draft", "submitted", "validated", "contested"}
INVOICE_STATUSES = {"draft", "issued", "paid", "cancelled"}
CONTRACT_STATUSES = {
    "draft",  # generated but no signature yet
    "pending_candidate",  # awaiting candidate signature
    "pending_company",  # candidate signed, awaiting company
    "signed",  # both parties signed
    "cancelled",
}
CONTRACT_TYPES = {"mission", "mise_a_disposition"}

# Motifs légaux de recours à l'intérim (Code du travail L1251-6)
LEGAL_MOTIFS = {
    "remplacement_absent": "Remplacement d'un salarié absent",
    "attente_cdi": "Remplacement d'un salarié dans l'attente de l'entrée en service d'un salarié en CDI",
    "depart_definitif": "Remplacement d'un salarié dont le contrat de travail est suspendu",
    "surcroit_activite": "Accroissement temporaire d'activité",
    "saisonnier": "Emploi à caractère saisonnier",
    "usage": "Contrat d'usage (secteurs définis par décret)",
    "emploi_temporaire": "Emploi pour lequel il est d'usage constant de ne pas recourir au CDI",
    "commande_export": "Commande exceptionnelle à l'exportation",
    "travaux_urgents": "Travaux urgents de sécurité",
    "remplacement_chef": "Remplacement d'un chef d'entreprise ou d'un chef d'exploitation agricole",
}

GOCARDLESS_LINK = (
    "https://manage.gocardless.com/setup-payments/share?payment_type=mandate"
)

DEFAULT_COMMISSION = 1.70
DEFAULT_DAILY_HOURS = 7.0
DEFAULT_WEEKLY_HOURS = 35.0

DEFAULT_BILLING = {
    "company_legal_name": "Slash Intérim",
    "siret": "À compléter",
    "vat_number": "FR00000000000",
    "address": "À compléter",
    "iban": "À compléter",
    "bic": "À compléter",
    "vat_rate": 0.20,
    "payment_terms_days": 30,
    "late_fee_clause": (
        "En cas de retard de paiement, des pénalités de retard "
        "au taux légal en vigueur seront appliquées ainsi qu'une "
        "indemnité forfaitaire de 40 € (Art. L441-10 Code de commerce)."
    ),
    "gocardless_share_link": GOCARDLESS_LINK,
}

# --------------------------------------------------------------------
# Scope helpers
# --------------------------------------------------------------------
def _is_scoped(admin: dict) -> bool:
    """Return True if this staff user is restricted to a subset of data.

    Advisors are ALWAYS scoped (never see everything, even with empty scope).
    Admins are scoped iff they have explicit sector/city filters.
    """
    if admin.get("role") == "advisor":
        return True
    return bool(admin.get("scope_sectors")) or bool(admin.get("scope_cities"))


def _scope_user_query(admin: dict) -> dict:
    """Return a Mongo query that limits results to the staff user's scope.

    - Super admin (no scope): sees everyone.
    - Scoped admin: sees admins + users matching sector/city.
    - Advisor with scope: sees users matching sector/city (never admins, never other advisors).
    - Advisor without scope: sees only their own record (empty portfolio yet).
    """
    if not _is_scoped(admin):
        return {}
    secs = admin.get("scope_sectors") or []
    cities = admin.get("scope_cities") or []
    or_clauses: List[dict] = []
    if secs:
        or_clauses.append({"sectors": {"$in": secs}})
    if cities:
        regex = "|".join(re.escape(c) for c in cities)
        or_clauses.append({"city": {"$regex": regex, "$options": "i"}})
    if admin.get("role") == "advisor":
        # Advisors see themselves + users in their scope only.
        if not or_clauses:
            return {"id": admin.get("id")}
        return {
            "$or": [
                {"id": admin.get("id")},
                {
                    "$and": [
                        {"role": {"$in": ["candidate", "company"]}},
                        {"$or": or_clauses},
                    ]
                },
            ]
        }
    if not or_clauses:
        return {}
    return {
        "$or": [
            {"role": "admin"},
            {"$and": [{"role": {"$ne": "admin"}}, {"$or": or_clauses}]},
        ]
    }


def _scope_mission_query(
    admin: dict,
    *,
    sector_field: str = "sector",
    location_field: str = "location",
) -> dict:
    if not _is_scoped(admin):
        return {}
    secs = admin.get("scope_sectors") or []
    cities = admin.get("scope_cities") or []
    or_clauses: List[dict] = []
    if secs:
        or_clauses.append({sector_field: {"$in": secs}})
    if cities:
        regex = "|".join(re.escape(c) for c in cities)
        or_clauses.append({location_field: {"$regex": regex, "$options": "i"}})
    if or_clauses:
        return {"$or": or_clauses}
    # Advisor with empty scope must not see anything; regular admin with empty
    # scope falls through as "no restriction".
    if admin.get("role") == "advisor":
        return {"id": "__no_mission__"}
    return {}


def _doc_in_user_scope(doc: dict, admin: dict) -> bool:
    if not _is_scoped(admin):
        return True
    # Advisor: never see other staff members, but always see own record
    if admin.get("role") == "advisor":
        if doc.get("id") == admin.get("id"):
            return True
        if doc.get("role") in {"admin", "advisor"}:
            return False
    elif doc.get("role") == "admin":
        return True
    secs = set(admin.get("scope_sectors") or [])
    cities = [c.lower() for c in (admin.get("scope_cities") or [])]
    user_secs = set(doc.get("sectors") or [])
    user_city = (doc.get("city") or "").lower()
    if secs and user_secs & secs:
        return True
    if cities and any(c in user_city for c in cities):
        return True
    return False


def _doc_in_mission_scope(doc: dict, admin: dict) -> bool:
    if not _is_scoped(admin):
        return True
    secs = set(admin.get("scope_sectors") or [])
    cities = [c.lower() for c in (admin.get("scope_cities") or [])]
    if secs and doc.get("sector") in secs:
        return True
    sect_field = (doc.get("location") or doc.get("sector") or "").lower()
    if cities and any(c in sect_field for c in cities):
        return True
    return False


def _merge_query(*queries: dict) -> dict:
    """AND-merge non-empty queries. Combines $or clauses safely via $and."""
    clean = [q for q in queries if q]
    if not clean:
        return {}
    if len(clean) == 1:
        return clean[0]
    return {"$and": clean}
