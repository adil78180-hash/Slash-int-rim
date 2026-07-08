"""Slash Intérim API — slim FastAPI entry point.

This file only wires the app together:
- Registers routers (defined under ``routes/``)
- Configures CORS
- Optionally serves the Expo web build (single-service deploy)
- Sets up startup / shutdown handlers

All business logic lives in ``core.py``, ``models.py``, ``services/`` and
``routes/``. The previous monolith is preserved at ``server_monolith.py.bak``
for reference (safe to delete once we're confident everything works).
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.cors import CORSMiddleware

from core import client, db, logger
from routes import admin_router, api_router  # noqa: F401  (side-effects register routes)
from services import seed_demo_data

app = FastAPI(title="Slash Intérim API")


# Health probes at the root path (Kubernetes / Emergent may check without the
# /api prefix). Kept extremely lightweight — no DB call.
@app.get("/health", include_in_schema=False)
async def _root_health():
    return {"status": "ok"}


@app.get("/healthz", include_in_schema=False)
async def _root_healthz():
    return {"status": "ok"}


# Routers ----------------------------------------------------------------
app.include_router(api_router)
app.include_router(admin_router)

# CORS -------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static frontend (Expo web build) --------------------------------------
# When deployed in single-service mode, the Expo web export sits next to
# the backend. We serve it at root as a fallback so the deployed URL shows
# the app instead of a JSON 404. If the dist folder is not present (local
# dev), this whole block is a no-op.
_FRONTEND_DIST_CANDIDATES = [
    Path("/app/frontend/dist"),
    Path(__file__).parent.parent / "frontend" / "dist",
    Path(__file__).parent / "dist",
]
FRONTEND_DIST: Optional[Path] = next(
    (p for p in _FRONTEND_DIST_CANDIDATES if p.exists() and (p / "index.html").exists()),
    None,
)

if FRONTEND_DIST is not None:
    _INDEX_HTML = FRONTEND_DIST / "index.html"

    for sub in ("_expo", "assets"):
        sub_path = FRONTEND_DIST / sub
        if sub_path.exists():
            app.mount(f"/{sub}", StaticFiles(directory=str(sub_path)), name=f"static-{sub}")

    @app.get("/favicon.ico", include_in_schema=False)
    async def _favicon():
        ico = FRONTEND_DIST / "favicon.ico"
        if ico.exists():
            return FileResponse(str(ico))
        raise HTTPException(status_code=404)

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _spa_fallback(full_path: str):
        if full_path.startswith("api/") or full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = FRONTEND_DIST / full_path
        if candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_INDEX_HTML))


# Logging + lifecycle ----------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)


@app.on_event("startup")
async def on_startup():
    await db.missions.create_index("created_at")
    await db.applications.create_index([("mission_id", 1), ("candidate_id", 1)])
    await seed_demo_data()
    logger.info("Slash Intérim API started.")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
