"""/api/admin/contracts/* — admin management of contracts."""
import base64
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import Depends, HTTPException, Query
from fastapi.responses import Response

from core import CONTRACT_STATUSES, db, log_activity, require_admin
from models import ContractOut, ContractUpdateIn, ExternalContractIn
from services.contracts import _contract_to_out, _next_contract_number, generate_contracts_for_booking

from routes import admin_router


@admin_router.get("/contracts", response_model=List[ContractOut])
async def admin_list_contracts(
    status_filter: Optional[str] = Query(None, alias="status"),
    kind: Optional[str] = Query(None, alias="type"),
    admin=Depends(require_admin),
):
    q: dict = {}
    if status_filter and status_filter in CONTRACT_STATUSES:
        q["status"] = status_filter
    if kind and kind in {"mission", "mise_a_disposition"}:
        q["type"] = kind
    cursor = db.contracts.find(q, {"_id": 0, "external_pdf_base64": 0}).sort(
        "generated_at", -1
    ).limit(500)
    return [_contract_to_out(d) async for d in cursor]


@admin_router.post("/contracts", response_model=ContractOut)
async def admin_create_external_contract(
    payload: ExternalContractIn, admin=Depends(require_admin)
):
    """Create an external/manual contract (mission OR mise à disposition).

    - Not linked to a booking (``booking_id`` will be the empty string).
    - Optionally attaches a base64-encoded PDF that will be served as-is.
    - Otherwise the standard HTML template will be generated on the fly.
    """
    if payload.type not in {"mission", "mise_a_disposition"}:
        raise HTTPException(status_code=400, detail="Type de contrat invalide")
    if payload.end_date <= payload.start_date:
        raise HTTPException(
            status_code=400, detail="La date de fin doit être postérieure à la date de début"
        )

    # Resolve candidate name from id if provided
    candidate_name = (payload.candidate_name or "").strip() or None
    candidate_id = (payload.candidate_id or "").strip() or ""
    if candidate_id:
        u = await db.users.find_one({"id": candidate_id}, {"_id": 0})
        if not u:
            raise HTTPException(status_code=404, detail="Intérimaire introuvable")
        candidate_name = candidate_name or (u.get("full_name") or u.get("email"))

    company_name = (payload.company_name or "").strip() or None
    company_id = (payload.company_id or "").strip() or ""
    if company_id:
        c = await db.users.find_one({"id": company_id}, {"_id": 0})
        if not c:
            raise HTTPException(status_code=404, detail="Entreprise introuvable")
        company_name = company_name or (c.get("company_name") or c.get("email"))

    if not candidate_name and payload.type == "mission":
        raise HTTPException(
            status_code=400,
            detail="Le nom de l'intérimaire est requis pour un contrat de mission",
        )
    if not company_name and payload.type == "mise_a_disposition":
        raise HTTPException(
            status_code=400,
            detail="Le nom de l'entreprise est requis pour une mise à disposition",
        )

    # Validate the PDF if provided
    pdf_b64 = payload.external_pdf_base64
    if pdf_b64:
        try:
            raw = base64.b64decode(pdf_b64, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail="PDF joint invalide") from exc
        if len(raw) > 8 * 1024 * 1024:  # 8 MB
            raise HTTPException(status_code=400, detail="PDF joint trop volumineux (max 8 Mo)")

    status = payload.status
    if status and status not in CONTRACT_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    if not status:
        status = "pending_candidate" if payload.type == "mission" else "pending_company"

    now = datetime.now(timezone.utc)
    cid = str(uuid.uuid4())
    number = await _next_contract_number(payload.type)
    # Prefix external numbers with "EXT-" so admins spot them quickly
    number = f"EXT-{number}"

    doc = {
        "id": cid,
        "_id": cid,
        "number": number,
        "type": payload.type,
        "status": status,
        "booking_id": "",  # external contract, no booking
        "mission_id": "",
        "mission_title": payload.mission_title.strip(),
        "candidate_id": candidate_id,
        "candidate_name": candidate_name,
        "company_id": company_id,
        "company_name": company_name,
        "start_date": payload.start_date,
        "end_date": payload.end_date,
        "hourly_rate": float(payload.hourly_rate),
        "motif": payload.motif,
        "location": payload.location.strip(),
        "notes": (payload.notes or "").strip() or None,
        "generated_at": now,
        "candidate_signed_at": None,
        "candidate_signer_id": None,
        "candidate_signature_meta": None,
        "company_signed_at": None,
        "company_signer_id": None,
        "company_signature_meta": None,
        "updated_at": now,
        "is_external": True,
        "external_pdf_base64": pdf_b64 or None,
        "external_filename": (payload.external_filename or None),
        "created_by": admin["id"],
    }
    await db.contracts.insert_one(doc)
    await log_activity(
        "admin.contract.external.create",
        actor_id=admin["id"],
        target_type="contract",
        target_id=cid,
        meta={
            "type": payload.type,
            "number": number,
            "with_pdf": bool(pdf_b64),
        },
    )
    fresh = await db.contracts.find_one({"id": cid}, {"_id": 0})
    return _contract_to_out(fresh)


@admin_router.get("/contracts/{contract_id}/attachment")
async def admin_get_contract_attachment(contract_id: str, admin=Depends(require_admin)):
    """Download the raw uploaded PDF for an external contract."""
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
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


@admin_router.post("/bookings/{booking_id}/contracts/generate")
async def admin_generate_contracts(booking_id: str, admin=Depends(require_admin)):
    booking = await db.bookings.find_one({"id": booking_id}, {"_id": 0})
    if not booking:
        raise HTTPException(status_code=404, detail="Réservation introuvable")
    created = await generate_contracts_for_booking(booking)
    await log_activity(
        "admin.contract.generate",
        actor_id=admin["id"],
        target_type="booking",
        target_id=booking_id,
        meta={"created": created},
    )
    return {"created": created, "count": len(created)}


@admin_router.patch("/contracts/{contract_id}", response_model=ContractOut)
async def admin_update_contract(
    contract_id: str, payload: ContractUpdateIn, admin=Depends(require_admin)
):
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    now = datetime.now(timezone.utc)
    update: dict = {"updated_at": now}
    if payload.motif is not None:
        update["motif"] = payload.motif
    if payload.status is not None:
        if payload.status not in CONTRACT_STATUSES:
            raise HTTPException(status_code=400, detail="Statut invalide")
        update["status"] = payload.status
    if payload.notes is not None:
        update["notes"] = payload.notes
    if len(update) == 1:
        raise HTTPException(status_code=400, detail="Aucune valeur à mettre à jour")
    await db.contracts.update_one({"id": contract_id}, {"$set": update})
    await log_activity(
        "admin.contract.update",
        actor_id=admin["id"],
        target_type="contract",
        target_id=contract_id,
        meta=update,
    )
    fresh = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    return _contract_to_out(fresh)


@admin_router.delete("/contracts/{contract_id}")
async def admin_delete_contract(contract_id: str, admin=Depends(require_admin)):
    doc = await db.contracts.find_one({"id": contract_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Contrat introuvable")
    await db.contracts.delete_one({"id": contract_id})
    await log_activity(
        "admin.contract.delete",
        actor_id=admin["id"],
        target_type="contract",
        target_id=contract_id,
        meta={"number": doc.get("number"), "type": doc.get("type")},
    )
    return {"ok": True}


@admin_router.get("/motifs")
async def admin_list_motifs():
    from core import LEGAL_MOTIFS
    return {"items": [{"key": k, "label": v} for k, v in LEGAL_MOTIFS.items()]}
