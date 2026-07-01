"""/api/profile/documents/* — candidate KYC document endpoints."""
from datetime import datetime, timezone

from fastapi import Depends, HTTPException

from core import DOCUMENT_TYPES, MAX_DOC_SIZE, db, get_current_user, log_activity
from models import DocumentUploadIn
from services import _build_doc_summary

from routes import api_router


@api_router.get("/profile/documents")
async def list_my_documents(user=Depends(get_current_user)):
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return _build_doc_summary(fresh or {})


@api_router.post("/profile/documents/{doc_type}")
async def upload_my_document(
    doc_type: str, payload: DocumentUploadIn, user=Depends(get_current_user)
):
    if doc_type not in DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail=f"Type de document inconnu: {doc_type}")
    if len(payload.data) > MAX_DOC_SIZE:
        raise HTTPException(status_code=413, detail="Fichier trop volumineux (max 6 Mo).")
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
        raise HTTPException(status_code=400, detail=f"Type de document inconnu: {doc_type}")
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
