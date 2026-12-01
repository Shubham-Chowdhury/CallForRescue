"""Top-level REST API request and response contracts."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field, model_validator

from .agents import AgentExecutionTraceEntry, DivisionAssessment, EvacuationWave
from .common import (
    CONTRACT_VERSION,
    DataProvenance,
    EngineCalculationReceipt,
    PlanLifecycleStatus,
    ProviderType,
    StrictContractModel,
)
from .engines import (
    HazardImpactResult,
    RouteAssessment,
    ShelterAllocation,
    ZoneTimeToSafetyResult,
)
from .livestock import LivestockPlan
from .safety import OfficialApprovalRecord, SafetyVerificationReport
from .scenarios import ScenarioMetadata


class HealthResponse(StrictContractModel):
    """GET /api/v1/health response payload."""

    status: str = Field(..., pattern=r"^(ok|degraded)$")
    service: str = "time-to-safety-api"
    version: str = CONTRACT_VERSION
    contract_version: str = CONTRACT_VERSION
    prototype_mode: bool = True
    simulation_notice: str = Field(..., min_length=20)
    timestamp: datetime


class ScenarioCatalogResponse(StrictContractModel):
    """GET /api/v1/scenarios response payload."""

    scenarios: list[ScenarioMetadata]
    total: int = Field(..., ge=0)
    simulation_notice: str = Field(..., min_length=20)


class ScenarioRunRequest(StrictContractModel):
    """POST /api/v1/scenarios/run request payload."""

    scenario_id: str = Field(..., min_length=3)
    provider_type: ProviderType
    requested_by: str = Field(..., min_length=2)
    severity_multiplier: float = Field(default=1.0, ge=0.5, le=2.5)
    blocked_road_segment_ids: list[str] = Field(default_factory=list)
    segment_closure_times: dict[str, float] = Field(default_factory=dict)
    safety_buffer_minutes: float = Field(default=10.0, ge=0.0, le=60.0)

    @model_validator(mode="after")
    def _validate_closure_times(self) -> ScenarioRunRequest:
        import math

        for seg_id, t_val in self.segment_closure_times.items():
            if not seg_id.strip():
                raise ValueError("segment_closure_times keys must be non-empty segment IDs.")
            if not math.isfinite(t_val) or t_val < 0.0:
                raise ValueError(
                    f"segment_closure_times['{seg_id}'] must be a finite non-negative number."
                )
        return self


class EvacuationPlanResponse(StrictContractModel):
    """Canonical decision-support evacuation plan response."""

    plan_id: str = Field(..., min_length=4)
    scenario_id: str = Field(..., min_length=3)
    execution_id: str | None = None
    contract_version: str = CONTRACT_VERSION
    lifecycle_status: PlanLifecycleStatus
    plan_revision: int = Field(default=1, ge=1)
    world_state_version: int = Field(default=1, ge=1)
    execution_mode: str = "chief_deterministic_fallback"
    data_provenance: DataProvenance
    is_simulated: bool
    simulation_notice: str = Field(..., min_length=20)
    created_at: datetime
    expires_at: datetime | None = None
    invalidated_at: datetime | None = None
    engine_receipts: list[EngineCalculationReceipt] = Field(..., min_length=1)
    hazard_impacts: list[HazardImpactResult] = Field(..., min_length=1)
    route_assessments: list[RouteAssessment] = Field(..., min_length=1)
    zone_tts_results: list[ZoneTimeToSafetyResult] = Field(..., min_length=1)
    shelter_allocations: list[ShelterAllocation] = Field(..., min_length=1)
    livestock_plan: LivestockPlan | None = None
    evacuation_waves: list[EvacuationWave] = Field(..., min_length=1)
    division_assessments: list[DivisionAssessment] = Field(..., min_length=5, max_length=5)
    agent_trace: list[AgentExecutionTraceEntry] = Field(..., min_length=1)
    executive_briefing: str = Field(..., min_length=20)
    safety_verification: SafetyVerificationReport
    official_approval: OfficialApprovalRecord | None = None


class OfficialApprovalResponse(StrictContractModel):
    """POST /api/v1/plans/{plan_id}/approval response payload."""

    plan_id: str = Field(..., min_length=4)
    lifecycle_status: PlanLifecycleStatus
    is_simulated: bool
    simulation_notice: str = Field(..., min_length=20)
    approval_record: OfficialApprovalRecord


class ErrorDetail(StrictContractModel):
    """Structured error information inside ErrorResponse."""

    code: str = Field(..., min_length=3)
    message: str = Field(..., min_length=5)
    details: dict[str, str] = Field(default_factory=dict)


class ErrorResponse(StrictContractModel):
    """Standard error envelope returned on all 4xx/5xx responses."""

    error: ErrorDetail
    request_id: str = Field(..., min_length=4)
    contract_version: str = CONTRACT_VERSION
    timestamp: datetime
