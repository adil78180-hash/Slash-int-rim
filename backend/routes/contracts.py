"""/api/contracts/* — user-facing contract endpoints."""
from datetime import datetime, timezone
from typing import List

from fastapi import Depends, HTTPException, Request
from fastapi.responses import HTMLResponse

from core import db, get_current_user, log_activity
from models import ContractOut, ContractSignIn
from services.contracts import _contract_to_out, build_contract_html

from routes import api_router


def _can_see(user: dict, contract: dict) -> bool:
    if user.get("role") in {"admin", "advisor"}:
        return True
    if user["id"] == contract["candidate_id"]:
        return True
    if user["id"] == contract["company_id"]:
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
    cursor = db.contracts.find(q, {"_id": 0}).sort("generated_at", -1).limit(300)
    return [_contract_to_out(d) async for d in cursor]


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
