"""Loopback-only operator pairing and explicit actions for the simulation demo."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from dataclasses import asdict, dataclass, replace
from datetime import UTC, datetime
from ipaddress import ip_address
from threading import Lock
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from tts_contracts import (
    ApprovalDecision,
    EvacuationPlanResponse,
    OfficialApprovalRequest,
)

from app.core import AppSettings
from app.persistence.repository import SqlAlchemyPersistenceStore
from app.services import ScenarioOrchestrationService, compute_plan_digest
from app.services.exotel_service import ExotelCommunicationsService, get_exotel_status

from .auth import OfficialPrincipal, require_authorized_official
from .dependencies import get_orchestration_service, get_settings
from .routes import FieldReportVerificationRequest, _require_persistence_store

router = APIRouter(prefix="/demo", tags=["simulation demo"])
SCENARIO = "coastal-cyclone-demo-v3"
RATIONALE = "Approved for simulation following independent safety verification and review of evacuation constraints."
OFFICIAL = ("OFF-IC-104", "Capt. R. Nair", "Incident Commander")
COOKIE = "cfr_demo_session"


@dataclass(frozen=True)
class Pairing:
    code: str
    expires_at: float
    csrf: str
    official: OfficialPrincipal | None = None


class DemoSessions:
    """Per-server opaque sessions with explicit, one-time operator enrollment."""

    def __init__(self) -> None:
        self._sessions: dict[str, Pairing] = {}
        self._lock = Lock()
        self._probe: tuple[float, bool] = (0, False)

    def get(self, token: str) -> Pairing | None:
        with self._lock:
            result = self._sessions.get(token)
            return result if result and result.expires_at > time.monotonic() else None

    def open(self) -> tuple[str, Pairing]:
        with self._lock:
            now = time.monotonic()
            self._sessions = {
                key: entry
                for key, entry in self._sessions.items()
                if entry.expires_at > now
            }
            if len(self._sessions) >= 12:
                raise HTTPException(
                    429, "Too many demo sessions. Wait for an unused pairing to expire."
                )
            token = secrets.token_urlsafe(32)
            entry = Pairing(secrets.token_hex(6), now + 300, secrets.token_urlsafe(32))
            self._sessions[token] = entry
            return token, entry

    def pair(self, code: str, official: OfficialPrincipal) -> None:
        with self._lock:
            now = time.monotonic()
            for token, entry in self._sessions.items():
                if entry.code == code and not entry.official and entry.expires_at > now:
                    self._sessions[token] = replace(
                        entry, official=official, expires_at=now + 7200
                    )
                    return
        raise HTTPException(404, "Demo pairing code expired or is already used.")

    def callback_ready(self, base: str) -> bool:
        with self._lock:
            expires, ready = self._probe
        if expires > time.monotonic():
            return ready
        ready = False
        try:
            if urlsplit(base).scheme == "https":
                url = base.rstrip("/") + "/api/v1/communications/exotel/gather"
                ready = httpx.get(url, timeout=3.0).status_code == 403
        except (httpx.RequestError, ValueError):
            pass
        with self._lock:
            self._probe = (time.monotonic() + 8, ready)
        return ready


Settings = Annotated[AppSettings, Depends(get_settings)]
Orchestration = Annotated[
    ScenarioOrchestrationService, Depends(get_orchestration_service)
]


def _loopback(value: str | None) -> bool:
    if value == "localhost":
        return True
    try:
        return value is not None and ip_address(value).is_loopback
    except ValueError:
        return False


def _enabled(request: Request, settings: AppSettings) -> bool:
    origin = urlsplit(settings.demo_origin)
    return bool(
        settings.demo_mode
        and settings.prototype_mode
        and settings.environment in {"development", "demo", "test"}
        and origin.scheme in {"http", "https"}
        and _loopback(origin.hostname)
        and request.client
        and _loopback(request.client.host)
        and _loopback(request.url.hostname)
    )


def _sessions(
    request: Request, settings: AppSettings, *, browser: bool = True
) -> DemoSessions:
    if not _enabled(request, settings):
        raise HTTPException(404, "Simulation demo mode is disabled.")
    if browser and request.headers.get("Origin") != settings.demo_origin:
        raise HTTPException(403, "Use the configured local demo browser.")
    return request.app.state.demo_sessions


def _matches(official: OfficialPrincipal) -> bool:
    return (
        official.official_id,
        official.official_name,
        official.official_role,
    ) == OFFICIAL and official.can_approve


def _registered(settings: AppSettings, official: OfficialPrincipal) -> bool:
    return _matches(official) and any(
        (
            record.get("official_id"),
            record.get("official_name"),
            record.get("official_role"),
        )
        == OFFICIAL
        and record.get("can_approve") is True
        for record in settings.get_official_token_registry().values()
    )


def _entry(request: Request, sessions: DemoSessions) -> Pairing | None:
    return sessions.get(request.cookies.get(COOKIE, ""))


def _principal(
    request: Request, settings: AppSettings, *, write: bool = False
) -> OfficialPrincipal:
    active = _entry(request, _sessions(request, settings))
    if not active or not active.official or not _registered(settings, active.official):
        raise HTTPException(401, "The demo official session needs operator pairing.")
    if write and not hmac.compare_digest(
        request.headers.get("X-Demo-CSRF", "").encode(), active.csrf.encode()
    ):
        raise HTTPException(403, "The demo action could not be validated.")
    return active.official


@router.get("/session")
def demo_session(
    request: Request, response: Response, settings: Settings
) -> dict[str, object]:
    response.headers["Cache-Control"] = "no-store"
    if not _enabled(request, settings):
        return {"enabled": False}
    active = _entry(request, _sessions(request, settings))
    if active and active.official and _registered(settings, active.official):
        return {
            "enabled": True,
            "official": asdict(active.official),
            "csrf": active.csrf,
            "rationale": RATIONALE,
        }
    return {
        "enabled": True,
        "pairing_code": active.code if active and not active.official else None,
    }


@router.post("/session")
def prepare_browser(
    request: Request, response: Response, settings: Settings
) -> dict[str, object]:
    sessions = _sessions(request, settings)
    response.headers["Cache-Control"] = "no-store"
    existing = _entry(request, sessions)
    if existing:
        if existing.official:
            raise HTTPException(409, "A demo session already exists in this browser.")
        return {"enabled": True, "pairing_code": existing.code}
    token, pairing = sessions.open()
    response.set_cookie(
        COOKIE,
        token,
        httponly=True,
        samesite="strict",
        secure=request.url.scheme == "https",
        path=f"{settings.api_prefix}/demo",
    )
    return {"enabled": True, "pairing_code": pairing.code}


@router.post("/pair/{code}", status_code=204)
def authorize_browser(
    code: str,
    request: Request,
    settings: Settings,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
) -> Response:
    if not _matches(principal):
        raise HTTPException(
            403, "This official is outside the configured demo identity."
        )
    _sessions(request, settings, browser=False).pair(code, principal)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


def _plan(
    plan_id: str, orchestration: ScenarioOrchestrationService
) -> EvacuationPlanResponse:
    plan = orchestration.get_plan(plan_id)
    if (
        not plan.is_simulated
        or not plan.execution_id
        or not plan.plan_id.startswith("PLAN-CHIEF-")
    ):
        raise HTTPException(
            409, "Demo actions require a live-engine simulation plan."
        )
    now = datetime.now(UTC)
    expiry = plan.expires_at
    if (
        expiry is None
        or (expiry if expiry.tzinfo else expiry.replace(tzinfo=UTC)) <= now
        or plan.invalidated_at
    ):
        raise HTTPException(
            409, "This plan has expired or been withdrawn. Recalculate it first."
        )
    return plan


class DemoReview(BaseModel):
    plan_revision: int = Field(ge=1)
    world_state_version: int = Field(ge=1)


class ApprovalReview(DemoReview):
    plan_digest: str = Field(min_length=32, max_length=64)
    unresolved_population: int = Field(ge=0)
    reviewed_simulation: Literal[True]


def _match_review(plan: EvacuationPlanResponse, review: DemoReview) -> None:
    if (plan.plan_revision, plan.world_state_version) != (
        review.plan_revision,
        review.world_state_version,
    ):
        raise HTTPException(409, "The reviewed revision or world state has changed.")


@router.post("/plans/{plan_id}/approval")
def approve_demo_plan(
    plan_id: str,
    review: ApprovalReview,
    request: Request,
    settings: Settings,
    orchestration: Orchestration,
) -> dict[str, object]:
    official = _principal(request, settings, write=True)
    plan = _plan(plan_id, orchestration)
    _match_review(plan, review)
    overflow_by_zone: dict[str, int] = {}
    for item in plan.shelter_allocations:
        overflow_by_zone[item.zone_id] = max(
            overflow_by_zone.get(item.zone_id, 0), item.unassigned_overflow
        )
    unresolved = sum(overflow_by_zone.values())
    if unresolved != review.unresolved_population or not hmac.compare_digest(
        compute_plan_digest(plan).encode(), review.plan_digest.encode()
    ):
        raise HTTPException(
            409,
            "The displayed plan or unresolved population has changed. Review the fresh plan.",
        )
    result = orchestration.submit_official_approval(
        plan_id,
        OfficialApprovalRequest(
            official_id=official.official_id,
            official_name=official.official_name,
            official_role=official.official_role,
            decision=ApprovalDecision.APPROVE,
            rationale=RATIONALE,
            acknowledges_simulation_prototype=True,
            expected_plan_revision=review.plan_revision,
            expected_world_state_version=review.world_state_version,
        ),
        verified_official_id=official.official_id,
        verified_official_name=official.official_name,
        verified_official_role=official.official_role,
        expected_plan_digest=review.plan_digest,
    )
    return result.model_dump(mode="json")


def _communications(request: Request) -> ExotelCommunicationsService:
    store = getattr(request.app.state.plan_repository, "store", None)
    if not isinstance(store, SqlAlchemyPersistenceStore):
        raise HTTPException(
            503, "The integrated communications database is unavailable."
        )
    return ExotelCommunicationsService(store)


def _voice(
    plan: EvacuationPlanResponse, request: Request, settings: AppSettings
) -> tuple[ExotelCommunicationsService, dict, dict]:
    from os import getenv

    service = _communications(request)
    recipient = next(
        (
            item
            for item in service.list_recipients(plan.scenario_id)
            if item["recipient_id"] == settings.demo_recipient_id
        ),
        None,
    )
    if not recipient:
        return (
            service,
            {},
            {
                "eligible": False,
                "reason": f"The configured demo recipient is missing in {plan.scenario_id}.",
            },
        )
    state: dict = {"recipient": recipient, "eligible": False}
    history = service.list_dispatches(plan.scenario_id)
    dispatch = next(
        (
            item
            for item in history
            if item["plan_id"] == plan.plan_id
            and item["plan_revision"] == plan.plan_revision
            and item["recipient_id"] == settings.demo_recipient_id
        ),
        None,
    )
    if dispatch:
        state["dispatch"] = dispatch
    try:
        message = service.approved_voice_message(plan, recipient["zone_id"])
    except ValueError as exc:
        return service, recipient, {**state, "reason": str(exc)}
    state.update(
        message=message, message_hash=hashlib.sha256(message.encode()).hexdigest()
    )
    if dispatch:
        return (
            service,
            recipient,
            {**state, "reason": "A voice dispatch already exists for this revision."},
        )
    if not all(
        recipient.get(field)
        for field in ("voice_enabled", "consent_confirmed", "is_active")
    ):
        return (
            service,
            recipient,
            {
                **state,
                "reason": "The demo recipient is not eligible for voice contact.",
            },
        )
    if recipient["preferred_language"] != "en":
        return (
            service,
            recipient,
            {**state, "reason": "The approved voice artifact is available in English."},
        )
    provider = get_exotel_status()
    if not provider["voice_configured"] or provider["app_id"] != "1405263":
        return (
            service,
            recipient,
            {**state, "reason": "Exotel CFR app 1405263 is not configured."},
        )
    if not _sessions(request, settings).callback_ready(
        getenv("EXOTEL_CALLBACK_BASE_URL", "")
    ):
        return (
            service,
            recipient,
            {**state, "reason": "The public Exotel callback tunnel is unreachable."},
        )
    return (
        service,
        recipient,
        {**state, "eligible": True, "reason": "Ready for one simulation call."},
    )


@router.get("/plans/{plan_id}/voice")
def read_voice(
    plan_id: str,
    request: Request,
    response: Response,
    settings: Settings,
    orchestration: Orchestration,
) -> dict:
    _principal(request, settings)
    response.headers["Cache-Control"] = "no-store"
    _, _, state = _voice(_plan(plan_id, orchestration), request, settings)
    return state


@router.post("/field-reports/{report_id}/verify")
def verify_demo_field_report(
    report_id: str,
    payload: FieldReportVerificationRequest,
    request: Request,
    settings: Settings,
    orchestration: Orchestration,
) -> dict[str, object]:
    """Manually verify or reject a field report using the paired demo official session."""
    official = _principal(request, settings, write=True)
    store = _require_persistence_store(orchestration)
    try:
        updated = store.verify_field_report(
            report_id=report_id,
            decision=payload.decision,
            official_id=official.official_id,
            notes=payload.notes,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {"report": updated, "is_simulated": True}


class DispatchReview(DemoReview):
    message_hash: str = Field(pattern=r"^[0-9a-f]{64}$")


@router.post("/plans/{plan_id}/voice")
def send_voice(
    plan_id: str,
    review: DispatchReview,
    request: Request,
    settings: Settings,
    orchestration: Orchestration,
) -> dict:
    official = _principal(request, settings, write=True)
    plan = _plan(plan_id, orchestration)
    _match_review(plan, review)
    service, target, state = _voice(plan, request, settings)
    if not state["eligible"] or not hmac.compare_digest(
        review.message_hash, state.get("message_hash", "")
    ):
        raise HTTPException(
            409,
            state["reason"]
            if not state["eligible"]
            else "Review the refreshed voice message.",
        )
    try:
        dispatches = service.dispatch_voice_for_plan(
            plan=plan,
            zone_id=target["zone_id"],
            official_id=official.official_id,
            recipient_id=settings.demo_recipient_id,
        )
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    if len(dispatches) != 1:
        raise HTTPException(
            409, "The configured recipient is no longer eligible for this revision."
        )
    return {"dispatch": dispatches[0]}
