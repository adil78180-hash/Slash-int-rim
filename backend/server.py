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
from fastapi.responses import FileResponse, HTMLResponse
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


# If the Expo web build was not shipped in this container, provide a small
# static landing page instead of a raw JSON 404. This makes the URL friendly
# for users who copy/paste it into a browser. The real API lives under /api/*.
#
# NOTE: this handler is defined at module scope but only registered when the
# frontend build is missing (see below, near the SPA fallback). This way the
# real Expo web app takes precedence when present.
_LANDING_HTML = """<!doctype html>
<html lang=\"fr\"><head><meta charset=\"utf-8\"/>
<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"/>
<title>Slash Intérim</title>
<style>
  :root{color-scheme:dark}
  html,body{margin:0;padding:0;background:#0b0b0b;color:#fff;
    font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
    min-height:100vh;display:flex;align-items:center;justify-content:center}
  .card{max-width:520px;padding:32px 28px;text-align:center}
  h1{font-size:26px;margin:0 0 8px;color:#F5C518;letter-spacing:.5px}
  h2{font-size:14px;margin:0 0 24px;color:#9aa;font-weight:500}
  p{font-size:14px;line-height:1.55;color:#c9c9c9;margin:0 0 16px}
  .badge{display:inline-block;padding:6px 12px;border-radius:999px;
    background:#1f2937;color:#F5C518;font-size:12px;font-weight:700;margin-top:8px}
  code{background:#1f2937;padding:2px 6px;border-radius:4px;font-size:12px}
</style></head><body><div class=\"card\">
  <h1>Slash Intérim</h1>
  <h2>Plateforme mobile d'agence d'intérim</h2>
  <p>Cette adresse héberge l'API de l'application Slash Intérim.</p>
  <p>Pour utiliser le service, téléchargez l'application mobile ou scannez le
     QR code Expo Go fourni par votre agence.</p>
  <div class=\"badge\">API opérationnelle · /api/health</div>
</div></body></html>"""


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
else:
    # No web build shipped. Serve a friendly landing page at the root so users
    # copy-pasting the deploy URL into a browser get something meaningful
    # instead of a raw {"detail":"Not Found"} 404.
    @app.get("/", include_in_schema=False)
    async def _root_landing():
        return HTMLResponse(_LANDING_HTML)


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
