"""Mission enrichers."""
from __future__ import annotations

from typing import List, Optional

from core import LEGAL_MOTIFS, db
from models import MissionOut


async def _enrich_mission(
    doc: dict, company_map: Optional[dict] = None
) -> MissionOut:
    if company_map is not None:
        company_name = company_map.get(doc["company_id"])
    else:
        company = await db.users.find_one(
            {"id": doc["company_id"]}, {"_id": 0, "company_name": 1}
        )
        company_name = (company or {}).get("company_name")
    motif = doc.get("motif")
    return MissionOut(
        id=doc["id"],
        company_id=doc["company_id"],
        company_name=company_name,
        title=doc["title"],
        sector=doc["sector"],
        description=doc["description"],
        location=doc["location"],
        start_date=doc["start_date"],
        end_date=doc["end_date"],
        hourly_rate=doc["hourly_rate"],
        required_count=doc.get("required_count", 1),
        requirements=doc.get("requirements", []) or [],
        reference_contact=doc.get("reference_contact"),
        motif=motif,
        motif_label=LEGAL_MOTIFS.get(motif) if motif else None,
        status=doc.get("status", "open"),
        created_at=doc["created_at"],
    )


async def _build_company_map(mission_docs: List[dict]) -> dict:
    """Batch-load company names for a list of mission docs (avoids N+1)."""
    ids = list({d["company_id"] for d in mission_docs if d.get("company_id")})
    if not ids:
        return {}
    cursor = db.users.find(
        {"id": {"$in": ids}},
        {"_id": 0, "id": 1, "company_name": 1},
    )
    return {u["id"]: u.get("company_name") async for u in cursor}
