"""FastAPI v1 endpoints owned by Product (`dev/product`)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse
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
