"""/api/admin/users/* — user CRUD, scope, active, promote."""
from datetime import datetime, timezone
from typing import Optional
import uuid

from fastapi import Depends, HTTPException

from core import (
    _doc_in_user_scope,
    _merge_query,
    _scope_user_query,
    db,
    hash_password,
    log_activity,
    require_admin,
)
from models import ActiveUpdate, AdminCreateUserIn, BookingOut, ScopeUpdate
from services import (
    _build_app_context,
    _build_company_map,
    _enrich_application,
    _enrich_mission,
    _user_to_public,
)

from routes import admin_router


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
        "admin.user.create",
        actor_id=admin["id"],
        target_type="user",
        target_id=uid,
        meta={"role": payload.role, "email": payload.email.lower()},
    )
    return _user_to_public(doc).dict()


@admin_router.patch("/users/{user_id}/scope")
async def admin_set_scope(user_id: str, payload: ScopeUpdate, admin=Depends(require_admin)):
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    if target.get("role") != "admin":
        raise HTTPException(status_code=400, detail="Le périmètre ne s'applique qu'aux admins")
    await db.users.update_one(
        {"id": user_id},
        {"$set": {
            "scope_sectors": payload.scope_sectors,
            "scope_cities": payload.scope_cities,
        }},
    )
    await log_activity(
        "admin.user.scope",
        actor_id=admin["id"],
        target_type="user",
        target_id=user_id,
        meta={
            "scope_sectors": payload.scope_sectors,
            "scope_cities": payload.scope_cities,
        },
    )
    return {"ok": True}


@admin_router.get("/users")
async def admin_users(
    role: Optional[str] = None,
    q: Optional[str] = None,
    active: Optional[bool] = None,
    admin=Depends(require_admin),
):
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
    docs = (
        await db.users.find(final, {"_id": 0, "hashed_password": 0})
        .sort("created_at", -1)
        .to_list(500)
    )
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
        missions = (
            await db.missions.find({"company_id": user_id}, {"_id": 0})
            .sort("created_at", -1)
            .to_list(200)
        )
        bookings = (
            await db.bookings.find({"company_id": user_id}, {"_id": 0})
            .sort("start_date", -1)
            .to_list(200)
        )
        cmap_local = await _build_company_map(missions)
        user["missions"] = [await _enrich_mission(m, cmap_local) for m in missions]
        user["bookings"] = [BookingOut(**b).dict() for b in bookings]
    elif doc["role"] == "candidate":
        apps = (
            await db.applications.find({"candidate_id": user_id}, {"_id": 0})
            .sort("created_at", -1)
            .to_list(200)
        )
        bookings = (
            await db.bookings.find({"candidate_id": user_id}, {"_id": 0})
            .sort("start_date", -1)
            .to_list(200)
        )
        mmap, cmap = await _build_app_context(apps)
        user["applications"] = [
            (await _enrich_application(a, mmap, cmap)).dict() for a in apps
        ]
        user["bookings"] = [BookingOut(**b).dict() for b in bookings]
    return user


@admin_router.patch("/users/{user_id}/active")
async def admin_set_active(user_id: str, payload: ActiveUpdate, admin=Depends(require_admin)):
    res = await db.users.update_one({"id": user_id}, {"$set": {"active": payload.active}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    await log_activity(
        "admin.user.toggle_active",
        actor_id=admin["id"],
        target_type="user",
        target_id=user_id,
        meta={"active": payload.active},
    )
    return {"ok": True, "active": payload.active}


@admin_router.post("/users/{user_id}/promote")
async def admin_promote(user_id: str, admin=Depends(require_admin)):
    res = await db.users.update_one({"id": user_id}, {"$set": {"role": "admin"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    await log_activity(
        "admin.user.promote",
        actor_id=admin["id"],
        target_type="user",
        target_id=user_id,
    )
    return {"ok": True, "role": "admin"}
