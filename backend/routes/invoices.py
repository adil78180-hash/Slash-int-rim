"""/api/invoices/* — candidate/company-facing invoice endpoints."""
from typing import List

from fastapi import Depends, HTTPException
from fastapi.responses import HTMLResponse

from core import db, get_current_user
from models import InvoiceOut
from services import _invoice_html, get_billing_settings

from routes import api_router


@api_router.get("/invoices/me", response_model=List[InvoiceOut])
async def my_invoices(user=Depends(get_current_user)):
    if user["role"] != "company":
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")
    cursor = (
        db.invoices.find({"company_id": user["id"]}, {"_id": 0})
        .sort("created_at", -1)
        .limit(200)
    )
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


@api_router.get("/invoices/{invoice_id}/pdf")
async def get_invoice_pdf(invoice_id: str, user=Depends(get_current_user)):
    """Returns the invoice as printable HTML (browser saves as PDF)."""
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
