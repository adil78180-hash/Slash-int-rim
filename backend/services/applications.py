"""Application enrichers."""
from __future__ import annotations

from typing import List, Optional, Tuple

from core import db
from models import ApplicationOut


async def _enrich_application(
    doc: dict,
    mission_map: Optional[dict] = None,
    candidate_map: Optional[dict] = None,
) -> ApplicationOut:
    if mission_map is not None:
        mission = mission_map.get(doc["mission_id"]) or {}
    else:
        mission = await db.missions.find_one({"id": doc["mission_id"]}, {"_id": 0}) or {}
    if candidate_map is not None:
        candidate = candidate_map.get(doc["candidate_id"]) or {}
    else:
        candidate = await db.users.find_one({"id": doc["candidate_id"]}, {"_id": 0}) or {}
    return ApplicationOut(
        id=doc["id"],
        mission_id=doc["mission_id"],
        candidate_id=doc["candidate_id"],
        candidate_name=candidate.get("full_name"),
        candidate_email=candidate.get("email"),
        candidate_city=candidate.get("city"),
        candidate_skills=candidate.get("skills", []) or [],
        mission_title=mission.get("title"),
        mission_sector=mission.get("sector"),
        mission_location=mission.get("location"),
        mission_start=mission.get("start_date"),
        mission_end=mission.get("end_date"),
        status=doc.get("status", "pending"),
        message=doc.get("message"),
        created_at=doc["created_at"],
    )


async def _build_app_context(app_docs: List[dict]) -> Tuple[dict, dict]:
    """Batch-load missions and candidates referenced by the given application docs."""
    mids = list({a["mission_id"] for a in app_docs if a.get("mission_id")})
    cids = list({a["candidate_id"] for a in app_docs if a.get("candidate_id")})
    mission_map: dict = {}
    candidate_map: dict = {}
    if mids:
        async for m in db.missions.find({"id": {"$in": mids}}, {"_id": 0}):
            mission_map[m["id"]] = m
    if cids:
        async for u in db.users.find({"id": {"$in": cids}}, {"_id": 0}):
            candidate_map[u["id"]] = u
    return mission_map, candidate_map
