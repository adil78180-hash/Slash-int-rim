"""/api/admin/users/{id}/documents/* — KYC review endpoints."""
from datetime import datetime, timezone

from fastapi import Depends, HTTPException

from core import DOCUMENT_TYPES, db, log_activity, require_admin
from models import DocumentDecisionIn
from services import _build_doc_summary

from routes import admin_router


@admin_router.get("/users/{user_id}/documents")
async def admin_list_user_documents(user_id: str, admin=Depends(require_admin)):
    doc = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Utilisateur introuvable")
    return _build_doc_summary(doc)


@admin_router.get("/users/{user_id}/documents/{doc_type}/file")
async def admin_get_user_document(
    user_id: str, doc_type: str, admin=Depends(require_admin)
):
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
async def admin_decide_user_document(
    user_id: str,
    doc_type: str,
    payload: DocumentDecisionIn,
    admin=Depends(require_admin),
):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Type inconnu")
    if payload.status not in {"verified", "rejected", "pending"}:
        raise HTTPException(
            status_code=400, detail="Statut invalide (verified/rejected/pending)"
        )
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
