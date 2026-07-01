from fastapi import FastAPI, APIRouter, HTTPException, Depends, status, Query
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Literal
import uuid
from datetime import datetime, timezone, timedelta
import jwt
import re
from passlib.context import CryptContext


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# ---- DB ----
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# ---- Security ----
JWT_SECRET = os.environ.get("JWT_SECRET", "flexiwork-dev-secret-change-me")
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer = HTTPBearer(auto_error=False)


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


# ---- App ----
app = FastAPI()
api_router = APIRouter(prefix="/api")

Role = Literal["candidate", "company", "admin"]


# ---- Models ----
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Literal["candidate", "company"]  # admin not self-registrable
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserPublic(BaseModel):
    id: str
    email: EmailStr
    role: Role
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: List[str] = []
    sectors: List[str] = []
    scope_sectors: List[str] = []
    scope_cities: List[str] = []
    active: bool = True
    documents_summary: dict = Field(default_factory=dict)
    created_at: datetime


class AuthOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: Optional[List[str]] = None
    sectors: Optional[List[str]] = None


# ---- Identity / KYC documents ----
DOCUMENT_TYPES = {
    "id_card": "Pièce d'identité (CNI / Passeport)",
    "vital_card": "Carte vitale",
    "address_proof": "Justificatif de domicile",
    "rib": "RIB (relevé d'identité bancaire)",
}
DOC_STATUSES = {"missing", "pending", "verified", "rejected"}


class DocumentUploadIn(BaseModel):
    # Base64 payload (without `data:...` prefix). Backend stays format-agnostic.
    data: str = Field(..., min_length=20)
    mime_type: str = Field(..., min_length=3, max_length=64)
    filename: Optional[str] = None


class DocumentDecisionIn(BaseModel):
    status: str  # "verified" | "rejected"
    notes: Optional[str] = None


class MissionIn(BaseModel):
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float = Field(..., ge=20.0,
                                description="Taux horaire brut, minimum 20 €/h")
    required_count: int = 1
    requirements: List[str] = []
    reference_contact: Optional[str] = None


class MissionOut(BaseModel):
    id: str
    company_id: str
    company_name: Optional[str] = None
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    required_count: int
    requirements: List[str] = []
    reference_contact: Optional[str] = None
    status: str
    created_at: datetime


class ApplicationIn(BaseModel):
    message: Optional[str] = None


# ---- Timesheets (relevés d'heures hebdo) ----
TIMESHEET_STATUSES = {"draft", "submitted", "validated", "contested"}


# ---- Invoices (facturation entreprise) ----
INVOICE_STATUSES = {"draft", "issued", "paid", "cancelled"}
GOCARDLESS_LINK = "https://manage.gocardless.com/setup-payments/share?payment_type=mandate"


class InvoiceLineOut(BaseModel):
    mission_id: str
    mission_title: Optional[str] = None
    week_start: Optional[datetime] = None
    total_hours: float
    hourly_rate_ht: float
    line_total_ht: float


class InvoiceOut(BaseModel):
    id: str
    number: str
    company_id: str
    company_name: Optional[str] = None
    period_start: datetime
    period_end: datetime
    lines: List[InvoiceLineOut] = []
    subtotal_ht: float
    vat_rate: float
    vat_amount: float
    total_ttc: float
    status: str
    issued_at: Optional[datetime] = None
    due_date: Optional[datetime] = None
    paid_at: Optional[datetime] = None
    notes: Optional[str] = None
    gocardless_link: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class GenerateInvoicesIn(BaseModel):
    month: str = Field(..., description="YYYY-MM, mois facturé")
    company_id: Optional[str] = None


class InvoiceStatusIn(BaseModel):
    status: str  # paid | cancelled | issued
    notes: Optional[str] = None


# Billing settings (singleton)
class BillingSettingsIn(BaseModel):
    company_legal_name: Optional[str] = None
    siret: Optional[str] = None
    vat_number: Optional[str] = None
    address: Optional[str] = None
    iban: Optional[str] = None
    bic: Optional[str] = None
    vat_rate: Optional[float] = None  # e.g. 0.20
    payment_terms_days: Optional[int] = None
    late_fee_clause: Optional[str] = None
    gocardless_share_link: Optional[str] = None


class TimesheetIn(BaseModel):
    mission_id: str
    week_start: datetime  # Lundi 00:00 UTC de la semaine concernée
    hours_by_day: List[float] = Field(...,
        description="Tableau de 7 valeurs [Lun..Dim], heures travaillées")
    notes: Optional[str] = None


class TimesheetValidateIn(BaseModel):
    status: str  # "validated" | "contested"
    notes: Optional[str] = None


class TimesheetOut(BaseModel):
    id: str
    mission_id: str
    mission_title: Optional[str] = None
    company_id: str
    company_name: Optional[str] = None
    candidate_id: str
    candidate_name: Optional[str] = None
    week_start: datetime
    hours_by_day: List[float]
    total_hours: float
    hourly_rate: float
    estimated_gross: float
    estimated_net: float
    status: str
    submitted_at: Optional[datetime] = None
    validated_at: Optional[datetime] = None
    validated_by: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime



class ApplicationOut(BaseModel):
    id: str
    mission_id: str
    candidate_id: str
    candidate_name: Optional[str] = None
    candidate_email: Optional[str] = None
    candidate_city: Optional[str] = None
    candidate_skills: List[str] = []
    mission_title: Optional[str] = None
    mission_sector: Optional[str] = None
    mission_location: Optional[str] = None
    mission_start: Optional[datetime] = None
    mission_end: Optional[datetime] = None
    status: str
    message: Optional[str] = None
    created_at: datetime


class BookingOut(BaseModel):
    id: str
    mission_id: str
    mission_title: str
    candidate_id: str
    candidate_name: Optional[str] = None
    company_id: str
    company_name: Optional[str] = None
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    status: str
    created_at: datetime


# ---- Auth dependency ----
async def get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer)):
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


async def require_role(role: str):
    async def _dep(user=Depends(get_current_user)):
        if user.get("role") != role:
            raise HTTPException(status_code=403, detail=f"{role} role required")
        return user
    return _dep


def _build_doc_summary(doc: dict) -> dict:
    """Returns {doc_type: {status, uploaded_at, reviewed_at, notes}} (without raw data)."""
    docs = doc.get("documents", {}) or {}
    out = {}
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


async def log_activity(action: str, actor_id: Optional[str] = None,
                       target_type: Optional[str] = None,
                       target_id: Optional[str] = None,
                       meta: Optional[dict] = None):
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


async def require_admin(user=Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Réservé à l'administrateur")
    return user


# ---- Auth routes ----
@api_router.post("/auth/register", response_model=AuthOut)
async def register(payload: RegisterIn):
    existing = await db.users.find_one({"email": payload.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email déjà utilisé")
    user_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": user_id,
        "email": payload.email.lower(),
        "hashed_password": hash_password(payload.password),
        "role": payload.role,
        "full_name": payload.full_name,
        "company_name": payload.company_name,
        "phone": payload.phone,
        "city": payload.city,
        "bio": None,
        "skills": [],
        "sectors": [],
        "active": True,
        "created_at": now,
    }
    await db.users.insert_one(doc)
    await log_activity("user.register", actor_id=user_id, target_type="user",
                       target_id=user_id, meta={"role": payload.role, "email": payload.email.lower()})
    token = create_token(user_id, payload.role)
    return AuthOut(access_token=token, user=_user_to_public(doc))


@api_router.post("/auth/login", response_model=AuthOut)
async def login(payload: LoginIn):
    user = await db.users.find_one({"email": payload.email.lower()})
    if not user or not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Email ou mot de passe incorrect")
    if not user.get("active", True):
        raise HTTPException(status_code=403, detail="Compte désactivé. Contactez l'administrateur.")
    token = create_token(user["id"], user["role"])
    await log_activity("user.login", actor_id=user["id"], target_type="user",
                       target_id=user["id"], meta={"role": user["role"]})
    return AuthOut(access_token=token, user=_user_to_public(user))


@api_router.get("/auth/me", response_model=UserPublic)
async def me(user=Depends(get_current_user)):
    return _user_to_public(user)


@api_router.patch("/profile", response_model=UserPublic)
async def update_profile(payload: ProfileUpdate, user=Depends(get_current_user)):
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if update:
        await db.users.update_one({"id": user["id"]}, {"$set": update})
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return _user_to_public(fresh)


# ---- KYC documents (candidate) ----
MAX_DOC_SIZE = 6 * 1024 * 1024  # ~6 MB of base64 payload


@api_router.get("/profile/documents")
async def list_my_documents(user=Depends(get_current_user)):
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return _build_doc_summary(fresh or {})


@api_router.post("/profile/documents/{doc_type}")
async def upload_my_document(doc_type: str, payload: DocumentUploadIn,
                              user=Depends(get_current_user)):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400,
                             detail=f"Type de document inconnu: {doc_type}")
    if len(payload.data) > MAX_DOC_SIZE:
        raise HTTPException(status_code=413,
                             detail="Fichier trop volumineux (max 6 Mo).")
    now = datetime.now(timezone.utc)
    field = f"documents.{doc_type}"
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            field: {
                "status": "pending",
                "data": payload.data,
                "mime_type": payload.mime_type,
                "filename": payload.filename,
                "uploaded_at": now,
                "reviewed_at": None,
                "notes": None,
            }
        }},
    )
    await log_activity(
        "candidate.document.upload",
        actor_id=user["id"],
        target_type="user_document",
        target_id=user["id"],
        meta={"doc_type": doc_type, "mime_type": payload.mime_type},
    )
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return _build_doc_summary(fresh or {})


@api_router.delete("/profile/documents/{doc_type}")
async def delete_my_document(doc_type: str, user=Depends(get_current_user)):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400,
                             detail=f"Type de document inconnu: {doc_type}")
    field = f"documents.{doc_type}"
    await db.users.update_one({"id": user["id"]}, {"$unset": {field: ""}})
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return _build_doc_summary(fresh or {})


@api_router.get("/profile/documents/{doc_type}/file")
async def get_my_document_file(doc_type: str, user=Depends(get_current_user)):
    """Returns the raw base64 payload so the candidate can preview their own file."""
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Type inconnu")
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    d = ((fresh or {}).get("documents") or {}).get(doc_type) or {}
    if not d.get("data"):
        raise HTTPException(status_code=404, detail="Document non téléversé")
    return {
        "doc_type": doc_type,
        "label": DOCUMENT_TYPES[doc_type],
        "mime_type": d.get("mime_type"),
        "filename": d.get("filename"),
        "data": d["data"],
        "status": d.get("status", "pending"),
        "uploaded_at": d.get("uploaded_at"),
        "reviewed_at": d.get("reviewed_at"),
        "notes": d.get("notes"),
    }


# ---- Missions ----
async def _enrich_mission(doc: dict, company_map: Optional[dict] = None) -> MissionOut:
    if company_map is not None:
        company_name = company_map.get(doc["company_id"])
    else:
        company = await db.users.find_one({"id": doc["company_id"]}, {"_id": 0, "company_name": 1})
        company_name = (company or {}).get("company_name")
    return MissionOut(
        id=doc["id"],
        company_id=doc["company_id"],
        company_name=company_name,
        title=doc["title"],
        sector=doc["sector"],
        description=doc["description"],
        location=doc["location"],
        start_date=doc["start_date"],
        end_date=doc["end_date"],
        hourly_rate=doc["hourly_rate"],
        required_count=doc.get("required_count", 1),
        requirements=doc.get("requirements", []) or [],
        reference_contact=doc.get("reference_contact"),
        status=doc.get("status", "open"),
        created_at=doc["created_at"],
    )


async def _build_company_map(mission_docs: List[dict]) -> dict:
    """Batch-load company names for a list of mission docs to avoid N+1."""
    ids = list({d["company_id"] for d in mission_docs if d.get("company_id")})
    if not ids:
        return {}
    cursor = db.users.find(
        {"id": {"$in": ids}},
        {"_id": 0, "id": 1, "company_name": 1},
    )
    return {u["id"]: u.get("company_name") async for u in cursor}


@api_router.get("/missions", response_model=List[MissionOut])
async def list_missions(sector: Optional[str] = None, city: Optional[str] = None,
                        q: Optional[str] = None):
    query: dict = {"status": "open"}
    if sector and sector.lower() != "tous":
        query["sector"] = sector
    if city:
        query["location"] = {"$regex": city, "$options": "i"}
    if q:
        query["title"] = {"$regex": q, "$options": "i"}
    docs = await db.missions.find(query, {"_id": 0}).sort("created_at", -1).to_list(200)
    cmap = await _build_company_map(docs)
    return [await _enrich_mission(d, cmap) for d in docs]


@api_router.get("/missions/{mission_id}", response_model=MissionOut)
async def get_mission(mission_id: str):
    doc = await db.missions.find_one({"id": mission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    return await _enrich_mission(doc)


@api_router.post("/missions", response_model=MissionOut)
async def create_mission(payload: MissionIn, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    mid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": mid,
        "company_id": user["id"],
        "title": payload.title,
        "sector": payload.sector,
        "description": payload.description,
        "location": payload.location,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "hourly_rate": payload.hourly_rate,
        "required_count": payload.required_count,
        "requirements": payload.requirements,
        "reference_contact": payload.reference_contact,
        "status": "open",
        "created_at": now,
    }
    await db.missions.insert_one(doc)
    await log_activity("mission.create", actor_id=user["id"], target_type="mission",
                       target_id=mid, meta={"title": payload.title, "sector": payload.sector})
    return await _enrich_mission(doc)


@api_router.get("/missions/mine/list", response_model=List[MissionOut])
async def my_missions(user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    docs = await db.missions.find({"company_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    cmap = await _build_company_map(docs)
    return [await _enrich_mission(d, cmap) for d in docs]


# ---- Applications ----
async def _enrich_application(doc: dict, mission_map: Optional[dict] = None,
                              candidate_map: Optional[dict] = None) -> ApplicationOut:
    if mission_map is not None:
        mission = mission_map.get(doc["mission_id"]) or {}
    else:
        mission = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0}) or {}
    if candidate_map is not None:
        candidate = candidate_map.get(doc["candidate_id"]) or {}
    else:
        candidate = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0}) or {}
    return ApplicationOut(
        id=doc["id"],
        mission_id=doc["mission_id"],
        candidate_id=doc["candidate_id"],
        candidate_name=candidate.get("full_name"),
        candidate_email=candidate.get("email"),
        candidate_city=candidate.get("city"),
        candidate_skills=candidate.get("skills", []) or [],
        mission_title=mission.get("title"),
        mission_sector=mission.get("sector"),
        mission_location=mission.get("location"),
        mission_start=mission.get("start_date"),
        mission_end=mission.get("end_date"),
        status=doc.get("status", "pending"),
        message=doc.get("message"),
        created_at=doc["created_at"],
    )


async def _build_app_context(app_docs: List[dict]) -> tuple:
    """Batch-load missions and candidates referenced by a list of application docs."""
    mids = list({a["mission_id"] for a in app_docs if a.get("mission_id")})
    cids = list({a["candidate_id"] for a in app_docs if a.get("candidate_id")})
    mission_map: dict = {}
    candidate_map: dict = {}
    if mids:
        cur = db.missions.find({"id": {"$in": mids}}, {"_id": 0})
        async for m in cur:
            mission_map[m["id"]] = m
    if cids:
        cur = db.users.find({"id": {"$in": cids}}, {"_id": 0})
        async for u in cur:
            candidate_map[u["id"]] = u
    return mission_map, candidate_map


@api_router.post("/missions/{mission_id}/apply", response_model=ApplicationOut)
async def apply_to_mission(mission_id: str, payload: ApplicationIn, user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    mission = await db.missions.find_one({"id": mission_id})
    if not mission:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    existing = await db.applications.find_one({"mission_id": mission_id, "candidate_id": user["id"]})
    if existing:
        raise HTTPException(status_code=400, detail="Vous avez déjà postulé à cette mission")
    aid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": aid,
        "mission_id": mission_id,
        "candidate_id": user["id"],
        "status": "pending",
        "message": payload.message,
        "created_at": now,
    }
    await db.applications.insert_one(doc)
    await log_activity("application.create", actor_id=user["id"], target_type="application",
                       target_id=aid, meta={"mission_id": mission_id, "mission_title": mission.get("title")})
    return await _enrich_application(doc)


@api_router.get("/applications/me", response_model=List[ApplicationOut])
async def my_applications(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    docs = await db.applications.find({"candidate_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    mmap, cmap = await _build_app_context(docs)
    return [await _enrich_application(d, mmap, cmap) for d in docs]


@api_router.get("/missions/{mission_id}/applications", response_model=List[ApplicationOut])
async def list_mission_applications(mission_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    mission = await db.missions.find_one({"id": mission_id})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    docs = await db.applications.find({"mission_id": mission_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
    mmap, cmap = await _build_app_context(docs)
    return [await _enrich_application(d, mmap, cmap) for d in docs]


@api_router.post("/applications/{application_id}/accept", response_model=BookingOut)
async def accept_application(application_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    appli = await db.applications.find_one({"id": application_id})
    if not appli:
        raise HTTPException(status_code=404, detail="Candidature introuvable")
    mission = await db.missions.find_one({"id": appli["mission_id"]})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")

    await db.applications.update_one({"id": application_id}, {"$set": {"status": "accepted"}})

    bid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    candidate = await db.users.find_one({"id": appli["candidate_id"]})
    booking = {
        "id": bid,
        "mission_id": mission["id"],
        "mission_title": mission["title"],
        "candidate_id": appli["candidate_id"],
        "candidate_name": (candidate or {}).get("full_name"),
        "company_id": user["id"],
        "company_name": user.get("company_name"),
        "location": mission["location"],
        "start_date": mission["start_date"],
        "end_date": mission["end_date"],
        "hourly_rate": mission["hourly_rate"],
        "status": "confirmed",
        "created_at": now,
    }
    await db.bookings.insert_one(booking)
    await log_activity("booking.create", actor_id=user["id"], target_type="booking",
                       target_id=bid, meta={"mission_id": mission["id"], "candidate_id": appli["candidate_id"]})
    return BookingOut(**{k: v for k, v in booking.items() if k != "_id"})


@api_router.post("/applications/{application_id}/reject")
async def reject_application(application_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    appli = await db.applications.find_one({"id": application_id})
    if not appli:
        raise HTTPException(status_code=404, detail="Candidature introuvable")
    mission = await db.missions.find_one({"id": appli["mission_id"]})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    await db.applications.update_one({"id": application_id}, {"$set": {"status": "rejected"}})
    await log_activity("application.reject", actor_id=user["id"], target_type="application",
                       target_id=application_id, meta={"mission_id": appli["mission_id"]})
    return {"ok": True}


@api_router.get("/bookings/me", response_model=List[BookingOut])
async def my_bookings(user=Depends(get_current_user)):
    filt = {"candidate_id": user["id"]} if user["role"] == "candidate" else {"company_id": user["id"]}
    docs = await db.bookings.find(filt, {"_id": 0}).sort("start_date", 1).to_list(200)
    return [BookingOut(**d) for d in docs]


@api_router.get("/sectors")
async def get_sectors():
    # Try DB-managed sectors first, fall back to defaults
    docs = await db.sectors.find({}, {"_id": 0, "name": 1}).sort("name", 1).to_list(100)
    if docs:
        return {"sectors": [d["name"] for d in docs]}
    return {"sectors": ["Hôtellerie", "Restauration", "Logistique", "BTP", "Industrie", "Vente", "Bureau", "Santé"]}


@api_router.get("/candidate/earnings")
async def candidate_earnings(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    coef = await get_commission()
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    bookings = await db.bookings.find({"candidate_id": user["id"]}, {"_id": 0}).to_list(500)
    by_company: dict = {}
    total_brut_month = 0.0
    total_brut_all = 0.0
    for b in bookings:
        start = b["start_date"]
        end = b["end_date"]
        if isinstance(start, str):
            start = datetime.fromisoformat(start.replace("Z", "+00:00"))
        if isinstance(end, str):
            end = datetime.fromisoformat(end.replace("Z", "+00:00"))
        hours = max(0.0, (end - start).total_seconds() / 3600.0)
        brut_per_hour = float(b["hourly_rate"]) / max(1.0, coef)
        brut = round(hours * brut_per_hour, 2)
        total_brut_all += brut
        if start >= month_start:
            total_brut_month += brut
            cname = b.get("company_name") or "—"
            agg = by_company.setdefault(cname, {"company": cname, "hours": 0.0, "brut": 0.0, "count": 0})
            agg["hours"] += hours
            agg["brut"] += brut
            agg["count"] += 1
    items = [{"company": v["company"], "hours": round(v["hours"], 2),
              "brut": round(v["brut"], 2), "count": v["count"]} for v in by_company.values()]
    items.sort(key=lambda x: x["brut"], reverse=True)
    return {
        "commission_coefficient": coef,
        "current_month": {
            "brut": round(total_brut_month, 2),
            "net": round(total_brut_month * 0.78, 2),
            "by_company": items,
        },
        "all_time": {
            "brut": round(total_brut_all, 2),
            "net": round(total_brut_all * 0.78, 2),
        },
        "available_balance": round(total_brut_month * 0.78, 2),
        "acomptes": 0,
    }


@api_router.get("/settings")
async def public_settings():
    """Public read of the global commission coefficient so the frontend can
    compute candidate net rates consistently."""
    return {
        "commission_coefficient": await get_commission(),
        "daily_hours": await get_daily_hours(),
        "weekly_hours": await get_weekly_hours(),
    }


# ====================================================================
#  TIMESHEETS (relevés d'heures hebdo)
# ====================================================================


def _monday_of(dt: datetime) -> datetime:
    """Returns the Monday 00:00 UTC of the week containing dt."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(timezone.utc)
    days = dt.weekday()  # Mon=0
    monday = (dt - timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0)
    return monday


async def _ts_to_out(doc: dict, *, missions_cache=None, users_cache=None) -> TimesheetOut:
    m = None
    if missions_cache and doc.get("mission_id") in missions_cache:
        m = missions_cache[doc["mission_id"]]
    else:
        m = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0})
    candidate = None
    if users_cache and doc.get("candidate_id") in users_cache:
        candidate = users_cache[doc["candidate_id"]]
    else:
        candidate = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0})
    company = await db.users.find_one({"id": doc["company_id"]}, {"_id": 0})
    coef = await get_commission()
    rate = float((m or {}).get("hourly_rate", 0.0))
    total = float(doc.get("total_hours", 0.0))
    brut = total * (rate / coef if coef else 0)
    net = brut * 0.78
    return TimesheetOut(
        id=doc["id"],
        mission_id=doc["mission_id"],
        mission_title=(m or {}).get("title"),
        company_id=doc["company_id"],
        company_name=(company or {}).get("company_name") or (company or {}).get("email"),
        candidate_id=doc["candidate_id"],
        candidate_name=(candidate or {}).get("full_name") or (candidate or {}).get("email"),
        week_start=doc["week_start"],
        hours_by_day=list(doc.get("hours_by_day", [0] * 7)),
        total_hours=round(total, 2),
        hourly_rate=rate,
        estimated_gross=round(brut, 2),
        estimated_net=round(net, 2),
        status=doc.get("status", "draft"),
        submitted_at=doc.get("submitted_at"),
        validated_at=doc.get("validated_at"),
        validated_by=doc.get("validated_by"),
        notes=doc.get("notes"),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


@api_router.post("/timesheets", response_model=TimesheetOut)
async def upsert_timesheet(payload: TimesheetIn, user=Depends(get_current_user)):
    if user["role"] not in ("candidate", "admin"):
        raise HTTPException(status_code=403, detail="Réservé aux candidats / admins")
    if len(payload.hours_by_day) != 7:
        raise HTTPException(status_code=400, detail="hours_by_day doit contenir 7 valeurs")
    for h in payload.hours_by_day:
        if h < 0 or h > 24:
            raise HTTPException(status_code=400, detail="Heures invalides (0-24)")
    mission = await db.missions.find_one({"id": payload.mission_id}, {"_id": 0})
    if not mission:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    monday = _monday_of(payload.week_start)
    total = round(sum(payload.hours_by_day), 2)
    now = datetime.now(timezone.utc)
    is_admin = user["role"] == "admin"

    # Determine candidate_id: admin can edit any, candidate = self
    target_candidate = user["id"]
    if is_admin and getattr(payload, "candidate_id", None):
        target_candidate = payload.candidate_id  # type: ignore

    # For updates: try to find by ID passed via payload (extra field) OR by (candidate, mission, week)
    existing = await db.timesheets.find_one({
        "candidate_id": target_candidate,
        "mission_id": payload.mission_id,
        "week_start": monday,
    }, {"_id": 0})

    if existing and existing.get("status") == "validated" and not is_admin:
        raise HTTPException(status_code=409,
            detail="Relevé déjà validé, contactez l'admin pour modifier")

    update = {
        "candidate_id": target_candidate,
        "company_id": mission["company_id"],
        "mission_id": payload.mission_id,
        "week_start": monday,
        "hours_by_day": [float(h) for h in payload.hours_by_day],
        "total_hours": total,
        "notes": payload.notes,
        "status": "draft" if not existing else existing.get("status", "draft"),
        "updated_at": now,
    }
    if not existing:
        update["id"] = str(uuid.uuid4())
        update["created_at"] = now
        update["submitted_at"] = None
        update["validated_at"] = None
        update["validated_by"] = None
    await db.timesheets.update_one(
        {"candidate_id": target_candidate, "mission_id": payload.mission_id, "week_start": monday},
        {"$set": update},
        upsert=True,
    )
    fresh = await db.timesheets.find_one({
        "candidate_id": target_candidate,
        "mission_id": payload.mission_id,
        "week_start": monday,
    }, {"_id": 0})
    return await _ts_to_out(fresh)


@api_router.post("/timesheets/{ts_id}/submit", response_model=TimesheetOut)
async def submit_timesheet(ts_id: str, user=Depends(get_current_user)):
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    if doc["candidate_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if doc.get("status") not in {"draft", "contested"}:
        raise HTTPException(status_code=400,
            detail=f"Statut actuel: {doc.get('status')}")
    now = datetime.now(timezone.utc)
    await db.timesheets.update_one({"id": ts_id},
        {"$set": {"status": "submitted", "submitted_at": now, "updated_at": now}})
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))


@api_router.get("/timesheets/me", response_model=List[TimesheetOut])
async def my_timesheets(user=Depends(get_current_user)):
    if user["role"] == "admin":
        cursor = db.timesheets.find({}, {"_id": 0}).sort("week_start", -1).limit(300)
    elif user["role"] == "company":
        cursor = db.timesheets.find({"company_id": user["id"]}, {"_id": 0})\
            .sort("week_start", -1).limit(200)
    else:
        cursor = db.timesheets.find({"candidate_id": user["id"]}, {"_id": 0})\
            .sort("week_start", -1).limit(200)
    items = []
    async for d in cursor:
        items.append(await _ts_to_out(d))
    return items


@api_router.patch("/timesheets/{ts_id}/validate", response_model=TimesheetOut)
async def company_validate_timesheet(ts_id: str, payload: TimesheetValidateIn,
                                       user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    if payload.status not in {"validated", "contested"}:
        raise HTTPException(status_code=400, detail="Statut invalide")
    doc = await db.timesheets.find_one({"id": ts_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Relevé introuvable")
    if doc["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Pas votre mission")
    if doc.get("status") != "submitted":
        raise HTTPException(status_code=400,
            detail="Le relevé doit être soumis pour être validé")
    now = datetime.now(timezone.utc)
    update = {
        "status": payload.status,
        "validated_at": now,
        "validated_by": user["id"],
        "updated_at": now,
    }
    if payload.notes:
        update["notes"] = payload.notes
    await db.timesheets.update_one({"id": ts_id}, {"$set": update})
    return await _ts_to_out(await db.timesheets.find_one({"id": ts_id}, {"_id": 0}))


# ====================================================================
# ============================ ADMIN ROUTES ==========================
# ====================================================================
admin_router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


class StatusUpdate(BaseModel):
    status: str


class RateUpdate(BaseModel):
    hourly_rate: float = Field(..., ge=20.0,
                                description="Taux horaire entreprise, minimum 20 €/h")


class DatesUpdate(BaseModel):
    start_date: datetime
    end_date: datetime


class ActiveUpdate(BaseModel):
    active: bool


class SectorIn(BaseModel):
    name: str


# ---- Settings (singleton) ----
DEFAULT_COMMISSION = 1.70
DEFAULT_DAILY_HOURS = 7.0
DEFAULT_WEEKLY_HOURS = 35.0


class SettingsUpdate(BaseModel):
    commission_coefficient: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    daily_hours: Optional[float] = Field(default=None, ge=1.0, le=12.0)
    weekly_hours: Optional[float] = Field(default=None, ge=1.0, le=60.0)


async def get_commission() -> float:
    doc = await db.settings.find_one({"key": "global"}, {"_id": 0})
    if not doc or "commission_coefficient" not in doc:
        return DEFAULT_COMMISSION
    try:
        return float(doc["commission_coefficient"])
    except (TypeError, ValueError):
        return DEFAULT_COMMISSION


async def get_daily_hours() -> float:
    doc = await db.settings.find_one({"key": "global"}, {"_id": 0})
    if not doc or "daily_hours" not in doc:
        return DEFAULT_DAILY_HOURS
    try:
        return float(doc["daily_hours"])
    except (TypeError, ValueError):
        return DEFAULT_DAILY_HOURS


async def get_weekly_hours() -> float:
    doc = await db.settings.find_one({"key": "global"}, {"_id": 0})
    if not doc or "weekly_hours" not in doc:
        return DEFAULT_WEEKLY_HOURS
    try:
        return float(doc["weekly_hours"])
    except (TypeError, ValueError):
        return DEFAULT_WEEKLY_HOURS


class AdminMissionIn(BaseModel):
    company_id: str
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float = Field(..., ge=20.0,
                                description="Taux horaire brut, minimum 20 €/h")
    required_count: int = 1
    requirements: List[str] = []


class AdminCreateUserIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Role  # candidate, company, or admin
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: List[str] = []
    scope_sectors: List[str] = []
    scope_cities: List[str] = []


class ScopeUpdate(BaseModel):
    scope_sectors: List[str] = []
    scope_cities: List[str] = []


# ---- Scope helpers ----
def _is_scoped(admin: dict) -> bool:
    return bool(admin.get("scope_sectors")) or bool(admin.get("scope_cities"))


def _scope_user_query(admin: dict) -> dict:
    """Return Mongo query that limits non-admin users to the admin's scope.
    Admins are always visible. Super admin (no scope) sees everyone."""
    if not _is_scoped(admin):
        return {}
    secs = admin.get("scope_sectors") or []
    cities = admin.get("scope_cities") or []
    or_clauses = []
    if secs:
        or_clauses.append({"sectors": {"$in": secs}})
    if cities:
        regex = "|".join(re.escape(c) for c in cities)
        or_clauses.append({"city": {"$regex": regex, "$options": "i"}})
    if not or_clauses:
        return {}
    # Always include admins so colleagues can see each other.
    return {"$or": [{"role": "admin"}, {"$and": [{"role": {"$ne": "admin"}}, {"$or": or_clauses}]}]}


def _scope_mission_query(admin: dict, *, sector_field: str = "sector",
                          location_field: str = "location") -> dict:
    if not _is_scoped(admin):
        return {}
    secs = admin.get("scope_sectors") or []
    cities = admin.get("scope_cities") or []
    or_clauses = []
    if secs:
        or_clauses.append({sector_field: {"$in": secs}})
    if cities:
        regex = "|".join(re.escape(c) for c in cities)
        or_clauses.append({location_field: {"$regex": regex, "$options": "i"}})
    return {"$or": or_clauses} if or_clauses else {}


def _doc_in_user_scope(doc: dict, admin: dict) -> bool:
    if not _is_scoped(admin):
        return True
    if doc.get("role") == "admin":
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


# ---- Dashboard ----
@admin_router.get("/stats")
async def admin_stats(admin=Depends(require_admin)):
    user_scope = _scope_user_query(admin)
    mission_scope = _scope_mission_query(admin)
    booking_scope = _scope_mission_query(admin)

    def m(extra: dict) -> dict:
        return _merge_query(user_scope, extra)

    def mm(extra: dict) -> dict:
        return _merge_query(mission_scope, extra)

    def mb(extra: dict) -> dict:
        return _merge_query(booking_scope, extra)

    candidates = await db.users.count_documents(m({"role": "candidate"}))
    companies = await db.users.count_documents(m({"role": "company"}))
    admins = await db.users.count_documents({"role": "admin"})
    active_users = await db.users.count_documents(m({"active": {"$ne": False}}))
    inactive_users = await db.users.count_documents(m({"active": False}))
    missions_open = await db.missions.count_documents(mm({"status": "open"}))
    missions_suspended = await db.missions.count_documents(mm({"status": "suspended"}))
    missions_closed = await db.missions.count_documents(mm({"status": "closed"}))

    # Applications scoped via parent mission
    scoped_mission_ids: Optional[List[str]] = None
    if _is_scoped(admin):
        scoped_mission_ids = [
            d["id"] async for d in db.missions.find(mission_scope, {"_id": 0, "id": 1})
        ]
        app_match = {"mission_id": {"$in": scoped_mission_ids}}
    else:
        app_match = {}

    apps_pending = await db.applications.count_documents(_merge_query(app_match, {"status": "pending"}))
    apps_accepted = await db.applications.count_documents(_merge_query(app_match, {"status": "accepted"}))
    apps_rejected = await db.applications.count_documents(_merge_query(app_match, {"status": "rejected"}))
    bookings_total = await db.bookings.count_documents(booking_scope)

    pipeline = [
        {"$match": booking_scope} if booking_scope else {"$match": {}},
        {"$project": {
            "hours": {"$divide": [{"$subtract": ["$end_date", "$start_date"]}, 1000 * 3600]},
            "hourly_rate": 1,
        }},
        {"$project": {"total": {"$multiply": ["$hours", "$hourly_rate"]}}},
        {"$group": {"_id": None, "sum": {"$sum": "$total"}}},
    ]
    rev = await db.bookings.aggregate(pipeline).to_list(1)
    gross = float((rev[0]["sum"] if rev else 0) or 0)
    commission = round(gross * 0.12, 2)

    return {
        "users": {
            "candidates": candidates,
            "companies": companies,
            "admins": admins,
            "active": active_users,
            "inactive": inactive_users,
            "total": candidates + companies + admins,
        },
        "missions": {
            "open": missions_open,
            "suspended": missions_suspended,
            "closed": missions_closed,
            "total": missions_open + missions_suspended + missions_closed,
        },
        "applications": {
            "pending": apps_pending,
            "accepted": apps_accepted,
            "rejected": apps_rejected,
            "total": apps_pending + apps_accepted + apps_rejected,
        },
        "bookings": {"total": bookings_total},
        "revenue": {"gross": round(gross, 2), "commission": commission, "currency": "EUR"},
        "scope": {
            "is_scoped": _is_scoped(admin),
            "sectors": admin.get("scope_sectors") or [],
            "cities": admin.get("scope_cities") or [],
        },
    }


@admin_router.get("/trends")
async def admin_trends(days: int = Query(7, ge=1, le=90)):
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)

    async def _series(coll):
        cursor = coll.aggregate([
            {"$match": {"created_at": {"$gte": start}}},
            {"$group": {
                "_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                "count": {"$sum": 1},
            }},
        ])
        items = {d["_id"]: d["count"] async for d in cursor}
        out = []
        for i in range(days):
            day = (start + timedelta(days=i)).strftime("%Y-%m-%d")
            out.append({"date": day, "count": int(items.get(day, 0))})
        return out

    return {
        "days": days,
        "registrations": await _series(db.users),
        "missions": await _series(db.missions),
        "applications": await _series(db.applications),
        "bookings": await _series(db.bookings),
    }


@admin_router.get("/top-sectors")
async def admin_top_sectors(admin=Depends(require_admin)):
    pipeline = []
    ms = _scope_mission_query(admin)
    if ms:
        pipeline.append({"$match": ms})
    pipeline += [
        {"$group": {"_id": "$sector", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 8},
    ]
    cursor = db.missions.aggregate(pipeline)
    return {"items": [{"sector": d["_id"], "count": d["count"]} async for d in cursor]}


@admin_router.get("/top-cities")
async def admin_top_cities(admin=Depends(require_admin)):
    pipeline = []
    ms = _scope_mission_query(admin)
    if ms:
        pipeline.append({"$match": ms})
    pipeline += [
        {"$group": {"_id": "$location", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 8},
    ]
    cursor = db.missions.aggregate(pipeline)
    return {"items": [{"city": d["_id"], "count": d["count"]} async for d in cursor]}


# ---- Users mgmt ----
@admin_router.post("/users")
async def admin_create_user(payload: AdminCreateUserIn, admin=Depends(require_admin)):
    existing = await db.users.find_one({"email": payload.email.lower()})
    if existing:
        raise HTTPException(status_code=400, detail="Email déjà utilisé")
    if payload.role == "company" and not (payload.company_name or "").strip():
        raise HTTPException(status_code=400, detail="Nom de l'entreprise requis")
    uid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": uid,
        "email": payload.email.lower(),
        "hashed_password": hash_password(payload.password),
        "role": payload.role,
        "full_name": payload.full_name,
        "company_name": payload.company_name,
        "phone": payload.phone,
        "city": payload.city,
        "bio": payload.bio,
        "skills": payload.skills,
        "sectors": [],
        "scope_sectors": payload.scope_sectors if payload.role == "admin" else [],
        "scope_cities": payload.scope_cities if payload.role == "admin" else [],
        "active": True,
        "created_at": now,
    }
    await db.users.insert_one(doc)
    await log_activity(
        "admin.user.create", actor_id=admin["id"], target_type="user",
        target_id=uid, meta={"role": payload.role, "email": payload.email.lower()},
    )
    return _user_to_public(doc).dict()


@admin_router.patch("/users/{user_id}/scope")
async def admin_set_scope(user_id: str, payload: ScopeUpdate, admin=Depends(require_admin)):
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    if target.get("role") != "admin":
        raise HTTPException(status_code=400, detail="Le périmètre ne s'applique qu'aux admins")
    await db.users.update_one({"id": user_id}, {"$set": {
        "scope_sectors": payload.scope_sectors,
        "scope_cities": payload.scope_cities,
    }})
    await log_activity("admin.user.scope", actor_id=admin["id"], target_type="user",
                       target_id=user_id, meta={
                           "scope_sectors": payload.scope_sectors,
                           "scope_cities": payload.scope_cities,
                       })
    return {"ok": True}


@admin_router.get("/users")
async def admin_users(role: Optional[str] = None, q: Optional[str] = None,
                      active: Optional[bool] = None, admin=Depends(require_admin)):
    query: dict = {}
    if role:
        query["role"] = role
    if active is not None:
        query["active"] = active if active is False else {"$ne": False}
    if q:
        query["$or"] = [
            {"email": {"$regex": q, "$options": "i"}},
            {"full_name": {"$regex": q, "$options": "i"}},
            {"company_name": {"$regex": q, "$options": "i"}},
            {"city": {"$regex": q, "$options": "i"}},
        ]
    final = _merge_query(_scope_user_query(admin), query)
    docs = await db.users.find(final, {"_id": 0, "hashed_password": 0}).sort("created_at", -1).to_list(500)
    return {"items": [_user_to_public(d).dict() for d in docs]}


@admin_router.get("/users/{user_id}")
async def admin_user_detail(user_id: str, admin=Depends(require_admin)):
    doc = await db.users.find_one({"id": user_id}, {"_id": 0, "hashed_password": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    if not _doc_in_user_scope(doc, admin):
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    user = _user_to_public(doc).dict()
    if doc["role"] == "company":
        missions = await db.missions.find({"company_id": user_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
        bookings = await db.bookings.find({"company_id": user_id}, {"_id": 0}).sort("start_date", -1).to_list(200)
        cmap_local = await _build_company_map(missions)
        user["missions"] = [await _enrich_mission(m, cmap_local) for m in missions]
        user["bookings"] = [BookingOut(**b).dict() for b in bookings]
    elif doc["role"] == "candidate":
        apps = await db.applications.find({"candidate_id": user_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
        bookings = await db.bookings.find({"candidate_id": user_id}, {"_id": 0}).sort("start_date", -1).to_list(200)
        mmap, cmap = await _build_app_context(apps)
        user["applications"] = [(await _enrich_application(a, mmap, cmap)).dict() for a in apps]
        user["bookings"] = [BookingOut(**b).dict() for b in bookings]
    return user


@admin_router.patch("/users/{user_id}/active")
async def admin_set_active(user_id: str, payload: ActiveUpdate, admin=Depends(require_admin)):
    res = await db.users.update_one({"id": user_id}, {"$set": {"active": payload.active}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    await log_activity(
        "admin.user.toggle_active", actor_id=admin["id"], target_type="user",
        target_id=user_id, meta={"active": payload.active},
    )
    return {"ok": True, "active": payload.active}


@admin_router.post("/users/{user_id}/promote")
async def admin_promote(user_id: str, admin=Depends(require_admin)):
    res = await db.users.update_one({"id": user_id}, {"$set": {"role": "admin"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    await log_activity("admin.user.promote", actor_id=admin["id"],
                       target_type="user", target_id=user_id)
    return {"ok": True, "role": "admin"}


# ---- KYC review (admin) ----
@admin_router.get("/users/{user_id}/documents")
async def admin_list_user_documents(user_id: str, admin=Depends(require_admin)):
    doc = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    return _build_doc_summary(doc)


@admin_router.get("/users/{user_id}/documents/{doc_type}/file")
async def admin_get_user_document(user_id: str, doc_type: str,
                                   admin=Depends(require_admin)):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Type inconnu")
    fresh = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not fresh:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    d = (fresh.get("documents") or {}).get(doc_type) or {}
    if not d.get("data"):
        raise HTTPException(status_code=404, detail="Document non téléversé")
    return {
        "doc_type": doc_type,
        "label": DOCUMENT_TYPES[doc_type],
        "mime_type": d.get("mime_type"),
        "filename": d.get("filename"),
        "data": d["data"],
        "status": d.get("status", "pending"),
        "uploaded_at": d.get("uploaded_at"),
        "reviewed_at": d.get("reviewed_at"),
        "notes": d.get("notes"),
    }


@admin_router.patch("/users/{user_id}/documents/{doc_type}")
async def admin_decide_user_document(user_id: str, doc_type: str,
                                      payload: DocumentDecisionIn,
                                      admin=Depends(require_admin)):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Type inconnu")
    if payload.status not in {"verified", "rejected", "pending"}:
        raise HTTPException(status_code=400,
                             detail="Statut invalide (verified/rejected/pending)")
    fresh = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not fresh:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    d = (fresh.get("documents") or {}).get(doc_type)
    if not d:
        raise HTTPException(status_code=404, detail="Document non téléversé")
    now = datetime.now(timezone.utc)
    update = {
        f"documents.{doc_type}.status": payload.status,
        f"documents.{doc_type}.reviewed_at": now,
        f"documents.{doc_type}.notes": payload.notes,
    }
    await db.users.update_one({"id": user_id}, {"$set": update})
    await log_activity(
        f"admin.document.{payload.status}",
        actor_id=admin["id"],
        target_type="user_document",
        target_id=user_id,
        meta={"doc_type": doc_type, "notes": payload.notes},
    )
    fresh2 = await db.users.find_one({"id": user_id}, {"_id": 0})
    return _build_doc_summary(fresh2 or {})


# ---- Missions mgmt ----
@admin_router.get("/missions")
async def admin_missions(status: Optional[str] = None, q: Optional[str] = None,
                          admin=Depends(require_admin)):
    query: dict = {}
    if status:
        query["status"] = status
    if q:
        query["$or"] = [
            {"title": {"$regex": q, "$options": "i"}},
            {"location": {"$regex": q, "$options": "i"}},
            {"sector": {"$regex": q, "$options": "i"}},
        ]
    final = _merge_query(_scope_mission_query(admin), query)
    docs = await db.missions.find(final, {"_id": 0}).sort("created_at", -1).to_list(500)
    cmap = await _build_company_map(docs)
    items = [(await _enrich_mission(d, cmap)).dict() for d in docs]
    return {"items": items}


@admin_router.post("/missions")
async def admin_create_mission(payload: AdminMissionIn, admin=Depends(require_admin)):
    company = await db.users.find_one({"id": payload.company_id})
    if not company:
        raise HTTPException(status_code=404, detail="Entreprise introuvable")
    if company.get("role") != "company":
        raise HTTPException(status_code=400, detail="L'utilisateur ciblé n'est pas une entreprise")
    mid = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    doc = {
        "id": mid,
        "company_id": payload.company_id,
        "title": payload.title,
        "sector": payload.sector,
        "description": payload.description,
        "location": payload.location,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "hourly_rate": payload.hourly_rate,
        "required_count": payload.required_count,
        "requirements": payload.requirements,
        "reference_contact": payload.reference_contact,
        "status": "open",
        "created_at": now,
    }
    await db.missions.insert_one(doc)
    await log_activity("admin.mission.create", actor_id=admin["id"],
                       target_type="mission", target_id=mid,
                       meta={"title": payload.title, "company_id": payload.company_id})
    return (await _enrich_mission(doc)).dict()


@admin_router.get("/missions/{mission_id}/full")
async def admin_mission_full(mission_id: str, admin=Depends(require_admin)):
    doc = await db.missions.find_one({"id": mission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    if not _doc_in_mission_scope(doc, admin):
        raise HTTPException(status_code=404, detail="Mission introuvable")
    mission = (await _enrich_mission(doc)).dict()
    apps = await db.applications.find({"mission_id": mission_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
    bookings = await db.bookings.find({"mission_id": mission_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
    mmap, cmap = await _build_app_context(apps)
    mission["applications"] = [(await _enrich_application(a, mmap, cmap)).dict() for a in apps]
    mission["bookings"] = [BookingOut(**b).dict() for b in bookings]
    return mission


@admin_router.patch("/missions/{mission_id}/status")
async def admin_set_mission_status(mission_id: str, payload: StatusUpdate,
                                    admin=Depends(require_admin)):
    if payload.status not in ("open", "suspended", "closed"):
        raise HTTPException(status_code=400, detail="Statut invalide")
    res = await db.missions.update_one({"id": mission_id}, {"$set": {"status": payload.status}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity("admin.mission.status", actor_id=admin["id"],
                       target_type="mission", target_id=mission_id,
                       meta={"status": payload.status})
    return {"ok": True, "status": payload.status}


@admin_router.patch("/missions/{mission_id}/rate")
async def admin_set_mission_rate(mission_id: str, payload: RateUpdate,
                                  admin=Depends(require_admin)):
    res = await db.missions.update_one({"id": mission_id},
                                        {"$set": {"hourly_rate": payload.hourly_rate}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity("admin.mission.rate", actor_id=admin["id"],
                       target_type="mission", target_id=mission_id,
                       meta={"hourly_rate": payload.hourly_rate})
    return {"ok": True, "hourly_rate": payload.hourly_rate}


@admin_router.patch("/missions/{mission_id}/dates")
async def admin_set_mission_dates(mission_id: str, payload: DatesUpdate,
                                   admin=Depends(require_admin)):
    if payload.end_date < payload.start_date:
        raise HTTPException(
            status_code=400,
            detail="La date de fin doit être postérieure ou égale à la date de début.",
        )
    res = await db.missions.update_one(
        {"id": mission_id},
        {"$set": {
            "start_date": payload.start_date,
            "end_date": payload.end_date,
        }},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    await log_activity(
        "admin.mission.dates",
        actor_id=admin["id"],
        target_type="mission",
        target_id=mission_id,
        meta={
            "start_date": payload.start_date.isoformat(),
            "end_date": payload.end_date.isoformat(),
        },
    )
    return {
        "ok": True,
        "start_date": payload.start_date.isoformat(),
        "end_date": payload.end_date.isoformat(),
    }


# ---- Bookings ----
@admin_router.get("/bookings")
async def admin_bookings(q: Optional[str] = None, admin=Depends(require_admin)):
    query: dict = {}
    if q:
        query["$or"] = [
            {"mission_title": {"$regex": q, "$options": "i"}},
            {"candidate_name": {"$regex": q, "$options": "i"}},
            {"company_name": {"$regex": q, "$options": "i"}},
            {"location": {"$regex": q, "$options": "i"}},
        ]
    final = _merge_query(_scope_mission_query(admin), query)
    docs = await db.bookings.find(final, {"_id": 0}).sort("start_date", -1).to_list(500)
    return {"items": [BookingOut(**d).dict() for d in docs]}


# ---- Sectors mgmt ----
@admin_router.get("/sectors")
async def admin_sectors_list():
    docs = await db.sectors.find({}, {"_id": 0}).sort("name", 1).to_list(100)
    return {"items": docs}


@admin_router.post("/sectors")
async def admin_sector_add(payload: SectorIn, admin=Depends(require_admin)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Nom requis")
    if await db.sectors.find_one({"name": name}):
        raise HTTPException(status_code=400, detail="Ce secteur existe déjà")
    await db.sectors.insert_one({"id": str(uuid.uuid4()), "name": name,
                                  "created_at": datetime.now(timezone.utc)})
    await log_activity("admin.sector.add", actor_id=admin["id"],
                       target_type="sector", meta={"name": name})
    return {"ok": True, "name": name}


@admin_router.delete("/sectors/{name}")
async def admin_sector_delete(name: str, admin=Depends(require_admin)):
    res = await db.sectors.delete_one({"name": name})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Secteur introuvable")
    await log_activity("admin.sector.delete", actor_id=admin["id"],
                       target_type="sector", meta={"name": name})
    return {"ok": True}


# ---- Admin Timesheets ----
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


# ---- Settings (singleton) ----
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
        raise HTTPException(
            status_code=400,
            detail="Aucune valeur à mettre à jour.",
        )
    await db.settings.update_one(
        {"key": "global"},
        {"$set": update},
        upsert=True,
    )
    await log_activity("admin.settings.update", actor_id=admin["id"],
                       target_type="settings", meta=meta)
    return {
        "ok": True,
        "commission_coefficient": await get_commission(),
        "daily_hours": await get_daily_hours(),
        "weekly_hours": await get_weekly_hours(),
    }


# ============================================================
#                  INVOICES (FACTURATION)
# ============================================================


DEFAULT_BILLING = {
    "company_legal_name": "Slash Intérim",
    "siret": "À compléter",
    "vat_number": "FR00000000000",
    "address": "À compléter",
    "iban": "À compléter",
    "bic": "À compléter",
    "vat_rate": 0.20,
    "payment_terms_days": 30,
    "late_fee_clause": "En cas de retard de paiement, des pénalités de retard "
                       "au taux légal en vigueur seront appliquées ainsi qu'une "
                       "indemnité forfaitaire de 40 € (Art. L441-10 Code de commerce).",
    "gocardless_share_link": GOCARDLESS_LINK,
}


async def get_billing_settings() -> dict:
    doc = await db.settings.find_one({"key": "billing"}, {"_id": 0}) or {}
    out = {**DEFAULT_BILLING}
    for k in DEFAULT_BILLING.keys():
        if k in doc and doc[k] is not None:
            out[k] = doc[k]
    return out


@admin_router.get("/billing-settings")
async def admin_get_billing_settings():
    return await get_billing_settings()


@admin_router.patch("/billing-settings")
async def admin_update_billing_settings(payload: BillingSettingsIn,
                                          admin=Depends(require_admin)):
    update = {k: v for k, v in payload.dict().items() if v is not None}
    if not update:
        raise HTTPException(status_code=400, detail="Aucune valeur fournie")
    update["updated_at"] = datetime.now(timezone.utc)
    await db.settings.update_one({"key": "billing"}, {"$set": update}, upsert=True)
    await log_activity("admin.billing_settings.update", actor_id=admin["id"],
                        target_type="billing_settings", meta=update)
    return await get_billing_settings()


async def _next_invoice_number() -> str:
    year = datetime.now(timezone.utc).year
    # Count existing invoices for this year + 1
    count = await db.invoices.count_documents({
        "number": {"$regex": f"^F-{year}-"}
    })
    return f"F-{year}-{count + 1:04d}"


def _build_invoice_doc(company: dict, lines: list, bill: dict,
                       period_start: datetime, period_end: datetime,
                       number: str) -> dict:
    subtotal = sum(l["line_total_ht"] for l in lines)
    vat_rate = float(bill.get("vat_rate", 0.20))
    vat_amount = round(subtotal * vat_rate, 2)
    total_ttc = round(subtotal + vat_amount, 2)
    now = datetime.now(timezone.utc)
    due = now + timedelta(days=int(bill.get("payment_terms_days", 30)))
    return {
        "id": str(uuid.uuid4()),
        "number": number,
        "company_id": company["id"],
        "company_name": company.get("company_name") or company.get("email"),
        "company_email": company.get("email"),
        "period_start": period_start,
        "period_end": period_end,
        "lines": lines,
        "subtotal_ht": round(subtotal, 2),
        "vat_rate": vat_rate,
        "vat_amount": vat_amount,
        "total_ttc": total_ttc,
        "status": "draft",
        "issued_at": None,
        "due_date": due,
        "paid_at": None,
        "notes": None,
        "gocardless_link": bill.get("gocardless_share_link") or GOCARDLESS_LINK,
        "created_at": now,
        "updated_at": now,
    }


@admin_router.post("/invoices/generate")
async def admin_generate_invoices(payload: GenerateInvoicesIn,
                                    admin=Depends(require_admin)):
    """Genère 1 facture par entreprise pour les relevés VALIDÉS du mois."""
    try:
        yr, mo = payload.month.split("-")
        period_start = datetime(int(yr), int(mo), 1, tzinfo=timezone.utc)
        period_end = (datetime(int(yr) + (int(mo) == 12), (int(mo) % 12) + 1, 1, tzinfo=timezone.utc)
                       - timedelta(seconds=1))
    except (ValueError, IndexError):
        raise HTTPException(status_code=400, detail="month doit être au format YYYY-MM")

    q = {"status": "validated", "week_start": {"$gte": period_start, "$lt": period_end}}
    if payload.company_id:
        q["company_id"] = payload.company_id
    ts_docs = await db.timesheets.find(q, {"_id": 0}).to_list(5000)
    if not ts_docs:
        raise HTTPException(status_code=404,
            detail="Aucun relevé validé sur cette période")

    # Group by company
    by_company: dict = {}
    for d in ts_docs:
        by_company.setdefault(d["company_id"], []).append(d)

    bill = await get_billing_settings()
    created = []
    for company_id, ts_list in by_company.items():
        company = await db.users.find_one({"id": company_id}, {"_id": 0}) or {"id": company_id}
        # Skip if invoice already exists for this period+company
        existing = await db.invoices.find_one({
            "company_id": company_id,
            "period_start": period_start,
        }, {"_id": 0})
        if existing:
            continue
        lines = []
        for ts in ts_list:
            mission = await db.missions.find_one({"id": ts["mission_id"]}, {"_id": 0}) or {}
            rate = float(mission.get("hourly_rate", 0))
            hours = float(ts.get("total_hours", 0))
            lines.append({
                "mission_id": ts["mission_id"],
                "mission_title": mission.get("title"),
                "week_start": ts["week_start"],
                "total_hours": hours,
                "hourly_rate_ht": rate,
                "line_total_ht": round(hours * rate, 2),
            })
        number = await _next_invoice_number()
        doc = _build_invoice_doc(company, lines, bill, period_start, period_end, number)
        await db.invoices.insert_one({**doc, "_id": doc["id"]})
        created.append(doc["number"])
        await log_activity("admin.invoice.generated", actor_id=admin["id"],
                            target_type="invoice", target_id=doc["id"],
                            meta={"number": doc["number"], "company_id": company_id,
                                   "total_ttc": doc["total_ttc"]})
    return {"created": created, "count": len(created)}


@admin_router.get("/invoices", response_model=List[InvoiceOut])
async def admin_list_invoices(status_filter: Optional[str] = Query(None, alias="status"),
                                admin=Depends(require_admin)):
    q: dict = {}
    if status_filter and status_filter in INVOICE_STATUSES:
        q["status"] = status_filter
    cursor = db.invoices.find(q, {"_id": 0}).sort("created_at", -1).limit(500)
    return [InvoiceOut(**d) async for d in cursor]


@admin_router.patch("/invoices/{invoice_id}/status", response_model=InvoiceOut)
async def admin_set_invoice_status(invoice_id: str, payload: InvoiceStatusIn,
                                     admin=Depends(require_admin)):
    if payload.status not in INVOICE_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    now = datetime.now(timezone.utc)
    update = {"status": payload.status, "updated_at": now}
    if payload.status == "issued" and not inv.get("issued_at"):
        update["issued_at"] = now
    if payload.status == "paid":
        update["paid_at"] = now
    if payload.notes is not None:
        update["notes"] = payload.notes
    await db.invoices.update_one({"id": invoice_id}, {"$set": update})
    await log_activity(f"admin.invoice.{payload.status}", actor_id=admin["id"],
                        target_type="invoice", target_id=invoice_id,
                        meta={"number": inv.get("number")})
    fresh = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    return InvoiceOut(**fresh)


@admin_router.delete("/invoices/{invoice_id}")
async def admin_delete_invoice(invoice_id: str, admin=Depends(require_admin)):
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    if inv.get("status") in {"paid"}:
        raise HTTPException(status_code=400, detail="Impossible de supprimer une facture payée")
    await db.invoices.delete_one({"id": invoice_id})
    await log_activity("admin.invoice.delete", actor_id=admin["id"],
                        target_type="invoice", target_id=invoice_id,
                        meta={"number": inv.get("number")})
    return {"ok": True}


@api_router.get("/invoices/me", response_model=List[InvoiceOut])
async def my_invoices(user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    cursor = db.invoices.find({"company_id": user["id"]}, {"_id": 0}).sort("created_at", -1).limit(200)
    return [InvoiceOut(**d) async for d in cursor]


@api_router.get("/invoices/{invoice_id}", response_model=InvoiceOut)
async def get_invoice(invoice_id: str, user=Depends(get_current_user)):
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    if user["role"] == "company" and inv["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if user["role"] not in ("admin", "company"):
        raise HTTPException(status_code=403, detail="Non autorisé")
    return InvoiceOut(**inv)


def _invoice_html(inv: dict, bill: dict, company: dict) -> str:
    """Generate a print-ready HTML invoice (Cmd+P → Save as PDF)."""
    period = f"{inv['period_start'].strftime('%B %Y')}" if isinstance(inv['period_start'], datetime) else ""
    due = inv['due_date'].strftime('%d/%m/%Y') if inv.get('due_date') else "-"
    issued = inv['issued_at'].strftime('%d/%m/%Y') if inv.get('issued_at') else inv['created_at'].strftime('%d/%m/%Y')

    lines_html = ""
    for li in inv.get("lines", []):
        wk = li.get("week_start")
        wk_str = wk.strftime('%d/%m/%Y') if isinstance(wk, datetime) else ""
        lines_html += (
            f"<tr><td>{li.get('mission_title') or '-'}</td>"
            f"<td>Sem. {wk_str}</td>"
            f"<td>{li.get('total_hours', 0):.2f}</td>"
            f"<td>{li.get('hourly_rate_ht', 0):.2f} €</td>"
            f"<td>{li.get('line_total_ht', 0):.2f} €</td></tr>"
        )

    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<title>Facture {inv['number']}</title>
<style>
  body {{ font-family: Helvetica, Arial, sans-serif; color:#222; padding: 32px; }}
  .header {{ display:flex; justify-content:space-between; align-items:flex-start; border-bottom:4px solid #FFD500; padding-bottom:16px; margin-bottom:24px; }}
  .brand {{ font-size:28px; font-weight:800; color:#FFD500; -webkit-text-stroke:1px #222; }}
  .invoice-meta {{ text-align:right; }}
  .invoice-meta .num {{ font-size:24px; font-weight:800; }}
  h2 {{ font-size:14px; text-transform:uppercase; color:#999; margin:24px 0 6px; }}
  .blocks {{ display:flex; gap:24px; margin-bottom:24px; }}
  .block {{ flex:1; padding:12px; background:#fafafa; border-radius:8px; font-size:13px; }}
  table {{ width:100%; border-collapse:collapse; margin-top:8px; font-size:13px; }}
  th, td {{ padding:8px 6px; border-bottom:1px solid #eee; text-align:left; }}
  th {{ background:#FFD500; }}
  .totals {{ float:right; width:300px; margin-top:16px; }}
  .totals tr td {{ border:none; padding:4px 0; }}
  .totals tr.grand td {{ font-size:20px; font-weight:800; border-top:2px solid #222; padding-top:8px; }}
  .terms {{ clear:both; margin-top:48px; font-size:11px; color:#666; line-height:1.5; }}
  .gc-block {{ margin-top:24px; padding:12px; background:#FEF3C7; border-left:4px solid #FFD500; font-size:13px; }}
  .gc-block a {{ color:#0066cc; }}
</style></head>
<body>
<div class="header">
  <div>
    <div class="brand">SLASH INTÉRIM</div>
    <div style="font-size:12px; color:#666; margin-top:4px;">
      {bill.get('company_legal_name','Slash Intérim')}<br>
      {bill.get('address','')}<br>
      SIRET : {bill.get('siret','')} · TVA : {bill.get('vat_number','')}
    </div>
  </div>
  <div class="invoice-meta">
    <div class="num">Facture {inv['number']}</div>
    <div style="font-size:12px; color:#666;">Émise le {issued}</div>
    <div style="font-size:12px; color:#666;">Échéance : {due}</div>
  </div>
</div>

<div class="blocks">
  <div class="block">
    <h2 style="margin-top:0;">Émetteur</h2>
    <strong>{bill.get('company_legal_name','Slash Intérim')}</strong><br>
    {bill.get('address','-')}
  </div>
  <div class="block">
    <h2 style="margin-top:0;">Client</h2>
    <strong>{inv.get('company_name','-')}</strong><br>
    {company.get('email','-') if company else '-'}<br>
    {company.get('city','') if company else ''}
  </div>
</div>

<h2>Détail des prestations · Période {period}</h2>
<table>
<thead><tr><th>Mission</th><th>Semaine</th><th>Heures</th><th>Taux HT</th><th>Total HT</th></tr></thead>
<tbody>{lines_html}</tbody>
</table>

<table class="totals">
<tr><td>Sous-total HT</td><td style="text-align:right">{inv['subtotal_ht']:.2f} €</td></tr>
<tr><td>TVA ({int(inv['vat_rate']*100)} %)</td><td style="text-align:right">{inv['vat_amount']:.2f} €</td></tr>
<tr class="grand"><td>Total TTC</td><td style="text-align:right">{inv['total_ttc']:.2f} €</td></tr>
</table>

<div class="gc-block" style="clear:both;">
  <strong>💳 Paiement par prélèvement SEPA (GoCardless)</strong><br>
  Pour configurer un mandat SEPA et nous laisser prélever vos factures
  en toute sécurité à la date prévue, utilisez le lien ci-dessous :<br>
  <a href="{inv.get('gocardless_link') or GOCARDLESS_LINK}">{inv.get('gocardless_link') or GOCARDLESS_LINK}</a>
</div>

<div class="terms">
  <strong>Conditions de règlement :</strong> {bill.get('payment_terms_days', 30)} jours date de facture.
  RIB : IBAN {bill.get('iban','-')} · BIC {bill.get('bic','-')}<br>
  {bill.get('late_fee_clause','')}
</div>

<script>
  // Auto print on open if ?print=1
  if (new URLSearchParams(location.search).has('print')) {{
    window.addEventListener('load', () => setTimeout(() => window.print(), 400));
  }}
</script>
</body></html>"""


@api_router.get("/invoices/{invoice_id}/pdf")
async def get_invoice_pdf(invoice_id: str, user=Depends(get_current_user)):
    """Returns the invoice as printable HTML (browser saves as PDF)."""
    from fastapi.responses import HTMLResponse
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    if user["role"] == "company" and inv["company_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if user["role"] not in ("admin", "company"):
        raise HTTPException(status_code=403, detail="Non autorisé")
    company = await db.users.find_one({"id": inv["company_id"]}, {"_id": 0}) or {}
    bill = await get_billing_settings()
    return HTMLResponse(content=_invoice_html(inv, bill, company))


# ============================================================
# ---- Activity logs ----
@admin_router.get("/logs")
async def admin_logs(limit: int = Query(50, ge=1, le=300)):
    docs = await db.activity_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)
    # Enrich with actor email if available
    actor_ids = list({d.get("actor_id") for d in docs if d.get("actor_id")})
    actors_map = {}
    if actor_ids:
        actor_docs = await db.users.find({"id": {"$in": actor_ids}},
                                         {"_id": 0, "id": 1, "email": 1, "role": 1, "full_name": 1, "company_name": 1}).to_list(500)
        actors_map = {a["id"]: a for a in actor_docs}
    for d in docs:
        a = actors_map.get(d.get("actor_id") or "")
        d["actor"] = {
            "email": (a or {}).get("email"),
            "role": (a or {}).get("role"),
            "name": (a or {}).get("full_name") or (a or {}).get("company_name"),
        } if a else None
    return {"items": docs}


# ---- CSV export ----
def _csv_escape(v) -> str:
    if v is None:
        return ""
    s = str(v)
    if any(c in s for c in [',', '"', '\n', '\r']):
        return '"' + s.replace('"', '""') + '"'
    return s


@admin_router.get("/export/{kind}")
async def admin_export(kind: str,
                        status: Optional[str] = Query(None),
                        month: Optional[str] = Query(None, description="YYYY-MM filter for timesheets")):
    from fastapi.responses import Response
    if kind == "users":
        cols = ["id", "email", "role", "full_name", "company_name", "city", "phone", "active", "created_at"]
        docs = await db.users.find({}, {"_id": 0, "hashed_password": 0}).to_list(10000)
    elif kind == "missions":
        cols = ["id", "title", "sector", "location", "hourly_rate", "required_count", "start_date", "end_date", "status", "company_id", "created_at"]
        docs = await db.missions.find({}, {"_id": 0}).to_list(10000)
    elif kind == "bookings":
        cols = ["id", "mission_id", "mission_title", "candidate_id", "candidate_name", "company_id", "company_name", "location", "start_date", "end_date", "hourly_rate", "status", "created_at"]
        docs = await db.bookings.find({}, {"_id": 0}).to_list(10000)
    elif kind == "timesheets":
        # Build query
        q: dict = {}
        if status and status in TIMESHEET_STATUSES:
            q["status"] = status
        else:
            # default to validated for payroll export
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
                raise HTTPException(status_code=400, detail="month doit être au format YYYY-MM")
        ts_docs = await db.timesheets.find(q, {"_id": 0}).sort("week_start", -1).to_list(5000)
        # Enrich with mission + candidate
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
        return Response(content="\ufeff" + csv,  # BOM for Excel UTF-8
                        media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{fname}"'})
    else:
        raise HTTPException(status_code=400, detail="kind must be users|missions|bookings|timesheets")
    lines = [",".join(cols)]
    for d in docs:
        lines.append(",".join(_csv_escape(d.get(c)) for c in cols))
    csv = "\n".join(lines) + "\n"
    return Response(content=csv, media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})


app.include_router(admin_router)


# ---- Seed admin only ----
async def seed_demo_data():
    """Seed only the admin account if missing. No demo companies/candidates/missions."""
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
    logger.info(f"Seeded admin account: {admin_email}")


# ---- Health ----
@api_router.get("/")
async def root():
    return {"app": "Slash Intérim API", "status": "ok"}


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---- Static frontend (Expo web build) ----
# When deployed in single-service mode, the Expo web export sits next to
# the backend. We serve it at root as a fallback so the deployed URL shows
# the app instead of a JSON 404. If the dist folder is not present (local
# dev), this whole block is a no-op.
_FRONTEND_DIST_CANDIDATES = [
    Path("/app/frontend/dist"),
    Path(__file__).parent.parent / "frontend" / "dist",
    Path(__file__).parent / "dist",
]
FRONTEND_DIST: Optional[Path] = next(
    (p for p in _FRONTEND_DIST_CANDIDATES if p.exists() and (p / "index.html").exists()),
    None,
)

if FRONTEND_DIST is not None:
    _INDEX_HTML = FRONTEND_DIST / "index.html"

    # Mount static asset folders that Expo Web generates.
    for sub in ("_expo", "assets"):
        sub_path = FRONTEND_DIST / sub
        if sub_path.exists():
            app.mount(f"/{sub}", StaticFiles(directory=str(sub_path)), name=f"static-{sub}")

    @app.get("/favicon.ico", include_in_schema=False)
    async def _favicon():
        ico = FRONTEND_DIST / "favicon.ico"
        if ico.exists():
            return FileResponse(str(ico))
        raise HTTPException(status_code=404)

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _spa_fallback(full_path: str):
        # Never swallow API routes.
        if full_path.startswith("api/") or full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not Found")
        # Serve concrete files when they exist (e.g. metadata.json, manifest, etc.).
        candidate = FRONTEND_DIST / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        # Otherwise return index.html for client-side routing.
        return FileResponse(str(_INDEX_HTML))

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@app.on_event("startup")
async def on_startup():
    await db.missions.create_index("created_at")
    await db.applications.create_index([("mission_id", 1), ("candidate_id", 1)])
    await seed_demo_data()
    logger.info("Slash Intérim API started.")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
