from fastapi import FastAPI, APIRouter, HTTPException, Depends, status, Query
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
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

Role = Literal["candidate", "company"]


# ---- Models ----
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Role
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


class MissionIn(BaseModel):
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    required_count: int = 1
    requirements: List[str] = []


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
    status: str
    created_at: datetime


class ApplicationIn(BaseModel):
    message: Optional[str] = None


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
        created_at=doc["created_at"],
    )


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
        "created_at": now,
    }
    await db.users.insert_one(doc)
    token = create_token(user_id, payload.role)
    return AuthOut(access_token=token, user=_user_to_public(doc))


@api_router.post("/auth/login", response_model=AuthOut)
async def login(payload: LoginIn):
    user = await db.users.find_one({"email": payload.email.lower()})
    if not user or not verify_password(payload.password, user["hashed_password"]):
        raise HTTPException(status_code=401, detail="Email ou mot de passe incorrect")
    token = create_token(user["id"], user["role"])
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


# ---- Missions ----
async def _enrich_mission(doc: dict) -> MissionOut:
    company = await db.users.find_one({"id": doc["company_id"]}, {"_id": 0, "company_name": 1})
    return MissionOut(
        id=doc["id"],
        company_id=doc["company_id"],
        company_name=(company or {}).get("company_name"),
        title=doc["title"],
        sector=doc["sector"],
        description=doc["description"],
        location=doc["location"],
        start_date=doc["start_date"],
        end_date=doc["end_date"],
        hourly_rate=doc["hourly_rate"],
        required_count=doc.get("required_count", 1),
        requirements=doc.get("requirements", []) or [],
        status=doc.get("status", "open"),
        created_at=doc["created_at"],
    )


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
    return [await _enrich_mission(d) for d in docs]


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
        "status": "open",
        "created_at": now,
    }
    await db.missions.insert_one(doc)
    return await _enrich_mission(doc)


@api_router.get("/missions/mine/list", response_model=List[MissionOut])
async def my_missions(user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    docs = await db.missions.find({"company_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return [await _enrich_mission(d) for d in docs]


# ---- Applications ----
async def _enrich_application(doc: dict) -> ApplicationOut:
    mission = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0})
    candidate = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0})
    return ApplicationOut(
        id=doc["id"],
        mission_id=doc["mission_id"],
        candidate_id=doc["candidate_id"],
        candidate_name=(candidate or {}).get("full_name"),
        candidate_email=(candidate or {}).get("email"),
        candidate_city=(candidate or {}).get("city"),
        candidate_skills=(candidate or {}).get("skills", []) or [],
        mission_title=(mission or {}).get("title"),
        mission_sector=(mission or {}).get("sector"),
        mission_location=(mission or {}).get("location"),
        mission_start=(mission or {}).get("start_date"),
        mission_end=(mission or {}).get("end_date"),
        status=doc.get("status", "pending"),
        message=doc.get("message"),
        created_at=doc["created_at"],
    )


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
    return await _enrich_application(doc)


@api_router.get("/applications/me", response_model=List[ApplicationOut])
async def my_applications(user=Depends(get_current_user)):
    if user["role"] != "candidate":
        raise HTTPException(status_code=403, detail="Réservé aux candidats")
    docs = await db.applications.find({"candidate_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return [await _enrich_application(d) for d in docs]


@api_router.get("/missions/{mission_id}/applications", response_model=List[ApplicationOut])
async def list_mission_applications(mission_id: str, user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    mission = await db.missions.find_one({"id": mission_id})
    if not mission or mission["company_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Mission introuvable")
    docs = await db.applications.find({"mission_id": mission_id}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return [await _enrich_application(d) for d in docs]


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
    return {"ok": True}


@api_router.get("/bookings/me", response_model=List[BookingOut])
async def my_bookings(user=Depends(get_current_user)):
    filt = {"candidate_id": user["id"]} if user["role"] == "candidate" else {"company_id": user["id"]}
    docs = await db.bookings.find(filt, {"_id": 0}).sort("start_date", 1).to_list(200)
    return [BookingOut(**d) for d in docs]


@api_router.get("/sectors")
async def get_sectors():
    return {"sectors": ["Hôtellerie", "Restauration", "Logistique", "BTP", "Industrie", "Vente", "Bureau", "Santé"]}


# ---- Seed data ----
async def seed_demo_data():
    if await db.users.count_documents({}) > 0:
        return
    now = datetime.now(timezone.utc)
    company_id = str(uuid.uuid4())
    company2_id = str(uuid.uuid4())
    candidate_id = str(uuid.uuid4())

    AT = chr(64)  # avoid email-obfuscation stripping the @ from source

    users_to_seed = [
        {
            "id": company_id,
            "email": f"contact1{AT}bistrot.fr",
            "hashed_password": hash_password("demo1234"),
            "role": "company",
            "full_name": "Marie Dubois",
            "company_name": "Le Bistrot Parisien",
            "phone": "+33 1 23 45 67 89",
            "city": "Paris",
            "bio": "Restaurant traditionnel parisien",
            "skills": [],
            "sectors": ["Restauration"],
            "created_at": now,
        },
        {
            "id": company2_id,
            "email": f"contact2{AT}logistock.fr",
            "hashed_password": hash_password("demo1234"),
            "role": "company",
            "full_name": "Pierre Martin",
            "company_name": "LogiStock SAS",
            "phone": "+33 4 56 78 90 12",
            "city": "Lyon",
            "bio": "Plateforme logistique régionale",
            "skills": [],
            "sectors": ["Logistique"],
            "created_at": now,
        },
        {
            "id": candidate_id,
            "email": f"lucas{AT}example.fr",
            "hashed_password": hash_password("demo1234"),
            "role": "candidate",
            "full_name": "Lucas Bernard",
            "company_name": None,
            "phone": "+33 6 12 34 56 78",
            "city": "Paris",
            "bio": "Étudiant disponible weekends et soirées",
            "skills": ["Service en salle", "Caisse", "CACES 3"],
            "sectors": ["Restauration", "Logistique"],
            "created_at": now,
        },
    ]
    logger.info(f"Seeding {len(users_to_seed)} users...")
    for idx, u in enumerate(users_to_seed):
        try:
            doc = dict(u)
            res = await db.users.insert_one(doc)
            logger.info(f"Seeded user {u['email']} (inserted_id={res.inserted_id})")
        except Exception as e:
            logger.warning(f"Seed user {u['email']} failed: {type(e).__name__}: {e}")

    missions = [
        {
            "id": str(uuid.uuid4()),
            "company_id": company_id,
            "title": "Serveur en salle - Service du soir",
            "sector": "Restauration",
            "description": "Service en salle pour un restaurant traditionnel parisien. Accueil, prise de commandes, service à l'assiette. Tenue noire fournie.",
            "location": "Paris 11ème",
            "start_date": now + timedelta(days=2),
            "end_date": now + timedelta(days=2, hours=6),
            "hourly_rate": 14.5,
            "required_count": 2,
            "requirements": ["Expérience minimum 6 mois", "Tenue de ville"],
            "status": "open",
            "created_at": now,
        },
        {
            "id": str(uuid.uuid4()),
            "company_id": company_id,
            "title": "Commis de cuisine",
            "sector": "Restauration",
            "description": "Aide en cuisine, préparations froides et dressage des assiettes. Brigade dynamique.",
            "location": "Paris 11ème",
            "start_date": now + timedelta(days=5),
            "end_date": now + timedelta(days=5, hours=8),
            "hourly_rate": 13.0,
            "required_count": 1,
            "requirements": ["CAP Cuisine apprécié"],
            "status": "open",
            "created_at": now,
        },
        {
            "id": str(uuid.uuid4()),
            "company_id": company2_id,
            "title": "Cariste CACES 3 - Entrepôt",
            "sector": "Logistique",
            "description": "Manutention et déplacement de palettes sur entrepôt 12 000m². Horaires 6h-14h.",
            "location": "Lyon Vénissieux",
            "start_date": now + timedelta(days=3),
            "end_date": now + timedelta(days=8),
            "hourly_rate": 15.2,
            "required_count": 4,
            "requirements": ["CACES 3 obligatoire", "Visite médicale à jour"],
            "status": "open",
            "created_at": now,
        },
        {
            "id": str(uuid.uuid4()),
            "company_id": company2_id,
            "title": "Préparateur de commandes",
            "sector": "Logistique",
            "description": "Préparation de commandes au scan. Cadence soutenue. Prime de performance.",
            "location": "Lyon Vénissieux",
            "start_date": now + timedelta(days=1),
            "end_date": now + timedelta(days=10),
            "hourly_rate": 12.5,
            "required_count": 6,
            "requirements": [],
            "status": "open",
            "created_at": now,
        },
        {
            "id": str(uuid.uuid4()),
            "company_id": company_id,
            "title": "Hôte / Hôtesse d'accueil",
            "sector": "Hôtellerie",
            "description": "Accueil clientèle salon professionnel. Présentation soignée exigée. Anglais courant.",
            "location": "Paris Porte de Versailles",
            "start_date": now + timedelta(days=7),
            "end_date": now + timedelta(days=9),
            "hourly_rate": 13.8,
            "required_count": 3,
            "requirements": ["Anglais courant", "Présentation soignée"],
            "status": "open",
            "created_at": now,
        },
        {
            "id": str(uuid.uuid4()),
            "company_id": company2_id,
            "title": "Manutentionnaire BTP",
            "sector": "BTP",
            "description": "Aide sur chantier - port de charges, nettoyage et rangement. EPI fournis.",
            "location": "Lyon 7ème",
            "start_date": now + timedelta(days=4),
            "end_date": now + timedelta(days=14),
            "hourly_rate": 13.5,
            "required_count": 2,
            "requirements": ["Bonne condition physique"],
            "status": "open",
            "created_at": now,
        },
    ]
    for m in missions:
        try:
            await db.missions.insert_one(m)
        except Exception:
            pass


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
