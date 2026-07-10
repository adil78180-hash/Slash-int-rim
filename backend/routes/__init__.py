"""Public route aggregator.

Exports `api_router` (unauth-prefixed with `/api`) and `admin_router`
(scoped to `/api/admin` with the require_admin dependency).
Each sub-file registers its routes on one of these two routers.
"""
from fastapi import APIRouter, Depends

from core import require_admin

api_router = APIRouter(prefix="/api")
admin_router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])

# Import sub-modules for their side-effects (each registers routes on the routers above).
from routes import (  # noqa: E402,F401
    auth,
    profile,
    missions,
    applications,
    timesheets,
    invoices,
    contracts,
    advances,
    availabilities,
    admin_dashboard,
    admin_users,
    admin_documents,
    admin_missions,
    admin_timesheets,
    admin_settings,
    admin_invoices,
    admin_contracts,
    admin_data,
    admin_export,
    payments,
)


@api_router.get("/")
async def root():
    return {"app": "Slash Intérim API", "status": "ok"}


@api_router.get("/health")
async def health():
    """Kubernetes / Emergent readiness & liveness probe endpoint."""
    return {"status": "ok"}
