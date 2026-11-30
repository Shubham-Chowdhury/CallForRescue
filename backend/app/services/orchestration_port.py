"""Application orchestration port between Product API and Intelligence/Safety."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import (
    EvacuationPlanResponse,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    ProviderType,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)


@runtime_checkable
class ScenarioOrchestrationPort(Protocol):
    """Stable interface consumed by FastAPI routes (`dev/product`)."""

    def list_scenarios(
        self, provider_type: ProviderType | None = None
    ) -> ScenarioCatalogResponse:
        """Return available historical or simulated scenarios."""

    def run_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
        """Execute CHIEF + Deterministic Engines + Safety Gate."""

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse:
        """Retrieve a generated evacuation plan by ID."""

    def get_safety_report(self, plan_id: str) -> SafetyVerificationReport:
        """Retrieve standalone AGT-07 safety verification report."""

    def submit_official_approval(
        self,
        plan_id: str,
        approval: OfficialApprovalRequest,
    ) -> OfficialApprovalResponse:
        """Apply human official APPROVE/REJECT decision (never bypasses safety)."""
