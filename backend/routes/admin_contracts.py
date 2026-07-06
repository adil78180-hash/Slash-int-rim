"""/api/admin/contracts/* — admin management of contracts."""
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import Depends, HTTPException, Query

from core import CONTRACT_STATUSES, db, log_activity, require_admin
from models import ContractOut, ContractUpdateIn
from services.contracts import _contract_to_out, generate_contracts_for_booking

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
    cursor = db.contracts.find(q, {"_id": 0}).sort("generated_at", -1).limit(500)
    return [_contract_to_out(d) async for d in cursor]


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
