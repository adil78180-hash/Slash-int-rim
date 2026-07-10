"""/api/payments/* — Stripe Checkout integration for invoice payments.

Flow:
  1. Company clicks "Pay invoice" -> POST /api/payments/checkout-session
  2. Backend creates a Stripe Checkout Session with mode="payment",
     line_items reflecting the invoice, and payment_method_types = card + sepa_debit.
  3. Client opens session.url in a WebView / new tab.
  4. Stripe fires webhook events -> POST /api/payments/webhook
  5. On payment_intent.succeeded, invoice is marked as "paid".
"""
import os
from typing import Optional

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from core import db, get_current_user, log_activity
from routes import api_router

stripe.api_key = os.environ.get("STRIPE_API_KEY", "sk_test_emergent")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")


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
            raise HTTPException(
                status_code=400, detail=f"Signature invalide : {exc}"
            ) from exc
    else:
        # No secret configured yet — parse without verification (dev-only).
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
