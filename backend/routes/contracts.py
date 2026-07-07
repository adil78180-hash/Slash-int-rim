"""/api/contracts/* — user-facing contract endpoints."""
import base64
import uuid
from datetime import datetime, timezone
from typing import List

from fastapi import Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, Response

from core import CONTRACT_STATUSES, db, get_current_user, log_activity
from models import ContractOut, ContractSignIn, ExternalContractIn
from services.contracts import _contract_to_out, _next_contract_number, build_contract_html

from routes import api_router


def _can_see(user: dict, contract: dict) -> bool:
    if user.get("role") in {"admin", "advisor"}:
        return True
    if user["id"] == contract.get("candidate_id"):
        return True
    if user["id"] == contract.get("company_id"):
        return True
    return False


@api_router.get("/contracts/me", response_model=List[ContractOut])
async def my_contracts(user=Depends(get_current_user)):
    if user["role"] == "candidate":
        q = {"candidate_id": user["id"]}
    elif user["role"] == "company":
        q = {"company_id": user["id"]}
    elif user["role"] in {"admin", "advisor"}:
        q = {}
    else:
        raise HTTPException(status_code=403, detail="Non autorisé")
    cursor = db.contracts.find(q, {"_id": 0, "external_pdf_base64": 0}).sort(
        "generated_at", -1
    ).limit(300)
    return [_contract_to_out(d) async for d in cursor]


@api_router.post("/contracts/upload", response_model=ContractOut)
async def upload_external_contract(
    payload: ExternalContractIn, user=Depends(get_current_user)
):
    """Allow a candidate or a company to upload an existing contract (already
    signed off-platform) into their own contracts list.

    - Candidates create a "mission" contract linked to themselves.
    - Companies create a "mise_a_disposition" contract linked to themselves.
    - A PDF attachment is required (this is the contract file).
    """
    role = user.get("role")
    if role not in {"candidate", "company"}:
        raise HTTPException(status_code=403, detail="Réservé aux intérimaires et entreprises")

    # Force the contract type based on user role
    if role == "candidate":
        payload.type = "mission"
        payload.candidate_id = user["id"]
    else:
        payload.type = "mise_a_disposition"
        payload.company_id = user["id"]

    if payload.end_date <= payload.start_date:
        raise HTTPException(
            status_code=400, detail="La date de fin doit être postérieure à la date de début"
        )

    if not payload.external_pdf_base64:
        raise HTTPException(
            status_code=400, detail="Un PDF du contrat signé est requis"
        )
    try:
        raw = base64.b64decode(payload.external_pdf_base64, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="PDF joint invalide") from exc
    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF trop volumineux (max 8 Mo)")

    # Resolve candidate / company display names
    candidate_name = (payload.candidate_name or "").strip() or None
    company_name = (payload.company_name or "").strip() or None
    if role == "candidate":
        me = await db.users.find_one({"id": user["id"]}, {"_id": 0})
        candidate_name = candidate_name or (me.get("full_name") or me.get("email"))
        if not company_name:
            raise HTTPException(status_code=400, detail="Nom de l'entreprise requis")
    else:
        me = await db.users.find_one({"id": user["id"]}, {"_id": 0})
        company_name = company_name or (me.get("company_name") or me.get("email"))
        if not candidate_name:
            raise HTTPException(status_code=400, detail="Nom de l'intérimaire requis")

    now = datetime.now(timezone.utc)
    cid = str(uuid.uuid4())
    number = await _next_contract_number(payload.type)
    number = f"EXT-{number}"

    # An uploaded contract is treated as already signed (this side of it)
    doc = {
        "id": cid,
        "_id": cid,
        "number": number,
        "type": payload.type,
        "status": "signed",
        "booking_id": "",
        "mission_id": "",
        "mission_title": payload.mission_title.strip() or "Contrat externe",
        "candidate_id": payload.candidate_id or "",
        "candidate_name": candidate_name,
        "company_id": payload.company_id or "",
        "company_name": company_name,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "hourly_rate": float(payload.hourly_rate or 0),
        "motif": payload.motif,
        "location": (payload.location or "").strip(),
        "notes": (payload.notes or "").strip() or None,
        "generated_at": now,
        "candidate_signed_at": now if role == "candidate" else None,
        "candidate_signer_id": user["id"] if role == "candidate" else None,
        "company_signed_at": now if role == "company" else None,
        "company_signer_id": user["id"] if role == "company" else None,
        "updated_at": now,
        "is_external": True,
        "external_pdf_base64": payload.external_pdf_base64,
        "external_filename": payload.external_filename,
        "created_by": user["id"],
    }
    await db.contracts.insert_one(doc)
    await log_activity(
        f"contract.external.upload.{role}",
        actor_id=user["id"],
        target_type="contract",
        target_id=cid,
        meta={"type": payload.type, "number": number},
    )
    fresh = await db.contracts.find_one(
        {"id": cid}, {"_id": 0, "external_pdf_base64": 0}
    )
    return _contract_to_out(fresh)


@api_router.get("/contracts/{contract_id}/attachment")
async def get_contract_attachment(contract_id: str, user=Depends(get_current_user)):
    """Download the raw uploaded PDF (owner/admin/advisor only)."""
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    if not _can_see(user, doc):
        raise HTTPException(status_code=403, detail="Non autorisé")
    b64 = doc.get("external_pdf_base64")
    if not b64:
        raise HTTPException(status_code=404, detail="Aucun PDF joint")
    try:
        raw = base64.b64decode(b64)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="PDF joint corrompu") from exc
    filename = doc.get("external_filename") or f"contrat_{doc.get('number', 'ext')}.pdf"
    return Response(
        content=raw,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@api_router.delete("/contracts/{contract_id}")
async def delete_own_contract(contract_id: str, user=Depends(get_current_user)):
    """Delete an EXTERNAL contract that the user uploaded themselves."""
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    if not doc.get("is_external"):
        raise HTTPException(
            status_code=400, detail="Seuls les contrats externes uploadés peuvent être supprimés"
        )
    if doc.get("created_by") != user["id"] and user.get("role") not in {"admin", "advisor"}:
        raise HTTPException(status_code=403, detail="Non autorisé")
    await db.contracts.delete_one({"id": contract_id})
    await log_activity(
        "contract.external.delete",
        actor_id=user["id"],
        target_type="contract",
        target_id=contract_id,
    )
    return {"ok": True}


@api_router.get("/contracts/{contract_id}", response_model=ContractOut)
async def get_contract(contract_id: str, user=Depends(get_current_user)):
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    if not _can_see(user, doc):
        raise HTTPException(status_code=403, detail="Non autorisé")
    return _contract_to_out(doc)


@api_router.get("/contracts/{contract_id}/pdf")
async def get_contract_pdf(contract_id: str, user=Depends(get_current_user)):
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    if not _can_see(user, doc):
        raise HTTPException(status_code=403, detail="Non autorisé")
    return HTMLResponse(content=await build_contract_html(doc))


@api_router.post("/contracts/{contract_id}/sign", response_model=ContractOut)
async def sign_contract(
    contract_id: str,
    payload: ContractSignIn,
    request: Request,
    user=Depends(get_current_user),
):
    if not payload.accept:
        raise HTTPException(status_code=400, detail="Acceptation requise")
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")

    kind = doc["type"]
    now = datetime.now(timezone.utc)
    ip = request.client.host if request.client else ""
    ua = request.headers.get("user-agent", "")

    if kind == "mission":
        # Candidate must sign
        if user["id"] != doc["candidate_id"]:
            raise HTTPException(
                status_code=403,
                detail="Seul l'intérimaire concerné peut signer ce contrat de mission",
            )
        if doc.get("candidate_signed_at"):
            raise HTTPException(status_code=400, detail="Contrat déjà signé")
        update = {
            "candidate_signed_at": now,
            "candidate_signer_id": user["id"],
            "candidate_signature_meta": {
                "ip": ip,
                "user_agent": ua,
                "signed_at": now,
                "acceptance": "J'ai lu et j'accepte les termes du contrat.",
            },
            "status": "signed",
            "updated_at": now,
        }
    elif kind == "mise_a_disposition":
        # Company or their contact must sign
        if user["id"] != doc["company_id"] and user.get("role") not in {"admin", "advisor"}:
            raise HTTPException(
                status_code=403,
                detail="Seule l'entreprise cliente peut signer ce contrat de mise à disposition",
            )
        if doc.get("company_signed_at"):
            raise HTTPException(status_code=400, detail="Contrat déjà signé")
        update = {
            "company_signed_at": now,
            "company_signer_id": user["id"],
            "company_signature_meta": {
                "ip": ip,
                "user_agent": ua,
                "signed_at": now,
                "acceptance": "L'entreprise confirme le motif et les conditions.",
            },
            "status": "signed",
            "updated_at": now,
        }
    else:
        raise HTTPException(status_code=400, detail="Type de contrat inconnu")

    await db.contracts.update_one({"id": contract_id}, {"$set": update})
    await log_activity(
        f"contract.sign.{kind}",
        actor_id=user["id"],
        target_type="contract",
        target_id=contract_id,
        meta={"role": user.get("role"), "ip": ip},
    )
    fresh = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    return _contract_to_out(fresh)
