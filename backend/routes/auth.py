"""/api/auth/* and /api/profile update."""
from datetime import datetime, timezone
import uuid

from fastapi import Depends, HTTPException

from core import create_token, db, get_current_user, hash_password, log_activity, verify_password
from models import AuthOut, LoginIn, ProfileUpdate, RegisterIn, UserPublic
from services import _user_to_public

from routes import api_router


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
    await log_activity(
        "user.register",
        actor_id=user_id,
        target_type="user",
        target_id=user_id,
        meta={"role": payload.role, "email": payload.email.lower()},
    )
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
    await log_activity(
        "user.login", actor_id=user["id"], target_type="user",
        target_id=user["id"], meta={"role": user["role"]},
    )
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
