"""Contract generation, enrichment and legal HTML template.

Slash Intérim produces two contracts per booking (Code du travail L1251) :
- ``mission``: signé Agence <-> Intérimaire
- ``mise_a_disposition``: signé Agence <-> Entreprise cliente

Contracts are auto-generated when a booking is created (application accept flow).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from core import LEGAL_MOTIFS, db
from models import ContractOut
from services.settings import get_billing_settings, get_commission


async def _next_contract_number(kind: str) -> str:
    year = datetime.now(timezone.utc).year
    prefix = "CM" if kind == "mission" else "MAD"
    count = await db.contracts.count_documents(
        {"number": {"$regex": f"^{prefix}-{year}-"}}
    )
    return f"{prefix}-{year}-{count + 1:05d}"


async def generate_contracts_for_booking(booking: dict) -> list[str]:
    """Idempotent generation of the two contracts for a booking.

    Returns the list of newly created contract IDs (skips ones already present).
    """
    existing_ids = [
        c["id"] async for c in db.contracts.find(
            {"booking_id": booking["id"]}, {"_id": 0, "id": 1}
        )
    ]
    if len(existing_ids) >= 2:
        return []

    mission = await db.missions.find_one({"id": booking["mission_id"]}, {"_id": 0}) or {}
    candidate = await db.users.find_one({"id": booking["candidate_id"]}, {"_id": 0}) or {}
    company = await db.users.find_one({"id": booking["company_id"]}, {"_id": 0}) or {}

    now = datetime.now(timezone.utc)
    created: list[str] = []

    for kind in ("mission", "mise_a_disposition"):
        already = await db.contracts.find_one(
            {"booking_id": booking["id"], "type": kind}, {"_id": 0, "id": 1}
        )
        if already:
            continue
        cid = str(uuid.uuid4())
        number = await _next_contract_number(kind)
        doc = {
            "id": cid,
            "_id": cid,
            "number": number,
            "type": kind,
            "status": "pending_candidate" if kind == "mission" else "pending_company",
            "booking_id": booking["id"],
            "mission_id": booking["mission_id"],
            "mission_title": mission.get("title", booking.get("mission_title")),
            "candidate_id": booking["candidate_id"],
            "candidate_name": candidate.get("full_name") or candidate.get("email"),
            "company_id": booking["company_id"],
            "company_name": company.get("company_name") or company.get("email"),
            "start_date": mission.get("start_date") or booking["start_date"],
            "end_date": mission.get("end_date") or booking["end_date"],
            "hourly_rate": mission.get("hourly_rate", booking["hourly_rate"]),
            "motif": mission.get("motif"),
            "location": mission.get("location") or booking.get("location"),
            "generated_at": now,
            "candidate_signed_at": None,
            "candidate_signer_id": None,
            "candidate_signature_meta": None,
            "company_signed_at": None,
            "company_signer_id": None,
            "company_signature_meta": None,
            "updated_at": now,
        }
        await db.contracts.insert_one(doc)
        created.append(cid)
    return created


def _contract_to_out(doc: dict) -> ContractOut:
    motif = doc.get("motif")
    return ContractOut(
        id=doc["id"],
        number=doc["number"],
        type=doc["type"],
        status=doc["status"],
        booking_id=doc.get("booking_id") or "",
        mission_id=doc.get("mission_id") or "",
        mission_title=doc.get("mission_title", ""),
        candidate_id=doc.get("candidate_id") or "",
        candidate_name=doc.get("candidate_name"),
        company_id=doc.get("company_id") or "",
        company_name=doc.get("company_name"),
        start_date=doc["start_date"],
        end_date=doc["end_date"],
        hourly_rate=float(doc.get("hourly_rate", 0)),
        motif=motif,
        motif_label=LEGAL_MOTIFS.get(motif) if motif else None,
        location=doc.get("location", ""),
        generated_at=doc["generated_at"],
        candidate_signed_at=doc.get("candidate_signed_at"),
        candidate_signer_id=doc.get("candidate_signer_id"),
        company_signed_at=doc.get("company_signed_at"),
        company_signer_id=doc.get("company_signer_id"),
        updated_at=doc["updated_at"],
        is_external=bool(doc.get("is_external", False)),
        external_filename=doc.get("external_filename"),
        has_external_pdf=bool(doc.get("external_pdf_base64")),
        notes=doc.get("notes"),
    )


async def build_contract_html(contract: dict) -> str:
    """Generates a printable HTML contract with legal L1251 mentions."""
    bill = await get_billing_settings()
    coef = await get_commission()
    candidate = await db.users.find_one({"id": contract["candidate_id"]}, {"_id": 0}) or {}
    company = await db.users.find_one({"id": contract["company_id"]}, {"_id": 0}) or {}
    mission = await db.missions.find_one({"id": contract["mission_id"]}, {"_id": 0}) or {}

    kind = contract["type"]
    number = contract["number"]
    entreprise_rate = float(contract.get("hourly_rate") or 0)
    brut_candidate = entreprise_rate / coef if coef else entreprise_rate

    start = contract["start_date"]
    end = contract["end_date"]
    start_str = start.strftime("%d/%m/%Y") if isinstance(start, datetime) else str(start)
    end_str = end.strftime("%d/%m/%Y") if isinstance(end, datetime) else str(end)
    hours_dur = 0
    if isinstance(start, datetime) and isinstance(end, datetime):
        hours_dur = max(0.0, (end - start).total_seconds() / 3600.0)

    motif_label = (
        LEGAL_MOTIFS.get(contract.get("motif") or "")
        or "à préciser par l'entreprise cliente"
    )
    generated = (
        contract["generated_at"].strftime("%d/%m/%Y")
        if isinstance(contract.get("generated_at"), datetime)
        else ""
    )

    sig_cand = _sig_block(
        "Signature de l'intérimaire",
        contract.get("candidate_signed_at"),
        contract.get("candidate_name") or candidate.get("email", ""),
    )
    sig_ent = _sig_block(
        "Signature de l'entreprise utilisatrice",
        contract.get("company_signed_at"),
        contract.get("company_name") or company.get("email", ""),
    )
    sig_agency = _sig_block(
        "Signature de l'agence",
        contract.get("generated_at"),
        bill.get("company_legal_name", "Slash Intérim"),
    )

    title = (
        "CONTRAT DE MISSION"
        if kind == "mission"
        else "CONTRAT DE MISE À DISPOSITION"
    )
    subtitle = (
        "Agence de travail temporaire ↔ Intérimaire (Art. L1251-16 du Code du travail)"
        if kind == "mission"
        else "Agence de travail temporaire ↔ Entreprise utilisatrice (Art. L1251-42)"
    )

    intro_html = (
        _mission_intro(bill, candidate, mission, contract)
        if kind == "mission"
        else _mad_intro(bill, company, mission, contract)
    )

    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<title>{title} {number}</title>
<style>
  body {{ font-family: Helvetica, Arial, sans-serif; color:#222; padding:32px; line-height:1.5; font-size:13px; max-width:820px; margin:0 auto; }}
  h1 {{ font-size:20px; text-align:center; letter-spacing:0.02em; margin-bottom:4px; }}
  h2 {{ font-size:12px; text-transform:uppercase; color:#666; margin:24px 0 8px; letter-spacing:0.05em; border-bottom:1px solid #eee; padding-bottom:4px; }}
  .brand {{ text-align:center; margin-bottom:20px; }}
  .brand-name {{ font-size:22px; font-weight:900; color:#FFD500; -webkit-text-stroke:1px #222; }}
  .subtitle {{ text-align:center; color:#666; font-size:11px; margin-bottom:24px; font-style:italic; }}
  .num-row {{ display:flex; justify-content:space-between; font-size:12px; color:#666; margin-bottom:16px; }}
  table.info {{ width:100%; border-collapse:collapse; margin:8px 0; }}
  table.info td {{ padding:6px 8px; border-bottom:1px solid #f0f0f0; vertical-align:top; }}
  table.info td.label {{ font-weight:600; color:#666; width:38%; }}
  .clause {{ margin-bottom:12px; text-align:justify; }}
  .clause strong {{ color:#111; }}
  .warning {{ background:#FFF8DC; border-left:4px solid #FFD500; padding:12px; margin:16px 0; font-size:12px; }}
  .signatures {{ display:flex; gap:16px; margin-top:32px; page-break-inside:avoid; }}
  .sig-box {{ flex:1; border:1px solid #ddd; border-radius:8px; padding:12px; min-height:120px; text-align:center; font-size:11px; }}
  .sig-box .role {{ font-weight:700; color:#666; margin-bottom:8px; }}
  .sig-box .name {{ font-weight:800; }}
  .sig-box.signed {{ background:#F0FDF4; border-color:#16A34A; }}
  .sig-box.unsigned {{ background:#FEF9E7; }}
  .sig-check {{ color:#16A34A; font-size:24px; margin-bottom:4px; }}
  .footer {{ margin-top:32px; padding-top:12px; border-top:1px solid #eee; font-size:10px; color:#999; text-align:center; }}
</style></head>
<body>
<div class="brand">
  <div class="brand-name">SLASH INTÉRIM</div>
</div>
<div class="num-row">
  <span><strong>{number}</strong></span>
  <span>Émis le {generated}</span>
</div>
<h1>{title}</h1>
<p class="subtitle">{subtitle}</p>

{intro_html}

<h2>Objet et motif de recours</h2>
<p class="clause">
  <strong>Motif légal :</strong> {motif_label}<br>
  <strong>Poste occupé :</strong> {mission.get("title", "")} · secteur {mission.get("sector", "")}
</p>

<h2>Durée et lieu de la mission</h2>
<table class="info">
<tr><td class="label">Date de début</td><td>{start_str}</td></tr>
<tr><td class="label">Date de fin</td><td>{end_str}</td></tr>
<tr><td class="label">Durée théorique</td><td>{hours_dur:.1f} heures</td></tr>
<tr><td class="label">Lieu d'exécution</td><td>{contract.get("location", "")}</td></tr>
</table>

<h2>Rémunération</h2>
<table class="info">
{_rate_rows(kind, entreprise_rate, brut_candidate)}
</table>

<h2>Clauses légales</h2>
{_legal_clauses(kind)}

<div class="warning">
  <strong>⚠️ Information importante</strong><br>
  {_warning_text(kind)}
</div>

<div class="signatures">
  {sig_agency}
  {sig_cand if kind == "mission" else sig_ent}
</div>

<div class="footer">
  {bill.get("company_legal_name", "Slash Intérim")} · SIRET {bill.get("siret", "")} · {bill.get("address", "")}<br>
  Document généré par l'application Slash Intérim · {generated}
</div>

<script>
  if (new URLSearchParams(location.search).has('print')) {{
    window.addEventListener('load', () => setTimeout(() => window.print(), 400));
  }}
</script>
</body></html>"""


def _sig_block(role: str, signed_at, name: str) -> str:
    if isinstance(signed_at, datetime):
        return (
            f'<div class="sig-box signed"><div class="role">{role}</div>'
            f'<div class="sig-check">✓</div><div class="name">{name}</div>'
            f'<div style="color:#16A34A; margin-top:4px;">Signé le {signed_at.strftime("%d/%m/%Y à %H:%M")} UTC</div></div>'
        )
    return (
        f'<div class="sig-box unsigned"><div class="role">{role}</div>'
        f'<div class="name" style="margin-top:24px;">{name}</div>'
        f'<div style="color:#B45309; margin-top:12px; font-style:italic;">Signature en attente</div></div>'
    )


def _mission_intro(bill: dict, candidate: dict, mission: dict, contract: dict) -> str:
    return f"""
<h2>Entre les soussignés</h2>
<p class="clause"><strong>L'agence :</strong> {bill.get("company_legal_name", "Slash Intérim")}, agence de travail temporaire,
SIRET {bill.get("siret", "")}, dont le siège social est situé {bill.get("address", "")}, agissant en qualité d'employeur.
</p>
<p class="clause"><strong>Et l'intérimaire :</strong> {contract.get("candidate_name", "")}
({candidate.get("email", "")}) demeurant à {candidate.get("city", "")}.
</p>
<p class="clause">Il a été convenu ce qui suit, en application de l'article L1251-16 du Code du travail.</p>
"""


def _mad_intro(bill: dict, company: dict, mission: dict, contract: dict) -> str:
    return f"""
<h2>Entre les soussignés</h2>
<p class="clause"><strong>L'agence :</strong> {bill.get("company_legal_name", "Slash Intérim")}, agence de travail temporaire,
SIRET {bill.get("siret", "")}, dont le siège social est situé {bill.get("address", "")}.
</p>
<p class="clause"><strong>Et l'entreprise utilisatrice :</strong> {contract.get("company_name", "")}
({company.get("email", "")}), sise à {company.get("city", "")}.
</p>
<p class="clause">Il a été convenu ce qui suit, en application de l'article L1251-42 et suivants du Code du travail.</p>
"""


def _rate_rows(kind: str, entreprise_rate: float, brut_candidate: float) -> str:
    if kind == "mission":
        return (
            f'<tr><td class="label">Taux horaire brut intérimaire</td>'
            f'<td>{brut_candidate:.2f} € / heure</td></tr>'
            f'<tr><td class="label">Indemnité de fin de mission (IFM)</td>'
            f'<td>10 % du salaire brut total (Art. L1251-32)</td></tr>'
            f'<tr><td class="label">Indemnité compensatrice de congés payés (ICCP)</td>'
            f'<td>10 % du salaire brut total incluant IFM</td></tr>'
        )
    return (
        f'<tr><td class="label">Taux horaire facturé HT</td>'
        f'<td>{entreprise_rate:.2f} € / heure</td></tr>'
        f'<tr><td class="label">TVA</td><td>20 % (sauf exonération légale)</td></tr>'
        f'<tr><td class="label">Facturation</td><td>Mensuelle sur relevés d\'heures validés</td></tr>'
    )


def _legal_clauses(kind: str) -> str:
    if kind == "mission":
        return """
<p class="clause"><strong>Période d'essai :</strong> Conformément à l'article L1251-14, la période d'essai est fixée à :
2 jours pour un contrat ≤ 1 mois, 3 jours pour un contrat de 1 à 2 mois, 5 jours au-delà.</p>
<p class="clause"><strong>Convention collective applicable :</strong> celle de l'entreprise utilisatrice, ainsi que ses accords d'entreprise pour les dispositions non contraires à la loi.</p>
<p class="clause"><strong>Médecine du travail :</strong> visite obligatoire auprès du service de santé au travail de l'agence, avant ou dès le démarrage de la mission (Art. R4624-10).</p>
<p class="clause"><strong>Rupture anticipée :</strong> tout manquement grave de l'une des parties peut entraîner rupture anticipée du contrat dans les conditions prévues aux articles L1251-26 et suivants.</p>
<p class="clause"><strong>Signature électronique :</strong> la signature via l'application Slash Intérim vaut consentement libre et éclairé au sens de l'article 1367 du Code civil.</p>
"""
    return """
<p class="clause"><strong>Obligations de l'entreprise utilisatrice :</strong> respect des règles d'hygiène et sécurité, formation renforcée à la sécurité au poste, mise à disposition des équipements de protection individuelle (Art. L4154-2).</p>
<p class="clause"><strong>Temps de travail :</strong> horaires de l'entreprise utilisatrice, durées maximales de travail conformes au Code du travail.</p>
<p class="clause"><strong>Congés payés :</strong> l'intérimaire bénéficie d'une indemnité compensatrice de congés payés versée par l'agence.</p>
<p class="clause"><strong>Facturation :</strong> mensuelle sur la base des heures effectivement travaillées et validées par le contact référent de l'entreprise (relevé d'heures).</p>
<p class="clause"><strong>Pénalités de retard :</strong> tout paiement tardif entraîne de plein droit intérêts au taux légal + indemnité forfaitaire de 40 € (Art. L441-10 du Code de commerce).</p>
"""


def _warning_text(kind: str) -> str:
    if kind == "mission":
        return (
            "Ce contrat vous engage légalement dès signature. Veuillez le lire attentivement."
            " En cas de doute, contactez l'agence avant signature. La signature électronique"
            " via l'application est archivée avec horodatage et adresse IP comme preuve."
        )
    return (
        "En signant, l'entreprise utilisatrice confirme le motif légal du recours à l'intérim"
        " et s'engage sur les conditions financières. Toute utilisation abusive expose"
        " l'entreprise à la requalification du contrat en CDI (Art. L1251-40)."
    )
