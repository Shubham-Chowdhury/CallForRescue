"""Phase 01 ScenarioOrchestrationService with port injection and official approval state machine."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock
from uuid import uuid4

from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    ApprovalDecision,
    EvacuationPlanResponse,
    OfficialApprovalRecord,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    PlanLifecycleStatus,
    ProviderType,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)

from app.core import (
    InvalidPlanStateError,
    PlanAlreadyFinalizedError,
    PlanNotFoundError,
    SafetyGateBlockedError,
    ScenarioNotFoundError,
)
from app.services.fixture_catalog import FixtureCatalogRepository
from app.services.orchestration_port import ScenarioOrchestrationPort

_CRITICAL_BLOCK_TRIGGERS = frozenset({"SEG-NORTH-OVERPASS", "SEG-HIGHLAND-RISE"})


def _compute_plan_digest(plan: EvacuationPlanResponse) -> str:
    canonical = json.dumps(
        plan.model_dump(mode="json", exclude={"official_approval"}),
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()[:32]


class ScenarioOrchestrationService:
    """Product orchestration service implementing `ScenarioOrchestrationPort`.

    Delegates scenario execution to an injected `ScenarioOrchestrationPort` when
    provided (Phase 02+ CHIEF + SafetyVerifier integration), or uses canonical
    API fixtures in Phase 01 isolated mode while enforcing the non-overridable
    safety and human-approval state machine.
    """

    def __init__(
        self,
        *,
        fixtures_dir: Path,
        delegate: ScenarioOrchestrationPort | None = None,
        seed_sample_plans: bool = True,
    ) -> None:
        self._fixtures_dir = fixtures_dir
        self._catalog_repo = FixtureCatalogRepository(fixtures_dir)
        self._delegate = delegate
        self._plans: dict[str, EvacuationPlanResponse] = {}
        self._lock = Lock()

        if delegate is None and seed_sample_plans:
            self._seed_fixture_plans()

    def _load_fixture_plan(self, filename: str) -> EvacuationPlanResponse:
        path = self._fixtures_dir / filename
        return EvacuationPlanResponse.model_validate_json(
            path.read_text(encoding="utf-8")
        )

    def _seed_fixture_plans(self) -> None:
        for filename in (
            "evacuation_plan_response.sample.json",
            "safety_blocked_plan_response.sample.json",
        ):
            plan = self._load_fixture_plan(filename)
            self._plans[plan.plan_id] = plan

    def list_scenarios(
        self, provider_type: ProviderType | None = None
    ) -> ScenarioCatalogResponse:
        """Return available historical or simulated scenarios."""
        if self._delegate is not None:
            return self._delegate.list_scenarios(provider_type=provider_type)
        return self._catalog_repo.load_catalog(provider_type=provider_type)

    def run_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
        """Execute scenario via delegate or Phase 01 fixture backend and persist plan."""
        if self._delegate is not None:
            plan = self._delegate.run_scenario(request)
            with self._lock:
                self._plans[plan.plan_id] = plan
            return plan

        catalog = self._catalog_repo.load_catalog()
        matching = [
            item for item in catalog.scenarios if item.scenario_id == request.scenario_id
        ]
        if not matching:
            raise ScenarioNotFoundError(request.scenario_id)

        scenario_meta = matching[0]
        should_block = request.severity_multiplier >= 1.5 or any(
            seg in _CRITICAL_BLOCK_TRIGGERS
            for seg in request.blocked_road_segment_ids
        )
        template_name = (
            "safety_blocked_plan_response.sample.json"
            if should_block
            else "evacuation_plan_response.sample.json"
        )
        template = self._load_fixture_plan(template_name)
        new_plan_id = f"PLAN-SIM-{uuid4().hex[:8].upper()}"
        updated_safety = template.safety_verification.model_copy(
            update={"plan_id": new_plan_id}
        )
        plan = template.model_copy(
            update={
                "plan_id": new_plan_id,
                "scenario_id": scenario_meta.scenario_id,
                "data_provenance": scenario_meta.data_provenance,
                "is_simulated": True,
                "simulation_notice": CANONICAL_SIMULATION_NOTICE,
                "created_at": datetime.now(UTC),
                "safety_verification": updated_safety,
                "official_approval": None,
            }
        )
        with self._lock:
            self._plans[plan.plan_id] = plan
        return plan

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse:
        """Retrieve a generated evacuation plan by ID."""
        with self._lock:
            stored = self._plans.get(plan_id)
        if stored is not None:
            return stored

        if self._delegate is not None:
            try:
                plan = self._delegate.get_plan(plan_id)
            except KeyError as exc:
                raise PlanNotFoundError(plan_id) from exc
            with self._lock:
                self._plans[plan.plan_id] = plan
            return plan

        raise PlanNotFoundError(plan_id)

    def get_safety_report(self, plan_id: str) -> SafetyVerificationReport:
        """Retrieve standalone AGT-07 safety verification report."""
        plan = self.get_plan(plan_id)
        return plan.safety_verification

    def submit_official_approval(
        self,
        plan_id: str,
        approval: OfficialApprovalRequest,
    ) -> OfficialApprovalResponse:
        """Apply human official APPROVE/REJECT decision with strict state enforcement."""
        with self._lock:
            plan = self._plans.get(plan_id)

        if plan is None:
            if self._delegate is not None:
                plan = self.get_plan(plan_id)
            else:
                raise PlanNotFoundError(plan_id)

        if (
            plan.lifecycle_status == PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
            or not plan.safety_verification.passed
        ):
            failed_rules = [
                inv.rule_id
                for inv in plan.safety_verification.invariant_results
                if not inv.passed
            ]
            raise SafetyGateBlockedError(plan_id, failed_rules=failed_rules)

        if plan.lifecycle_status in {
            PlanLifecycleStatus.APPROVED_FOR_PUBLICATION,
            PlanLifecycleStatus.REJECTED_BY_OFFICIAL,
        }:
            raise PlanAlreadyFinalizedError(plan_id, plan.lifecycle_status.value)

        if plan.lifecycle_status != PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL:
            raise InvalidPlanStateError(plan_id, plan.lifecycle_status.value)

        if self._delegate is not None:
            response = self._delegate.submit_official_approval(plan_id, approval)
            updated_plan = plan.model_copy(
                update={
                    "lifecycle_status": response.lifecycle_status,
                    "official_approval": response.approval_record,
                }
            )
            with self._lock:
                self._plans[plan_id] = updated_plan
            return response

        target_status = (
            PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
            if approval.decision == ApprovalDecision.APPROVE
            else PlanLifecycleStatus.REJECTED_BY_OFFICIAL
        )
        record = OfficialApprovalRecord(
            approval_id=f"APR-{uuid4().hex[:8].upper()}",
            plan_id=plan_id,
            official_id=approval.official_id,
            official_name=approval.official_name,
            official_role=approval.official_role,
            decision=approval.decision,
            rationale=approval.rationale,
            acknowledges_simulation_prototype=approval.acknowledges_simulation_prototype,
            decided_at=datetime.now(UTC),
            plan_digest=_compute_plan_digest(plan),
        )
        updated_plan = plan.model_copy(
            update={
                "lifecycle_status": target_status,
                "official_approval": record,
            }
        )
        with self._lock:
            self._plans[plan_id] = updated_plan

        return OfficialApprovalResponse(
            plan_id=plan_id,
            lifecycle_status=target_status,
            is_simulated=updated_plan.is_simulated,
            simulation_notice=updated_plan.simulation_notice,
            approval_record=record,
        )
