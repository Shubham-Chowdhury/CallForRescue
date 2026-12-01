"""FastAPI v1 endpoints owned by Product (`dev/product`)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    EvacuationPlanResponse,
    HealthResponse,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    ProviderType,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)

from app.core import AppSettings
from app.services import ScenarioOrchestrationService, compute_plan_digest

from .auth import OfficialPrincipal, require_authorized_official
from .dependencies import (
    get_orchestration_service,
    get_settings,
    reject_prohibited_override_params,
)

router = APIRouter(dependencies=[Depends(reject_prohibited_override_params)])


@router.get("/health", response_model=HealthResponse, tags=["health"])
async def get_health(
    request: Request,
    settings: Annotated[AppSettings, Depends(get_settings)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> HealthResponse:
    """Return service readiness, contract version, and prototype mode declaration."""
    if settings.prototype_mode:
        request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.contract_version,
        contract_version=settings.contract_version,
        prototype_mode=settings.prototype_mode,
        simulation_notice=CANONICAL_SIMULATION_NOTICE,
        timestamp=datetime.now(UTC),
    )


@router.get("/scenarios", response_model=ScenarioCatalogResponse, tags=["scenarios"])
async def list_scenarios(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    provider_type: Annotated[ProviderType | None, Query()] = None,
) -> ScenarioCatalogResponse:
    """List available historical replay and synthetic simulation scenarios."""
    catalog = orchestration.list_scenarios(provider_type=provider_type)
    if any(item.is_simulated for item in catalog.scenarios) or catalog.total == 0:
        request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return catalog


@router.post("/scenarios/run", response_model=EvacuationPlanResponse, tags=["scenarios"])
async def run_scenario(
    request: Request,
    payload: ScenarioRunRequest,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> EvacuationPlanResponse:
    """Execute CHIEF analysis, deterministic engines, and AGT-07 safety verification."""
    plan = orchestration.run_scenario(payload)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = (
        plan.execution_mode if plan.execution_id is not None else orchestration.execution_mode
    )
    request.state.execution_id = plan.execution_id or orchestration.last_execution_id
    request.state.plan_digest = compute_plan_digest(plan)
    return plan


@router.get("/plans/{plan_id}", response_model=EvacuationPlanResponse, tags=["plans"])
async def get_plan(
    plan_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> EvacuationPlanResponse:
    """Retrieve a generated evacuation plan and its current lifecycle status."""
    plan = orchestration.get_plan(plan_id)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = orchestration.execution_mode
    request.state.plan_digest = compute_plan_digest(plan)
    return plan


@router.get(
    "/plans/{plan_id}/safety",
    response_model=SafetyVerificationReport,
    tags=["plans"],
)
async def get_safety_report(
    plan_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> SafetyVerificationReport:
    """Retrieve the standalone AGT-07 safety verification report for a plan."""
    plan = orchestration.get_plan(plan_id)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = orchestration.execution_mode
    return orchestration.get_safety_report(plan_id)


@router.post(
    "/plans/{plan_id}/approval",
    response_model=OfficialApprovalResponse,
    tags=["plans"],
)
async def submit_official_approval(
    plan_id: str,
    payload: OfficialApprovalRequest,
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    if_match: Annotated[str | None, Header(alias="If-Match")] = None,
) -> OfficialApprovalResponse:
    """Record mandatory authorized human official APPROVE/REJECT decision."""
    response = orchestration.submit_official_approval(
        plan_id,
        payload,
        verified_official_id=principal.official_id,
        verified_official_name=principal.official_name,
        verified_official_role=principal.official_role,
        expected_plan_digest=if_match,
    )
    request.state.is_simulated = response.is_simulated
    request.state.execution_mode = orchestration.execution_mode
    return response


@router.get("/auth/session", tags=["auth"])
async def get_auth_session(
    request: Request,
    settings: Annotated[AppSettings, Depends(get_settings)],
) -> dict[str, object]:
    """Introspect current official authentication session without leaking secrets."""
    from .auth import _extract_token

    token = _extract_token(request)
    if not token:
        return {"authenticated": False, "official_id": None, "official_role": None}
    try:
        principal = require_authorized_official(request, settings)
        return {
            "authenticated": True,
            "official_id": principal.official_id,
            "official_name": principal.official_name,
            "official_role": principal.official_role,
            "can_approve": principal.can_approve,
        }
    except Exception:  # noqa: BLE001
        return {"authenticated": False, "official_id": None, "official_role": None}


@router.get("/plans/{plan_id}/briefing", tags=["plans"])
async def get_approved_briefing(
    plan_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Return verified briefing artifact; publication requires safety, freshness,
    non-invalidation, matching world-state, and authenticated human approval.
    """
    plan = orchestration.get_plan(plan_id)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = plan.execution_mode or orchestration.execution_mode
    now = datetime.now(UTC)
    has_expiry = plan.expires_at is not None
    not_expired = has_expiry and (
        (
            plan.expires_at
            if plan.expires_at is not None and plan.expires_at.tzinfo is not None
            else plan.expires_at.replace(tzinfo=UTC)  # type: ignore[union-attr]
        )
        > now
    )
    store = getattr(getattr(orchestration, "_repository", None), "store", None)
    active_ws = store.get_active_world_state_version(plan.scenario_id) if store else None
    ws_fresh = (active_ws is not None) and (active_ws == plan.world_state_version)
    approval_bound = plan.official_approval is not None and bool(
        plan.official_approval.plan_digest
    )

    approved = (
        plan.lifecycle_status.value == "APPROVED_FOR_PUBLICATION"
        and approval_bound
        and plan.safety_verification.passed is True
        and plan.invalidated_at is None
        and not_expired
        and ws_fresh
    )
    briefing_text = plan.executive_briefing
    if not approved and not briefing_text.startswith("[DRAFT - UNAPPROVED]"):
        briefing_text = f"[DRAFT - UNAPPROVED] {briefing_text}"

    return {
        "plan_id": plan.plan_id,
        "plan_revision": plan.plan_revision,
        "world_state_version": plan.world_state_version,
        "lifecycle_status": plan.lifecycle_status.value,
        "approved_for_publication": approved,
        "briefing_label": (
            "APPROVED_FOR_PUBLICATION" if approved else "DRAFT_UNAPPROVED_DO_NOT_PUBLISH"
        ),
        "is_simulated": plan.is_simulated,
        "simulation_notice": plan.simulation_notice,
        "executive_briefing": briefing_text,
        "evacuation_waves": [w.model_dump(mode="json") for w in plan.evacuation_waves],
    }


@router.post("/scenarios/{scenario_id}/world-state", tags=["scenarios"])
async def advance_scenario_world_state(
    scenario_id: str,
    payload: dict[str, object],
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Advance world-state version on material condition changes and invalidate prior plans."""
    new_version = orchestration.advance_world_state(
        scenario_id,
        {**payload, "updated_by": principal.official_id},
    )
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {
        "scenario_id": scenario_id,
        "world_state_version": new_version,
        "prior_plans_invalidated": True,
    }


@router.get("/executions/{execution_id}", tags=["executions"])
async def get_execution_status(
    execution_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Retrieve deterministic Coordinator execution status."""
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return orchestration.get_execution_status(execution_id)


@router.get("/executions/{execution_id}/events", tags=["executions"])
async def stream_execution_events(
    execution_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
    after_sequence: Annotated[int, Query(ge=0)] = 0,
) -> StreamingResponse:
    """Stream monotonic SSE telemetry events with replay & reconnection support."""
    cursor = after_sequence
    if last_event_id and last_event_id.isdigit():
        cursor = max(cursor, int(last_event_id))

    # Validate execution exists
    orchestration.get_execution_status(execution_id)
    events = orchestration.get_execution_events(execution_id, after_sequence=cursor)

    def _event_generator():
        for seq, evt in events:
            payload = json.dumps(
                {"sequence": seq, **evt.model_dump(mode="json")},
                sort_keys=True,
            )
            yield f"id: {seq}\nevent: {evt.event_type}\ndata: {payload}\n\n"

    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-TTS-Execution-Mode": orchestration.execution_mode,
        },
    )


class FieldReportSubmissionRequest(BaseModel):
    """Idempotent field report submission (road closure, assistance request, shelter check-in)."""

    client_submission_id: str = Field(..., min_length=4, max_length=128)
    scenario_id: str = Field(..., min_length=2, max_length=128)
    report_type: Literal["ROAD_CLOSURE", "ASSISTANCE_REQUEST", "SHELTER_CHECKIN"]
    target_id: str = Field(..., min_length=2, max_length=128)
    summary: str = Field(..., min_length=4, max_length=1000)
    submitted_by: str = Field(..., min_length=2, max_length=128)


class FieldReportVerificationRequest(BaseModel):
    """Authorized official verification/rejection of a field report."""

    decision: Literal["VERIFIED", "REJECTED"]
    notes: str = Field(default="", max_length=1000)


def _require_persistence_store(orchestration: ScenarioOrchestrationService):
    store = getattr(getattr(orchestration, "_repository", None), "store", None)
    if store is None:
        raise HTTPException(
            status_code=503,
            detail="Persistence store is unavailable in the current runtime.",
        )
    return store


@router.post("/field-reports", tags=["field-operations"])
async def submit_field_report(
    payload: FieldReportSubmissionRequest,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Submit a field report idempotently; unverified reports never alter operational state."""
    store = _require_persistence_store(orchestration)
    report, created = store.submit_field_report(
        client_submission_id=payload.client_submission_id,
        scenario_id=payload.scenario_id,
        report_type=payload.report_type,
        target_id=payload.target_id,
        summary=payload.summary,
        submitted_by=payload.submitted_by,
    )
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {"report": report, "created": created, "is_simulated": True}


@router.get("/field-reports", tags=["field-operations"])
async def list_field_reports(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    scenario_id: Annotated[str | None, Query()] = None,
    report_type: Annotated[str | None, Query()] = None,
) -> dict[str, object]:
    """List persisted field operations reports."""
    store = _require_persistence_store(orchestration)
    reports = store.list_field_reports(scenario_id=scenario_id, report_type=report_type)
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {"reports": reports, "total": len(reports), "is_simulated": True}


@router.post("/field-reports/{report_id}/verify", tags=["field-operations"])
async def verify_field_report(
    report_id: str,
    payload: FieldReportVerificationRequest,
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Verify or reject a field report; verified ROAD_CLOSURE advances world state."""
    store = _require_persistence_store(orchestration)
    try:
        updated = store.verify_field_report(
            report_id=report_id,
            decision=payload.decision,
            official_id=principal.official_id,
            notes=payload.notes,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {"report": updated, "is_simulated": True}


@router.get("/events", tags=["events"])
async def list_operational_events(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    scenario_id: Annotated[str | None, Query()] = None,
    after_seq: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
) -> dict[str, object]:
    """Return persisted operational events in monotonic sequence order (completed replay)."""
    store = _require_persistence_store(orchestration)
    events = store.list_operational_events(
        scenario_id=scenario_id, after_seq=after_seq, limit=limit
    )
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {
        "events": events,
        "total": len(events),
        "stream_mode": "persisted_replay",
        "is_simulated": True,
    }


@router.get("/events/stream", tags=["events"])
async def stream_operational_events(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    scenario_id: Annotated[str | None, Query()] = None,
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
    after_seq: Annotated[int, Query(ge=0)] = 0,
) -> StreamingResponse:
    """Stream persisted operational events via SSE with monotonic id replay."""
    store = _require_persistence_store(orchestration)
    cursor = after_seq
    if last_event_id and last_event_id.isdigit():
        cursor = max(cursor, int(last_event_id))
    events = store.list_operational_events(scenario_id=scenario_id, after_seq=cursor)

    def _event_generator():
        for evt in events:
            payload = json.dumps(evt, sort_keys=True)
            yield f"id: {evt['seq']}\nevent: {evt['event_type']}\ndata: {payload}\n\n"

    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-TTS-Execution-Mode": orchestration.execution_mode,
            "X-TTS-Stream-Kind": "persisted_replay",
        },
    )


class CustomScenarioIngestRequest(BaseModel):
    """Canonical structured custom synthetic scenario ingestion payload."""

    dataset: object
    hazard_snapshot: object


@router.post("/scenarios/ingest", tags=["scenarios"])
async def ingest_custom_scenario(
    payload: dict[str, object],
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Validate, persist, and dynamically register an unseen synthetic scenario."""
    from pydantic import ValidationError
    from tts_contracts import HazardFeedSnapshot, ScenarioDataset

    from app.providers import get_default_provider_registry

    try:
        dataset = ScenarioDataset.model_validate(payload.get("dataset"))
        snapshot = HazardFeedSnapshot.model_validate(payload.get("hazard_snapshot"))
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    registry = get_default_provider_registry()
    provider = registry.get_by_type(ProviderType.SYNTHETIC_SIMULATION)
    register_fn = getattr(provider, "register_custom_scenario", None)
    if register_fn is None:
        raise HTTPException(status_code=503, detail="SyntheticScenarioProvider unavailable.")
    try:
        meta = register_fn(dataset, snapshot)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    store = getattr(getattr(orchestration, "_repository", None), "store", None)
    if store is not None and hasattr(store, "save_custom_scenario"):
        store.save_custom_scenario(dataset, snapshot)

    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {
        "scenario": meta.model_dump(mode="json"),
        "registered": True,
        "is_simulated": True,
    }


@router.get("/scenarios/{scenario_id}/geospatial", tags=["scenarios"])
async def get_scenario_geospatial(
    scenario_id: str,
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Return scenario-specific GeoJSON overlay from data/geospatial or synthesized from dataset."""
    from pathlib import Path

    from app.providers import get_default_provider_registry

    geo_dir = Path(__file__).resolve().parents[3] / "data" / "geospatial"
    for candidate in (geo_dir / f"{scenario_id}.geojson", geo_dir / f"{scenario_id}-geo.json"):
        if candidate.exists():
            request.state.is_simulated = True
            request.state.execution_mode = orchestration.execution_mode
            return dict(json.loads(candidate.read_text(encoding="utf-8")))

    try:
        dataset = get_default_provider_registry().resolve_dataset(scenario_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=f"Scenario '{scenario_id}' not found.") from exc

    features = [
        {
            "type": "Feature",
            "properties": {"id": z.zone_id, "name": z.name, "kind": "zone"},
            "geometry": {"type": "Point", "coordinates": [z.centroid.lon, z.centroid.lat]},
        }
        for z in dataset.zones
    ] + [
        {
            "type": "Feature",
            "properties": {"id": s.shelter_id, "name": s.name, "kind": "shelter"},
            "geometry": {"type": "Point", "coordinates": [s.location.lon, s.location.lat]},
        }
        for s in dataset.shelters
    ]
    request.state.is_simulated = True
    request.state.execution_mode = orchestration.execution_mode
    return {
        "type": "FeatureCollection",
        "scenario_id": scenario_id,
        "is_simulated": True,
        "features": features,
    }


class RecipientUpsertRequest(BaseModel):
    """Registered, explicitly opted-in recipient payload."""

    recipient_id: str = Field(..., min_length=2, max_length=128)
    phone_number: str = Field(..., min_length=8, max_length=20)
    scenario_id: str = Field(..., min_length=2, max_length=128)
    zone_id: str = Field(..., min_length=2, max_length=128)
    preferred_language: Literal["en", "hi", "bn", "as"] = "en"
    voice_enabled: bool = True
    sms_enabled: bool = False
    consent_confirmed: bool = True
    is_active: bool = True


class VoiceDispatchRequest(BaseModel):
    """Authorized voice dispatch request bound to an approved plan and target zone."""

    plan_id: str = Field(..., min_length=4, max_length=128)
    zone_id: str = Field(..., min_length=2, max_length=128)


@router.get("/communications/status", tags=["communications"])
async def communications_provider_status(request: Request) -> dict[str, object]:
    """Return Exotel Voice & SMS configuration status without exposing secrets."""
    from app.services.exotel_service import get_exotel_status

    request.state.is_simulated = True
    return get_exotel_status()


@router.post("/communications/recipients", tags=["communications"])
async def upsert_communication_recipient(
    payload: RecipientUpsertRequest,
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Register or update an explicitly opted-in test recipient."""
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    svc = ExotelCommunicationsService(store)
    rec = svc.upsert_recipient(
        recipient_id=payload.recipient_id,
        phone_number=payload.phone_number,
        scenario_id=payload.scenario_id,
        zone_id=payload.zone_id,
        preferred_language=payload.preferred_language,
        voice_enabled=payload.voice_enabled,
        sms_enabled=payload.sms_enabled,
        consent_confirmed=payload.consent_confirmed,
        is_active=payload.is_active,
    )
    request.state.is_simulated = True
    return {"recipient": rec, "updated_by": principal.official_id}


@router.get("/communications/recipients", tags=["communications"])
async def list_communication_recipients(
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    scenario_id: Annotated[str | None, Query()] = None,
) -> dict[str, object]:
    """List registered recipients with masked phone numbers."""
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    svc = ExotelCommunicationsService(store)
    recipients = svc.list_recipients(scenario_id=scenario_id)
    request.state.is_simulated = True
    return {"recipients": recipients, "total": len(recipients)}


@router.delete("/communications/recipients/{recipient_id}", tags=["communications"])
async def delete_communication_recipient(
    recipient_id: str,
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Remove a registered recipient."""
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    svc = ExotelCommunicationsService(store)
    deleted = svc.delete_recipient(recipient_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Recipient '{recipient_id}' not found.")
    request.state.is_simulated = True
    return {"deleted": True, "recipient_id": recipient_id}


@router.post("/communications/dispatch", tags=["communications"])
async def dispatch_voice_notifications(
    payload: VoiceDispatchRequest,
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> dict[str, object]:
    """Dispatch safety-verified, officially approved voice notifications to opted-in zone recipients."""
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    plan = orchestration.get_plan(payload.plan_id)
    svc = ExotelCommunicationsService(store)
    try:
        dispatches = svc.dispatch_voice_for_plan(
            plan=plan,
            zone_id=payload.zone_id,
            official_id=principal.official_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    request.state.is_simulated = True
    return {"dispatches": dispatches, "total": len(dispatches), "is_simulated": True}


@router.get("/communications/dispatches", tags=["communications"])
async def list_communication_dispatches(
    request: Request,
    principal: Annotated[OfficialPrincipal, Depends(require_authorized_official)],
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    scenario_id: Annotated[str | None, Query()] = None,
) -> dict[str, object]:
    """List persisted voice/SMS communication dispatches (phone numbers never exposed)."""
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    svc = ExotelCommunicationsService(store)
    dispatches = svc.list_dispatches(scenario_id=scenario_id)
    request.state.is_simulated = True
    return {"dispatches": dispatches, "total": len(dispatches), "is_simulated": True}


@router.post("/communications/exotel/callback", tags=["communications"])
async def exotel_status_and_dtmf_callback(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    AccountSid: Annotated[str, Query()] = "",
    CallSid: Annotated[str, Query()] = "",
    Status: Annotated[str | None, Query()] = None,
    Digits: Annotated[str | None, Query()] = None,
    token: Annotated[str | None, Query()] = None,
    x_exotel_webhook_token: Annotated[str | None, Header(alias="X-Exotel-Webhook-Token")] = None,
) -> dict[str, object]:
    """Receive Exotel status & keypad DTMF callbacks (idempotent, token-authenticated)."""
    from app.services.exotel_service import ExotelCommunicationsService

    form_data: dict[str, str] = {}
    if "application/x-www-form-urlencoded" in (request.headers.get("content-type") or "").lower():
        raw_form = await request.form()
        form_data = {k: str(v) for k, v in raw_form.items()}

    acct_sid = AccountSid or form_data.get("AccountSid", "")
    call_sid = CallSid or form_data.get("CallSid", "")
    call_status = Status or form_data.get("Status")
    digits = Digits or form_data.get("Digits")

    store = _require_persistence_store(orchestration)
    svc = ExotelCommunicationsService(store)
    try:
        updated = svc.process_exotel_callback(
            account_sid=acct_sid,
            call_sid=call_sid,
            webhook_token=x_exotel_webhook_token or token,
            status=call_status,
            digits=digits,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    request.state.is_simulated = True
    return {"dispatch": updated}


@router.get("/communications/exotel/exoml/{dispatch_id}", tags=["communications"])
async def exotel_dynamic_exoml(
    dispatch_id: str,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> object:
    """Serve dynamic ExoML playing the exact approved, revision-bound message (or withdrawal)."""
    import html
    import os

    from fastapi.responses import Response
    from sqlalchemy import select

    from app.persistence.database import transactional_session
    from app.persistence.models import CommunicationDispatchRecord

    store = _require_persistence_store(orchestration)
    with transactional_session(store._factory) as session:
        row = session.execute(
            select(CommunicationDispatchRecord).where(
                CommunicationDispatchRecord.dispatch_id == dispatch_id
            )
        ).scalar_one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail=f"Dispatch '{dispatch_id}' not found.")
        plan_id = row.plan_id
        msg_text = row.message_text

    plan = orchestration.get_plan(plan_id)
    if plan.invalidated_at is not None:
        spoken = (
            "This is a CallForRescue simulation notice. The previously approved evacuation plan "
            "has been invalidated due to updated conditions. Please await updated official guidance."
        )
    else:
        spoken = msg_text

    base_url = os.getenv("EXOTEL_CALLBACK_BASE_URL", "")
    token = os.getenv("EXOTEL_WEBHOOK_TOKEN", "")
    action_url = f"{base_url}/api/v1/communications/exotel/callback?token={token}" if base_url else ""
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        f'<Gather action="{html.escape(action_url)}" method="POST" numDigits="1" timeout="10">'
        f"<Say>{html.escape(spoken)}</Say>"
        "</Gather>"
        "</Response>"
    )
    return Response(content=xml, media_type="application/xml")


@router.get("/communications/exotel/gather", tags=["communications"])
async def exotel_dynamic_gather(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    CallSid: Annotated[str, Query()] = "",
    CustomField: Annotated[str, Query()] = "",
    token: Annotated[str | None, Query()] = None,
    x_exotel_webhook_token: Annotated[str | None, Header(alias="X-Exotel-Webhook-Token")] = None,
) -> dict[str, object]:
    """Return dynamic App Bazaar Gather JSON after revalidating plan & world-state freshness."""
    import hmac
    import os
    from datetime import UTC, datetime

    from sqlalchemy import select

    from app.persistence.database import transactional_session
    from app.persistence.models import CommunicationDispatchRecord

    expected_token = os.getenv("EXOTEL_WEBHOOK_TOKEN")
    supplied = x_exotel_webhook_token or token or ""
    if expected_token and not hmac.compare_digest(supplied, expected_token):
        raise HTTPException(status_code=403, detail="Invalid or missing Exotel webhook token.")

    store = _require_persistence_store(orchestration)
    with transactional_session(store._factory) as session:
        row = None
        if CustomField:
            row = session.execute(
                select(CommunicationDispatchRecord).where(
                    CommunicationDispatchRecord.dispatch_id == CustomField
                )
            ).scalar_one_or_none()
        if row is None and CallSid:
            row = session.execute(
                select(CommunicationDispatchRecord).where(
                    CommunicationDispatchRecord.provider_sid == CallSid
                )
            ).scalar_one_or_none()
        if row is None:
            raise HTTPException(status_code=404, detail="Dispatch not found.")
        plan_id = row.plan_id
        zone_id = row.zone_id
        ws_ver = row.world_state_version

    plan = orchestration.get_plan(plan_id)
    now = datetime.now(UTC)
    active_ws = store.get_active_world_state_version(plan.scenario_id)
    expired = plan.expires_at is None or (
        (plan.expires_at if plan.expires_at.tzinfo else plan.expires_at.replace(tzinfo=UTC)) <= now
    )
    if (
        not plan.safety_verification.passed
        or plan.invalidated_at is not None
        or expired
        or active_ws != ws_ver
    ):
        prompt_text = (
            "This is a CallForRescue simulation notice. The previously approved evacuation plan "
            "has been invalidated or expired. Please await updated official guidance."
        )
    else:
        prompt_text = (
            f"This is a CallForRescue simulation exercise, not a real emergency. "
            f"An approved evacuation plan is available for zone {zone_id}. "
            f"Press 1 to acknowledge this message. Press 2 if you require evacuation assistance."
        )

    return {
        "gather_prompt": {"text": prompt_text},
        "max_input_digits": 1,
        "input_timeout": 15,
        "repeat_menu": 1,
    }


@router.get("/communications/exotel/passthru", tags=["communications"])
async def exotel_dynamic_passthru(
    request: Request,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
    CallSid: Annotated[str, Query()] = "",
    CustomField: Annotated[str, Query()] = "",
    digits: Annotated[str | None, Query()] = None,
    Digits: Annotated[str | None, Query()] = None,
    token: Annotated[str | None, Query()] = None,
    x_exotel_webhook_token: Annotated[str | None, Header(alias="X-Exotel-Webhook-Token")] = None,
) -> dict[str, object]:
    """Handle Exotel App Bazaar Passthru keypad input (lowercase digits parameter)."""
    import os

    from sqlalchemy import select

    from app.persistence.database import transactional_session
    from app.persistence.models import CommunicationDispatchRecord
    from app.services.exotel_service import ExotelCommunicationsService

    store = _require_persistence_store(orchestration)
    call_sid = CallSid
    if not call_sid and CustomField:
        with transactional_session(store._factory) as session:
            row = session.execute(
                select(CommunicationDispatchRecord).where(
                    CommunicationDispatchRecord.dispatch_id == CustomField
                )
            ).scalar_one_or_none()
            if row and row.provider_sid:
                call_sid = row.provider_sid

    svc = ExotelCommunicationsService(store)
    try:
        updated = svc.process_exotel_callback(
            account_sid=os.getenv("EXOTEL_SID", ""),
            call_sid=call_sid,
            webhook_token=x_exotel_webhook_token or token,
            digits=digits or Digits,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"status": "ok", "dispatch": updated}
