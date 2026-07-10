"""All Pydantic models used across the API.

Grouped by concern and re-exported from this single module so that route
files only need `from models import RegisterIn, MissionOut, ...`.
"""
from __future__ import annotations

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, EmailStr, Field

from core import Role


# ---- Auth / profile ----
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Literal["candidate", "company"]  # admin not self-registrable
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserPublic(BaseModel):
    id: str
    email: EmailStr
    role: Role
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: List[str] = []
    sectors: List[str] = []
    scope_sectors: List[str] = []
    scope_cities: List[str] = []
    active: bool = True
    documents_summary: dict = Field(default_factory=dict)
    created_at: datetime


class AuthOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic


class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: Optional[List[str]] = None
    sectors: Optional[List[str]] = None


# ---- Documents / KYC ----
class DocumentUploadIn(BaseModel):
    data: str = Field(..., min_length=20)
    mime_type: str = Field(..., min_length=3, max_length=64)
    filename: Optional[str] = None


class DocumentDecisionIn(BaseModel):
    status: str  # "verified" | "rejected" | "pending"
    notes: Optional[str] = None


# ---- Missions ----
class MissionIn(BaseModel):
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float = Field(
        ..., ge=20.0, description="Taux horaire brut, minimum 20 €/h"
    )
    required_count: int = 1
    requirements: List[str] = []
    reference_contact: Optional[str] = None
    motif: Optional[str] = Field(default=None, description="Motif légal de recours à l'intérim (clé L1251-6)")


class MissionOut(BaseModel):
    id: str
    company_id: str
    company_name: Optional[str] = None
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    required_count: int
    requirements: List[str] = []
    reference_contact: Optional[str] = None
    motif: Optional[str] = None
    motif_label: Optional[str] = None
    status: str
    created_at: datetime


class AdminMissionIn(BaseModel):
    company_id: str
    title: str
    sector: str
    description: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float = Field(
        ..., ge=20.0, description="Taux horaire brut, minimum 20 €/h"
    )
    required_count: int = 1
    requirements: List[str] = []
    reference_contact: Optional[str] = None
    motif: Optional[str] = None


class StatusUpdate(BaseModel):
    status: str


class RateUpdate(BaseModel):
    hourly_rate: float = Field(
        ..., ge=20.0, description="Taux horaire entreprise, minimum 20 €/h"
    )


class CountUpdate(BaseModel):
    required_count: int = Field(..., ge=1, le=100, description="Nombre de postes à pourvoir")


class DatesUpdate(BaseModel):
    start_date: datetime
    end_date: datetime


class ActiveUpdate(BaseModel):
    active: bool


class SectorIn(BaseModel):
    name: str


# ---- Applications / bookings ----
class ApplicationIn(BaseModel):
    message: Optional[str] = None


class ApplicationOut(BaseModel):
    id: str
    mission_id: str
    candidate_id: str
    candidate_name: Optional[str] = None
    candidate_email: Optional[str] = None
    candidate_city: Optional[str] = None
    candidate_skills: List[str] = []
    mission_title: Optional[str] = None
    mission_sector: Optional[str] = None
    mission_location: Optional[str] = None
    mission_start: Optional[datetime] = None
    mission_end: Optional[datetime] = None
    status: str
    message: Optional[str] = None
    created_at: datetime


class BookingOut(BaseModel):
    id: str
    mission_id: str
    mission_title: str
    candidate_id: str
    candidate_name: Optional[str] = None
    company_id: str
    company_name: Optional[str] = None
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    status: str
    created_at: datetime
    cancelled_at: Optional[datetime] = None
    cancelled_by: Optional[str] = None  # user id (admin, company, candidate)
    cancelled_by_role: Optional[str] = None  # "admin" | "company" | "candidate"
    cancel_reason: Optional[str] = None


class BookingCancelIn(BaseModel):
    reason: Optional[str] = None


# ---- Timesheets ----
class TimesheetIn(BaseModel):
    mission_id: str
    week_start: datetime  # Lundi 00:00 UTC de la semaine concernée
    hours_by_day: List[float] = Field(
        ..., description="Tableau de 7 valeurs [Lun..Dim], heures travaillées"
    )
    notes: Optional[str] = None


class TimesheetValidateIn(BaseModel):
    status: str  # "validated" | "contested"
    notes: Optional[str] = None


class AdminTimesheetUpdateIn(BaseModel):
    hours_by_day: Optional[List[float]] = None
    notes: Optional[str] = None
    status: Optional[str] = None  # any of draft|submitted|validated|contested
    week_start: Optional[datetime] = None


class TimesheetOut(BaseModel):
    id: str
    mission_id: str
    mission_title: Optional[str] = None
    company_id: str
    company_name: Optional[str] = None
    candidate_id: str
    candidate_name: Optional[str] = None
    week_start: datetime
    hours_by_day: List[float]
    total_hours: float
    hourly_rate: float
    estimated_gross: float
    estimated_net: float
    status: str
    submitted_at: Optional[datetime] = None
    validated_at: Optional[datetime] = None
    validated_by: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ---- Invoices ----
class InvoiceLineOut(BaseModel):
    mission_id: str
    mission_title: Optional[str] = None
    week_start: Optional[datetime] = None
    total_hours: float
    hourly_rate_ht: float
    line_total_ht: float


class InvoiceOut(BaseModel):
    id: str
    number: str
    company_id: str
    company_name: Optional[str] = None
    period_start: datetime
    period_end: datetime
    lines: List[InvoiceLineOut] = []
    subtotal_ht: float
    vat_rate: float
    vat_amount: float
    total_ttc: float
    status: str
    issued_at: Optional[datetime] = None
    due_date: Optional[datetime] = None
    paid_at: Optional[datetime] = None
    notes: Optional[str] = None
    gocardless_link: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    is_external: Optional[bool] = False
    external_filename: Optional[str] = None
    has_external_pdf: Optional[bool] = False


class ExternalInvoiceIn(BaseModel):
    number: Optional[str] = None
    company_id: Optional[str] = None
    company_name: Optional[str] = None
    period_start: datetime
    period_end: datetime
    subtotal_ht: float = Field(..., ge=0)
    vat_rate: float = Field(0.20, ge=0, le=1)
    total_ttc: float = Field(..., ge=0)
    notes: Optional[str] = None
    external_pdf_base64: str
    external_filename: Optional[str] = None
    status: Optional[str] = None  # default "issued"


class GenerateInvoicesIn(BaseModel):
    month: str = Field(..., description="YYYY-MM, mois facturé")
    company_id: Optional[str] = None


class InvoiceStatusIn(BaseModel):
    status: str  # paid | cancelled | issued
    notes: Optional[str] = None


class BillingSettingsIn(BaseModel):
    company_legal_name: Optional[str] = None
    siret: Optional[str] = None
    vat_number: Optional[str] = None
    address: Optional[str] = None
    iban: Optional[str] = None
    bic: Optional[str] = None
    vat_rate: Optional[float] = None  # e.g. 0.20
    payment_terms_days: Optional[int] = None
    late_fee_clause: Optional[str] = None
    gocardless_share_link: Optional[str] = None


class AdminInvoiceUpdateIn(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None
    due_date: Optional[datetime] = None
    vat_rate: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    lines: Optional[List[dict]] = None  # each: {mission_title, week_start, total_hours, hourly_rate_ht, line_total_ht}


# ---- Admin user management ----
class AdminCreateUserIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Role  # candidate, company, or admin
    full_name: Optional[str] = None
    company_name: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    bio: Optional[str] = None
    skills: List[str] = []
    scope_sectors: List[str] = []
    scope_cities: List[str] = []


class ScopeUpdate(BaseModel):
    scope_sectors: List[str] = []
    scope_cities: List[str] = []


# ---- Global settings ----
class SettingsUpdate(BaseModel):
    commission_coefficient: Optional[float] = Field(default=None, ge=1.0, le=5.0)
    daily_hours: Optional[float] = Field(default=None, ge=1.0, le=12.0)
    weekly_hours: Optional[float] = Field(default=None, ge=1.0, le=60.0)


# ---- Contracts ----
class ContractOut(BaseModel):
    id: str
    number: str
    type: str  # "mission" | "mise_a_disposition"
    status: str
    booking_id: str
    mission_id: str
    mission_title: str
    candidate_id: str
    candidate_name: Optional[str] = None
    company_id: str
    company_name: Optional[str] = None
    start_date: datetime
    end_date: datetime
    hourly_rate: float
    motif: Optional[str] = None
    motif_label: Optional[str] = None
    location: str
    generated_at: datetime
    candidate_signed_at: Optional[datetime] = None
    candidate_signer_id: Optional[str] = None
    company_signed_at: Optional[datetime] = None
    company_signer_id: Optional[str] = None
    updated_at: datetime
    is_external: Optional[bool] = False
    external_filename: Optional[str] = None
    has_external_pdf: Optional[bool] = False
    notes: Optional[str] = None


class ContractSignIn(BaseModel):
    accept: bool = Field(..., description="L'utilisateur confirme avoir lu et accepté")


class ContractUpdateIn(BaseModel):
    motif: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None


class ExternalContractIn(BaseModel):
    type: str = Field(..., description="mission | mise_a_disposition")
    mission_title: str
    location: str
    start_date: datetime
    end_date: datetime
    hourly_rate: float = Field(..., ge=0)
    motif: Optional[str] = None
    notes: Optional[str] = None
    # Party references — either an existing user id, or free-text name.
    candidate_id: Optional[str] = None
    candidate_name: Optional[str] = None
    company_id: Optional[str] = None
    company_name: Optional[str] = None
    # Optional attached PDF (base64-encoded, without the data URL prefix).
    external_pdf_base64: Optional[str] = None
    external_filename: Optional[str] = None
    status: Optional[str] = None  # default = "pending_candidate" or "pending_company"


# ---- Advance requests (demandes d'acompte) ----
class AdvanceRequestIn(BaseModel):
    amount: float = Field(..., gt=0, le=10000, description="Montant en euros")
    reason: Optional[str] = None
    mission_id: Optional[str] = None


class AdvanceDecisionIn(BaseModel):
    status: str  # "approved" | "refused" | "paid"
    notes: Optional[str] = None


class AdvanceOut(BaseModel):
    id: str
    candidate_id: str
    candidate_name: Optional[str] = None
    amount: float
    reason: Optional[str] = None
    mission_id: Optional[str] = None
    mission_title: Optional[str] = None
    status: str  # "pending" | "approved" | "refused" | "paid"
    notes: Optional[str] = None
    created_at: datetime
    decided_at: Optional[datetime] = None
    decided_by: Optional[str] = None


# ---- Availabilities (dispos) ----
class AvailabilityIn(BaseModel):
    start_date: datetime
    end_date: datetime
    kind: str = Field(default="available")  # "available" | "unavailable"
    note: Optional[str] = None


class AvailabilityOut(BaseModel):
    id: str
    candidate_id: str
    candidate_name: Optional[str] = None
    start_date: datetime
    end_date: datetime
    kind: str
    note: Optional[str] = None
    created_at: datetime
