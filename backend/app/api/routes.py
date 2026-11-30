"""FastAPI v1 endpoints owned by Product (`dev/product`)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response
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
    response: Response,
    payload: ScenarioRunRequest,
    orchestration: Annotated[
        ScenarioOrchestrationService, Depends(get_orchestration_service)
    ],
) -> EvacuationPlanResponse:
    """Execute CHIEF analysis, deterministic engines, and AGT-07 safety verification."""
    plan = orchestration.run_scenario(payload)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = orchestration.execution_mode
    request.state.plan_digest = compute_plan_digest(plan)
    if orchestration.last_execution_id:
        response.headers["X-TTS-Execution-Id"] = orchestration.last_execution_id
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
    """Return verified briefing artifact; publication flag is True only after human approval."""
    plan = orchestration.get_plan(plan_id)
    request.state.is_simulated = plan.is_simulated
    request.state.execution_mode = orchestration.execution_mode
    approved = plan.lifecycle_status.value == "APPROVED_FOR_PUBLICATION"
    return {
        "plan_id": plan.plan_id,
        "lifecycle_status": plan.lifecycle_status.value,
        "approved_for_publication": approved,
        "is_simulated": plan.is_simulated,
        "simulation_notice": plan.simulation_notice,
        "executive_briefing": plan.executive_briefing,
        "evacuation_waves": [w.model_dump(mode="json") for w in plan.evacuation_waves],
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
