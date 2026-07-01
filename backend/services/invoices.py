"""Invoice generation helpers."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from core import GOCARDLESS_LINK, db


async def _next_invoice_number() -> str:
    year = datetime.now(timezone.utc).year
    count = await db.invoices.count_documents({"number": {"$regex": f"^F-{year}-"}})
    return f"F-{year}-{count + 1:04d}"


def _build_invoice_doc(
    company: dict,
    lines: list,
    bill: dict,
    period_start: datetime,
    period_end: datetime,
    number: str,
) -> dict:
    subtotal = sum(line["line_total_ht"] for line in lines)
    vat_rate = float(bill.get("vat_rate", 0.20))
    vat_amount = round(subtotal * vat_rate, 2)
    total_ttc = round(subtotal + vat_amount, 2)
    now = datetime.now(timezone.utc)
    due = now + timedelta(days=int(bill.get("payment_terms_days", 30)))
    return {
        "id": str(uuid.uuid4()),
        "number": number,
        "company_id": company["id"],
        "company_name": company.get("company_name") or company.get("email"),
        "company_email": company.get("email"),
        "period_start": period_start,
        "period_end": period_end,
        "lines": lines,
        "subtotal_ht": round(subtotal, 2),
        "vat_rate": vat_rate,
        "vat_amount": vat_amount,
        "total_ttc": total_ttc,
        "status": "draft",
        "issued_at": None,
        "due_date": due,
        "paid_at": None,
        "notes": None,
        "gocardless_link": bill.get("gocardless_share_link") or GOCARDLESS_LINK,
        "created_at": now,
        "updated_at": now,
    }


def _invoice_html(inv: dict, bill: dict, company: dict) -> str:
    """Generate a print-ready HTML invoice (Cmd+P → Save as PDF)."""
    period = (
        f"{inv['period_start'].strftime('%B %Y')}"
        if isinstance(inv["period_start"], datetime)
        else ""
    )
    due = inv["due_date"].strftime("%d/%m/%Y") if inv.get("due_date") else "-"
    issued = (
        inv["issued_at"].strftime("%d/%m/%Y")
        if inv.get("issued_at")
        else inv["created_at"].strftime("%d/%m/%Y")
    )

    lines_html = ""
    for li in inv.get("lines", []):
        wk = li.get("week_start")
        wk_str = wk.strftime("%d/%m/%Y") if isinstance(wk, datetime) else ""
        lines_html += (
            f"<tr><td>{li.get('mission_title') or '-'}</td>"
            f"<td>Sem. {wk_str}</td>"
            f"<td>{li.get('total_hours', 0):.2f}</td>"
            f"<td>{li.get('hourly_rate_ht', 0):.2f} €</td>"
            f"<td>{li.get('line_total_ht', 0):.2f} €</td></tr>"
        )

    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<title>Facture {inv['number']}</title>
<style>
  body {{ font-family: Helvetica, Arial, sans-serif; color:#222; padding: 32px; }}
  .header {{ display:flex; justify-content:space-between; align-items:flex-start; border-bottom:4px solid #FFD500; padding-bottom:16px; margin-bottom:24px; }}
  .brand {{ font-size:28px; font-weight:800; color:#FFD500; -webkit-text-stroke:1px #222; }}
  .invoice-meta {{ text-align:right; }}
  .invoice-meta .num {{ font-size:24px; font-weight:800; }}
  h2 {{ font-size:14px; text-transform:uppercase; color:#999; margin:24px 0 6px; }}
  .blocks {{ display:flex; gap:24px; margin-bottom:24px; }}
  .block {{ flex:1; padding:12px; background:#fafafa; border-radius:8px; font-size:13px; }}
  table {{ width:100%; border-collapse:collapse; margin-top:8px; font-size:13px; }}
  th, td {{ padding:8px 6px; border-bottom:1px solid #eee; text-align:left; }}
  th {{ background:#FFD500; }}
  .totals {{ float:right; width:300px; margin-top:16px; }}
  .totals tr td {{ border:none; padding:4px 0; }}
  .totals tr.grand td {{ font-size:20px; font-weight:800; border-top:2px solid #222; padding-top:8px; }}
  .terms {{ clear:both; margin-top:48px; font-size:11px; color:#666; line-height:1.5; }}
  .gc-block {{ margin-top:24px; padding:12px; background:#FEF3C7; border-left:4px solid #FFD500; font-size:13px; }}
  .gc-block a {{ color:#0066cc; }}
</style></head>
<body>
<div class="header">
  <div>
    <div class="brand">SLASH INTÉRIM</div>
    <div style="font-size:12px; color:#666; margin-top:4px;">
      {bill.get('company_legal_name','Slash Intérim')}<br>
      {bill.get('address','')}<br>
      SIRET : {bill.get('siret','')} · TVA : {bill.get('vat_number','')}
    </div>
  </div>
  <div class="invoice-meta">
    <div class="num">Facture {inv['number']}</div>
    <div style="font-size:12px; color:#666;">Émise le {issued}</div>
    <div style="font-size:12px; color:#666;">Échéance : {due}</div>
  </div>
</div>

<div class="blocks">
  <div class="block">
    <h2 style="margin-top:0;">Émetteur</h2>
    <strong>{bill.get('company_legal_name','Slash Intérim')}</strong><br>
    {bill.get('address','-')}
  </div>
  <div class="block">
    <h2 style="margin-top:0;">Client</h2>
    <strong>{inv.get('company_name','-')}</strong><br>
    {company.get('email','-') if company else '-'}<br>
    {company.get('city','') if company else ''}
  </div>
</div>

<h2>Détail des prestations · Période {period}</h2>
<table>
<thead><tr><th>Mission</th><th>Semaine</th><th>Heures</th><th>Taux HT</th><th>Total HT</th></tr></thead>
<tbody>{lines_html}</tbody>
</table>

<table class="totals">
<tr><td>Sous-total HT</td><td style="text-align:right">{inv['subtotal_ht']:.2f} €</td></tr>
<tr><td>TVA ({int(inv['vat_rate']*100)} %)</td><td style="text-align:right">{inv['vat_amount']:.2f} €</td></tr>
<tr class="grand"><td>Total TTC</td><td style="text-align:right">{inv['total_ttc']:.2f} €</td></tr>
</table>

<div class="gc-block" style="clear:both;">
  <strong>💳 Paiement par prélèvement SEPA (GoCardless)</strong><br>
  Pour configurer un mandat SEPA et nous laisser prélever vos factures
  en toute sécurité à la date prévue, utilisez le lien ci-dessous :<br>
  <a href="{inv.get('gocardless_link') or GOCARDLESS_LINK}">{inv.get('gocardless_link') or GOCARDLESS_LINK}</a>
</div>

<div class="terms">
  <strong>Conditions de règlement :</strong> {bill.get('payment_terms_days', 30)} jours date de facture.
  RIB : IBAN {bill.get('iban','-')} · BIC {bill.get('bic','-')}<br>
  {bill.get('late_fee_clause','')}
</div>

<script>
  // Auto print on open if ?print=1
  if (new URLSearchParams(location.search).has('print')) {{
    window.addEventListener('load', () => setTimeout(() => window.print(), 400));
  }}
</script>
</body></html>"""
