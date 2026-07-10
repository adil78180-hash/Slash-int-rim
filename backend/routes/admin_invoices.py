"""/api/admin/invoices/* — generate, list, status, delete."""
import base64
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import Depends, HTTPException, Query
from fastapi.responses import Response

from core import INVOICE_STATUSES, db, log_activity, require_admin
from models import (
    AdminInvoiceUpdateIn,
    ExternalInvoiceIn,
    GenerateInvoicesIn,
    InvoiceOut,
    InvoiceStatusIn,
)
from services import _build_invoice_doc, _next_invoice_number, get_billing_settings

from routes import admin_router


@admin_router.post("/invoices/upload", response_model=InvoiceOut)
async def admin_upload_external_invoice(
    payload: ExternalInvoiceIn, admin=Depends(require_admin)
):
    """Upload an already-created invoice (PDF attached) as an external record.

    Useful when the agency has an invoice generated outside the platform
    (accounting software, paper mail, etc.) and wants it visible for both
    admin tracking and the target company.
    """
    if payload.period_end < payload.period_start:
        raise HTTPException(status_code=400, detail="Période invalide")
    if payload.total_ttc <= 0:
        raise HTTPException(status_code=400, detail="Montant invalide")

    # Validate the PDF
    try:
        raw = base64.b64decode(payload.external_pdf_base64, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="PDF joint invalide") from exc
    if len(raw) > 12 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="PDF trop volumineux (max 12 Mo)")

    # Resolve company
    company_name = (payload.company_name or "").strip() or None
    company_id = (payload.company_id or "").strip() or ""
    if company_id:
        c = await db.users.find_one({"id": company_id}, {"_id": 0})
        if not c:
            raise HTTPException(status_code=404, detail="Entreprise introuvable")
        company_name = company_name or (c.get("company_name") or c.get("email"))
    if not company_name:
        raise HTTPException(status_code=400, detail="Entreprise requise")

    status = payload.status or "issued"
    if status not in INVOICE_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")

    number = payload.number or f"EXT-{await _next_invoice_number()}"
    now = datetime.now(timezone.utc)
    iid = str(uuid.uuid4())
    vat_amount = round(payload.subtotal_ht * payload.vat_rate, 2)

    doc = {
        "id": iid,
        "_id": iid,
        "number": number,
        "company_id": company_id,
        "company_name": company_name,
        "period_start": payload.period_start,
        "period_end": payload.period_end,
        "lines": [],
        "subtotal_ht": float(payload.subtotal_ht),
        "vat_rate": float(payload.vat_rate),
        "vat_amount": vat_amount,
        "total_ttc": float(payload.total_ttc),
        "status": status,
        "issued_at": now if status != "draft" else None,
        "due_date": now + timedelta(days=30),
        "paid_at": now if status == "paid" else None,
        "notes": (payload.notes or "").strip() or None,
        "gocardless_link": None,
        "created_at": now,
        "updated_at": now,
        "is_external": True,
        "external_pdf_base64": payload.external_pdf_base64,
        "external_filename": payload.external_filename,
        "created_by": admin["id"],
        "month": now.strftime("%Y-%m"),
    }
    await db.invoices.insert_one(doc)
    await log_activity(
        "admin.invoice.external.upload",
        actor_id=admin["id"],
        target_type="invoice",
        target_id=iid,
        meta={"number": number, "amount": payload.total_ttc},
    )
    fresh = await db.invoices.find_one(
        {"id": iid}, {"_id": 0, "external_pdf_base64": 0}
    )
    fresh["has_external_pdf"] = True
    return InvoiceOut(**fresh)


@admin_router.get("/invoices/{invoice_id}/attachment")
async def admin_get_invoice_attachment(
    invoice_id: str, admin=Depends(require_admin)
):
    """Return the raw uploaded PDF of an external invoice."""
    doc = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    b64 = doc.get("external_pdf_base64")
    if not b64:
        raise HTTPException(status_code=404, detail="Aucun PDF joint")
    try:
        raw = base64.b64decode(b64)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="PDF corrompu") from exc
    filename = doc.get("external_filename") or f"facture_{doc.get('number', 'ext')}.pdf"
    return Response(
        content=raw,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@admin_router.post("/invoices/generate")
async def admin_generate_invoices(
    payload: GenerateInvoicesIn, admin=Depends(require_admin)
):
    """Genère 1 facture par entreprise pour les relevés VALIDÉS du mois."""
    try:
        yr, mo = payload.month.split("-")
        period_start = datetime(int(yr), int(mo), 1, tzinfo=timezone.utc)
        period_end = (
            datetime(
                int(yr) + (int(mo) == 12),
                (int(mo) % 12) + 1,
                1,
                tzinfo=timezone.utc,
            )
            - timedelta(seconds=1)
        )
    except (ValueError, IndexError):
        raise HTTPException(status_code=400, detail="month doit être au format YYYY-MM")

    q: dict = {
        "status": "validated",
        "week_start": {"$gte": period_start, "$lt": period_end},
    }
    if payload.company_id:
        q["company_id"] = payload.company_id
    ts_docs = await db.timesheets.find(q, {"_id": 0}).to_list(5000)
    if not ts_docs:
        raise HTTPException(status_code=404, detail="Aucun relevé validé sur cette période")

    by_company: dict = {}
    for d in ts_docs:
        by_company.setdefault(d["company_id"], []).append(d)

    bill = await get_billing_settings()
    created = []
    for company_id, ts_list in by_company.items():
        company = await db.users.find_one({"id": company_id}, {"_id": 0}) or {
            "id": company_id
        }
        existing = await db.invoices.find_one(
            {"company_id": company_id, "period_start": period_start}, {"_id": 0}
        )
        if existing:
            continue
        lines = []
        for ts in ts_list:
            mission = await db.missions.find_one({"id": ts["mission_id"]}, {"_id": 0}) or {}
            rate = float(mission.get("hourly_rate", 0))
            hours = float(ts.get("total_hours", 0))
            lines.append({
                "mission_id": ts["mission_id"],
                "mission_title": mission.get("title"),
                "week_start": ts["week_start"],
                "total_hours": hours,
                "hourly_rate_ht": rate,
                "line_total_ht": round(hours * rate, 2),
            })
        number = await _next_invoice_number()
        doc = _build_invoice_doc(company, lines, bill, period_start, period_end, number)
        await db.invoices.insert_one({**doc, "_id": doc["id"]})
        created.append(doc["number"])
        await log_activity(
            "admin.invoice.generated",
            actor_id=admin["id"],
            target_type="invoice",
            target_id=doc["id"],
            meta={
                "number": doc["number"],
                "company_id": company_id,
                "total_ttc": doc["total_ttc"],
            },
        )
    return {"created": created, "count": len(created)}


@admin_router.get("/invoices", response_model=List[InvoiceOut])
async def admin_list_invoices(
    status_filter: Optional[str] = Query(None, alias="status"),
    admin=Depends(require_admin),
):
    q: dict = {}
    if status_filter and status_filter in INVOICE_STATUSES:
        q["status"] = status_filter
    cursor = db.invoices.find(q, {"_id": 0}).sort("created_at", -1).limit(500)
    return [InvoiceOut(**d) async for d in cursor]


@admin_router.patch("/invoices/{invoice_id}/status", response_model=InvoiceOut)
async def admin_set_invoice_status(
    invoice_id: str, payload: InvoiceStatusIn, admin=Depends(require_admin)
):
    if payload.status not in INVOICE_STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    now = datetime.now(timezone.utc)
    update = {"status": payload.status, "updated_at": now}
    if payload.status == "issued" and not inv.get("issued_at"):
        update["issued_at"] = now
    if payload.status == "paid":
        update["paid_at"] = now
    if payload.notes is not None:
        update["notes"] = payload.notes
    await db.invoices.update_one({"id": invoice_id}, {"$set": update})
    await log_activity(
        f"admin.invoice.{payload.status}",
        actor_id=admin["id"],
        target_type="invoice",
        target_id=invoice_id,
        meta={"number": inv.get("number")},
    )
    fresh = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    return InvoiceOut(**fresh)


@admin_router.patch("/invoices/{invoice_id}", response_model=InvoiceOut)
async def admin_update_invoice(
    invoice_id: str, payload: AdminInvoiceUpdateIn, admin=Depends(require_admin)
):
    """Full invoice edit — status, notes, due_date, vat_rate, lines.

    Recomputes subtotal_ht / vat_amount / total_ttc whenever lines or vat_rate
    change. Status transitions also update issued_at / paid_at.
    """
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")

    now = datetime.now(timezone.utc)
    update: dict = {"updated_at": now}
    meta: dict = {}

    if payload.status is not None:
        if payload.status not in INVOICE_STATUSES:
            raise HTTPException(status_code=400, detail="Statut invalide")
        update["status"] = payload.status
        meta["status"] = payload.status
        if payload.status == "issued" and not inv.get("issued_at"):
            update["issued_at"] = now
        if payload.status == "paid" and not inv.get("paid_at"):
            update["paid_at"] = now

    if payload.notes is not None:
        update["notes"] = payload.notes
        meta["notes"] = payload.notes

    if payload.due_date is not None:
        update["due_date"] = payload.due_date
        meta["due_date"] = payload.due_date.isoformat()

    lines = payload.lines if payload.lines is not None else inv.get("lines", [])
    vat_rate = payload.vat_rate if payload.vat_rate is not None else float(inv.get("vat_rate", 0.20))

    if payload.lines is not None or payload.vat_rate is not None:
        clean_lines: list = []
        for li in lines:
            hours = float(li.get("total_hours", 0) or 0)
            rate = float(li.get("hourly_rate_ht", 0) or 0)
            total = round(hours * rate, 2)
            clean_lines.append({
                "mission_id": li.get("mission_id"),
                "mission_title": li.get("mission_title"),
                "week_start": li.get("week_start"),
                "total_hours": hours,
                "hourly_rate_ht": rate,
                "line_total_ht": total,
            })
        subtotal = round(sum(li["line_total_ht"] for li in clean_lines), 2)
        vat_amount = round(subtotal * vat_rate, 2)
        total_ttc = round(subtotal + vat_amount, 2)
        update["lines"] = clean_lines
        update["subtotal_ht"] = subtotal
        update["vat_rate"] = vat_rate
        update["vat_amount"] = vat_amount
        update["total_ttc"] = total_ttc
        meta["subtotal_ht"] = subtotal
        meta["total_ttc"] = total_ttc

    if len(update) == 1:  # only updated_at
        raise HTTPException(status_code=400, detail="Aucune valeur à mettre à jour")

    await db.invoices.update_one({"id": invoice_id}, {"$set": update})
    await log_activity(
        "admin.invoice.update",
        actor_id=admin["id"],
        target_type="invoice",
        target_id=invoice_id,
        meta=meta,
    )
    fresh = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    return InvoiceOut(**fresh)


@admin_router.delete("/invoices/{invoice_id}")
async def admin_delete_invoice(invoice_id: str, admin=Depends(require_admin)):
    inv = await db.invoices.find_one({"id": invoice_id}, {"_id": 0})
    if not inv:
        raise HTTPException(status_code=404, detail="Facture introuvable")
    await db.invoices.delete_one({"id": invoice_id})
    await log_activity(
        "admin.invoice.delete",
        actor_id=admin["id"],
        target_type="invoice",
        target_id=invoice_id,
        meta={"number": inv.get("number")},
    )
    return {"ok": True}
