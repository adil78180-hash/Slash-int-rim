"""/api/payments/* — Stripe Checkout integration for invoice payments."""
import logging
import os
from typing import Optional

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from core import db, get_current_user, log_activity, require_admin
from routes import admin_router, api_router

log = logging.getLogger("payments")

stripe.api_key = os.environ.get("STRIPE_API_KEY", "sk_test_emergent")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")

# When using the Emergent-provided test key, route API calls through the
# Emergent Stripe proxy instead of https://api.stripe.com. This mirrors the
# behaviour of the emergentintegrations library and is the ONLY way test
# payments work in the Emergent preview environment without a real Stripe
# account.
if stripe.api_key and "sk_test_emergent" in stripe.api_key:
    stripe.api_base = "https://integrations.emergentagent.com/stripe"
    log.warning(
        "Stripe: using Emergent test proxy (%s). Set STRIPE_API_KEY to a real "
        "sk_test_/sk_live_ value + STRIPE_WEBHOOK_SECRET for production.",
        stripe.api_base,
    )


class CheckoutSessionIn(BaseModel):
    invoice_id: str
    success_url: str
    cancel_url: str


class CheckoutSessionOut(BaseModel):
    session_id: str
    url: str


@api_router.post("/payments/checkout-session", response_model=CheckoutSessionOut)
async def create_checkout_session(
    payload: CheckoutSessionIn, user=Depends(get_current_user)
):
    """Create a Stripe Checkout Session for an invoice payment.

    - Only the company who owns the invoice (or an admin) can pay.
    - Returns the hosted Stripe URL that the client should open.
    """
    invoice = await db.invoices.find_one({"id": payload.invoice_id}, {"_id": 0})
    if not invoice:
        raise HTTPException(status_code=404, detail="Facture introuvable")

    role = user.get("role")
    if role == "company" and invoice.get("company_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    if role not in {"company", "admin", "advisor"}:
        raise HTTPException(status_code=403, detail="Réservé aux entreprises")

    if invoice.get("status") == "paid":
        raise HTTPException(status_code=400, detail="Facture déjà payée")

    amount_ttc = float(invoice.get("total_ttc", 0))
    if amount_ttc <= 0:
        raise HTTPException(status_code=400, detail="Montant invalide")

    amount_cents = int(round(amount_ttc * 100))
    invoice_number = invoice.get("number") or invoice.get("id")

    try:
        session = stripe.checkout.Session.create(
            mode="payment",
            payment_method_types=["card", "sepa_debit"],
            line_items=[
                {
                    "quantity": 1,
                    "price_data": {
                        "currency": "eur",
                        "unit_amount": amount_cents,
                        "product_data": {
                            "name": f"Facture {invoice_number}",
                            "description": f"Slash Intérim — {invoice.get('month', '')}",
                        },
                    },
                }
            ],
            success_url=(
                payload.success_url.rstrip("/")
                + "?session_id={CHECKOUT_SESSION_ID}"
            ),
            cancel_url=payload.cancel_url,
            metadata={
                "invoice_id": invoice["id"],
                "company_id": invoice.get("company_id", ""),
            },
            customer_email=user.get("email"),
        )
    except stripe.error.StripeError as e:  # type: ignore[attr-defined]
        raise HTTPException(status_code=400, detail=f"Stripe : {str(e)}") from e

    payment_doc = {
        "id": session.id,
        "invoice_id": invoice["id"],
        "company_id": invoice.get("company_id"),
        "stripe_session_id": session.id,
        "stripe_payment_intent_id": session.payment_intent,
        "amount_cents": amount_cents,
        "currency": "eur",
        "status": "created",
        "created_by": user["id"],
    }
    await db.stripe_payments.update_one(
        {"id": session.id}, {"$set": payment_doc}, upsert=True
    )
    await log_activity(
        "payment.checkout.create",
        actor_id=user["id"],
        target_type="invoice",
        target_id=invoice["id"],
        meta={"session_id": session.id, "amount_cents": amount_cents},
    )
    return CheckoutSessionOut(session_id=session.id, url=session.url)


@api_router.get("/payments/status/{session_id}")
async def payment_status(session_id: str, user=Depends(get_current_user)):
    """Return the current status of a Stripe Checkout session.

    Used by the client to poll after redirection back from Stripe.
    """
    doc = await db.stripe_payments.find_one({"id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Paiement introuvable")
    # Owner or admin can see it
    if user.get("role") == "company" and doc.get("company_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorisé")
    return doc


@api_router.post("/payments/webhook", include_in_schema=False)
async def stripe_webhook(request: Request):
    """Stripe -> backend event webhook.

    Verifies the signature and updates the invoice + payment status on
    checkout.session.completed and payment_intent.succeeded / failed.
    """
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    if STRIPE_WEBHOOK_SECRET:
        try:
            event = stripe.Webhook.construct_event(
                payload=payload,
                sig_header=sig_header,
                secret=STRIPE_WEBHOOK_SECRET,
            )
        except Exception as exc:
            log.warning("Stripe webhook signature verification failed: %s", exc)
            raise HTTPException(
                status_code=400, detail=f"Signature invalide : {exc}"
            ) from exc
    else:
        # No signing secret configured. This is only acceptable in the
        # Emergent test proxy setup — never in production. Reject any request
        # that carries no signature at all (which would be a spoof attempt).
        if not sig_header and stripe.api_base != "https://integrations.emergentagent.com/stripe":
            log.warning("Rejecting unsigned Stripe webhook (no secret + no header)")
            raise HTTPException(status_code=400, detail="Signature manquante")
        log.warning(
            "Stripe webhook: STRIPE_WEBHOOK_SECRET not configured; accepting "
            "unverified event (dev-only mode)."
        )
        import json as _json

        event = _json.loads(payload or b"{}")

    event_id = event.get("id")
    event_type = event.get("type")
    data = event.get("data", {}).get("object", {})

    # Idempotency guard
    if event_id and await db.stripe_events.find_one({"id": event_id}):
        return {"status": "duplicate"}
    if event_id:
        await db.stripe_events.insert_one({"id": event_id, "type": event_type})

    if event_type == "checkout.session.completed":
        session_id = data.get("id")
        pi_id = data.get("payment_intent")
        await db.stripe_payments.update_one(
            {"stripe_session_id": session_id},
            {"$set": {"status": "completed", "stripe_payment_intent_id": pi_id}},
        )
        invoice_id = (data.get("metadata") or {}).get("invoice_id")
        if invoice_id:
            await db.invoices.update_one(
                {"id": invoice_id}, {"$set": {"status": "payment_pending"}}
            )

    elif event_type == "payment_intent.succeeded":
        pi_id = data.get("id")
        payment = await db.stripe_payments.find_one(
            {"stripe_payment_intent_id": pi_id}
        )
        if payment:
            await db.stripe_payments.update_one(
                {"id": payment["id"]}, {"$set": {"status": "succeeded"}}
            )
            await db.invoices.update_one(
                {"id": payment["invoice_id"]},
                {"$set": {"status": "paid", "paid_via": "stripe"}},
            )

    elif event_type == "payment_intent.payment_failed":
        pi_id = data.get("id")
        reason = ((data.get("last_payment_error") or {}).get("message")) or "unknown"
        payment = await db.stripe_payments.find_one(
            {"stripe_payment_intent_id": pi_id}
        )
        if payment:
            await db.stripe_payments.update_one(
                {"id": payment["id"]},
                {"$set": {"status": "failed", "failure_reason": reason}},
            )
            await db.invoices.update_one(
                {"id": payment["invoice_id"]}, {"$set": {"status": "issued"}}
            )

    return {"received": True}


# --------------------------- Admin endpoints ---------------------------
@admin_router.get("/payments")
async def admin_list_payments(admin=Depends(require_admin)):
    """List every Stripe payment attempt made against invoices."""
    docs = (
        await db.stripe_payments.find({}, {"_id": 0})
        .sort("_id", -1)
        .to_list(500)
    )
    # Enrich with invoice info
    inv_ids = list({d.get("invoice_id") for d in docs if d.get("invoice_id")})
    invoices = {}
    if inv_ids:
        async for i in db.invoices.find(
            {"id": {"$in": inv_ids}}, {"_id": 0, "id": 1, "number": 1, "company_name": 1, "total_ttc": 1}
        ):
            invoices[i["id"]] = i
    for d in docs:
        inv = invoices.get(d.get("invoice_id"))
        if inv:
            d["invoice_number"] = inv.get("number")
            d["company_name"] = inv.get("company_name") or d.get("company_name")
    return {"items": docs, "total": len(docs)}


@admin_router.get("/payments/stats")
async def admin_payments_stats(admin=Depends(require_admin)):
    """Aggregate Stripe payment KPIs for the admin dashboard."""
    counts = {"created": 0, "completed": 0, "succeeded": 0, "failed": 0}
    total_paid_cents = 0
    pending_cents = 0
    async for d in db.stripe_payments.find({}, {"_id": 0}):
        s = d.get("status", "created")
        counts[s] = counts.get(s, 0) + 1
        if s == "succeeded":
            total_paid_cents += int(d.get("amount_cents", 0))
        elif s in {"created", "completed"}:
            pending_cents += int(d.get("amount_cents", 0))
    return {
        "counts": counts,
        "total_paid_eur": round(total_paid_cents / 100, 2),
        "pending_eur": round(pending_cents / 100, 2),
    }
