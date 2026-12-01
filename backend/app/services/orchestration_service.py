"""ScenarioOrchestrationService with atomic approvals, freshness checks, and port injection."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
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
    OfficialIdentityMismatchError,
    PlanAlreadyFinalizedError,
    PlanNotFoundError,
    SafetyGateBlockedError,
    ScenarioNotFoundError,
    StaleOrExpiredPlanError,
)
from app.services.fixture_catalog import FixtureCatalogRepository
from app.services.orchestration_port import ScenarioOrchestrationPort
from app.services.plan_repository import InMemoryPlanRepository, PlanRepositoryPort

_CRITICAL_BLOCK_TRIGGERS = frozenset({"SEG-NORTH-OVERPASS", "SEG-HIGHLAND-RISE"})


def compute_plan_digest(plan: EvacuationPlanResponse) -> str:
    """Compute canonical SHA-256 hex prefix digest over plan content excluding approval."""
    exclude = {"official_approval"}
    if plan.livestock_plan is None:
        exclude.add("livestock_plan")
    canonical = json.dumps(
        plan.model_dump(mode="json", exclude=exclude),
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()[:32]


class ScenarioOrchestrationService:
    """Product orchestration service implementing `ScenarioOrchestrationPort`.

    Delegates scenario execution to an injected `ScenarioOrchestrationPort` when
    provided (Phase 02+ CHIEF + SafetyVerifier integration), or uses canonical
    API fixtures in Phase 01 isolated mode while enforcing atomic approvals,
    authenticated official identity matching, freshness bounds, and safety gates.
    """

    def __init__(
        self,
        *,
        fixtures_dir: Path,
        delegate: ScenarioOrchestrationPort | None = None,
        repository: PlanRepositoryPort | None = None,
        plan_max_age_minutes: float = 30.0,
        seed_sample_plans: bool = True,
    ) -> None:
        self._fixtures_dir = fixtures_dir
        self._catalog_repo = FixtureCatalogRepository(fixtures_dir)
        self._delegate = delegate
        self._repository: PlanRepositoryPort = repository or InMemoryPlanRepository()
        self._plan_max_age = timedelta(minutes=plan_max_age_minutes)

        if delegate is None and seed_sample_plans:
            self._seed_fixture_plans()

    @property
    def execution_mode(self) -> str:
        """Identify whether orchestration runs via fixtures, deterministic CHIEF, or Gemini CHIEF."""
        if self._delegate is None:
            return "fixture_backed"
        mode = getattr(self._delegate, "last_execution_mode", None)
        return str(mode) if mode else "chief_orchestrated"

    @property
    def last_execution_id(self) -> str | None:
        """Return latest Coordinator execution_id when backed by CHIEFCoordinator."""
        return getattr(self._delegate, "last_execution_id", None)

    def get_execution_status(self, execution_id: str) -> dict[str, object]:
        """Retrieve execution status from CHIEFCoordinator delegate."""
        getter = getattr(self._delegate, "get_execution_status", None)
        if getter is None:
            raise PlanNotFoundError(execution_id)
        try:
            return getter(execution_id)
        except KeyError as exc:
            raise PlanNotFoundError(execution_id) from exc

    def get_execution_events(
        self, execution_id: str, after_sequence: int = 0
    ) -> list[tuple[int, object]]:
        """Retrieve monotonic execution telemetry events for SSE streaming."""
        getter = getattr(self._delegate, "get_execution_events", None)
        if getter is None:
            return []
        return getter(execution_id, after_sequence=after_sequence)

    def _load_fixture_plan(self, filename: str) -> EvacuationPlanResponse:
        path = self._fixtures_dir / filename
        return EvacuationPlanResponse.model_validate_json(
            path.read_text(encoding="utf-8")
        )

    def _seed_fixture_plans(self) -> None:
        now = datetime.now(UTC)
        for filename in (
            "evacuation_plan_response.sample.json",
            "safety_blocked_plan_response.sample.json",
        ):
            plan = self._load_fixture_plan(filename).model_copy(
                update={"created_at": now}
            )
            self._repository.save_plan(plan)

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
            self._repository.save_plan(plan)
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
        self._repository.save_plan(plan)
        return plan

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse:
        """Retrieve a generated evacuation plan by ID."""
        stored = self._repository.get_plan(plan_id)
        if stored is not None:
            return stored

        if self._delegate is not None:
            try:
                plan = self._delegate.get_plan(plan_id)
            except KeyError as exc:
                raise PlanNotFoundError(plan_id) from exc
            self._repository.save_plan(plan)
            return plan

        raise PlanNotFoundError(plan_id)

    def get_safety_report(self, plan_id: str) -> SafetyVerificationReport:
        """Retrieve standalone AGT-07 safety verification report."""
        plan = self.get_plan(plan_id)
        return plan.safety_verification

    def save_plan_for_testing(self, plan: EvacuationPlanResponse) -> None:
        """Persist a custom plan snapshot into the repository (used in tests)."""
        self._repository.save_plan(plan)

    def submit_official_approval(
        self,
        plan_id: str,
        approval: OfficialApprovalRequest,
        *,
        verified_official_id: str,
        verified_official_name: str,
        verified_official_role: str,
        expected_plan_digest: str | None,
        now: datetime | None = None,
    ) -> OfficialApprovalResponse:
        """Atomically enforce safety, freshness, identity match, digest, and transition."""
        if (
            approval.official_id != verified_official_id
            or approval.official_role != verified_official_role
        ):
            raise OfficialIdentityMismatchError()

        if self._repository.get_plan(plan_id) is None and self._delegate is not None:
            # Hydrate into atomic repository before executing critical section.
            self.get_plan(plan_id)

        decision_time = now or datetime.now(UTC)
        captured_response: list[OfficialApprovalResponse] = []

        def _atomic_transition(
            plan: EvacuationPlanResponse,
        ) -> EvacuationPlanResponse:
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

            if plan.invalidated_at is not None:
                raise StaleOrExpiredPlanError(
                    plan_id,
                    f"Plan {plan_id} was invalidated at {plan.invalidated_at.isoformat()} due to world-state changes.",
                )

            if plan.lifecycle_status in {
                PlanLifecycleStatus.APPROVED_FOR_PUBLICATION,
                PlanLifecycleStatus.REJECTED_BY_OFFICIAL,
            }:
                raise PlanAlreadyFinalizedError(plan_id, plan.lifecycle_status.value)

            if plan.lifecycle_status != PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL:
                raise InvalidPlanStateError(plan_id, plan.lifecycle_status.value)

            if plan.expires_at is not None:
                exp_utc = (
                    plan.expires_at
                    if plan.expires_at.tzinfo is not None
                    else plan.expires_at.replace(tzinfo=UTC)
                )
                if decision_time > exp_utc:
                    raise StaleOrExpiredPlanError(
                        plan_id,
                        f"Plan {plan_id} expired at {exp_utc.isoformat()}. Re-run scenario before approval.",
                    )

            if (
                approval.expected_world_state_version is not None
                and approval.expected_world_state_version != plan.world_state_version
            ):
                raise StaleOrExpiredPlanError(
                    plan_id,
                    f"Expected world_state_version={approval.expected_world_state_version}, got {plan.world_state_version}.",
                )

            if (
                approval.expected_plan_revision is not None
                and approval.expected_plan_revision != plan.plan_revision
            ):
                raise StaleOrExpiredPlanError(
                    plan_id,
                    f"Expected plan_revision={approval.expected_plan_revision}, got {plan.plan_revision}.",
                )

            store = getattr(self._repository, "store", None)
            if store is not None:
                active_ws = store.get_active_world_state_version(plan.scenario_id)
                if active_ws is not None and active_ws != plan.world_state_version:
                    raise StaleOrExpiredPlanError(
                        plan_id,
                        f"Plan {plan_id} is stale (world_state_version={plan.world_state_version}, active={active_ws}).",
                    )

            created_utc = (
                plan.created_at
                if plan.created_at.tzinfo is not None
                else plan.created_at.replace(tzinfo=UTC)
            )
            if decision_time - created_utc > self._plan_max_age:
                raise StaleOrExpiredPlanError(
                    plan_id,
                    (
                        f"Plan {plan_id} expired (created at {created_utc.isoformat()}, "
                        f"exceeds max age of {int(self._plan_max_age.total_seconds() // 60)} min). "
                        "Re-run scenario before official approval."
                    ),
                )

            current_digest = compute_plan_digest(plan)
            cleaned_expected = (expected_plan_digest or "").strip().strip('"')
            if not cleaned_expected:
                raise StaleOrExpiredPlanError(
                    plan_id,
                    (
                        f"Missing required If-Match plan digest for {plan_id}. "
                        f"Refresh authoritative plan (current digest: {current_digest})."
                    ),
                )
            if cleaned_expected != current_digest:
                raise StaleOrExpiredPlanError(
                    plan_id,
                    (
                        f"Plan {plan_id} digest mismatch (expected '{cleaned_expected}', "
                        f"current '{current_digest}'); world state may have changed."
                    ),
                )

            authoritative_approval = approval.model_copy(
                update={
                    "official_id": verified_official_id,
                    "official_name": verified_official_name,
                    "official_role": verified_official_role,
                }
            )

            if self._delegate is not None:
                import inspect

                from app.persistence import AuthenticatedPrincipal

                sig = inspect.signature(self._delegate.submit_official_approval)
                if "principal" in sig.parameters:
                    principal_obj = AuthenticatedPrincipal(
                        official_id=verified_official_id,
                        official_name=verified_official_name,
                        official_role=verified_official_role,
                        can_approve=True,
                    )
                    delegate_resp = self._delegate.submit_official_approval(  # type: ignore[call-arg]
                        plan_id, authoritative_approval, principal=principal_obj
                    )
                else:
                    delegate_resp = self._delegate.submit_official_approval(
                        plan_id, authoritative_approval
                    )
                captured_response.append(delegate_resp)
                return plan.model_copy(
                    update={
                        "lifecycle_status": delegate_resp.lifecycle_status,
                        "official_approval": delegate_resp.approval_record,
                    }
                )

            target_status = (
                PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
                if authoritative_approval.decision == ApprovalDecision.APPROVE
                else PlanLifecycleStatus.REJECTED_BY_OFFICIAL
            )
            record = OfficialApprovalRecord(
                approval_id=f"APR-{uuid4().hex[:8].upper()}",
                plan_id=plan_id,
                official_id=verified_official_id,
                official_name=verified_official_name,
                official_role=verified_official_role,
                decision=authoritative_approval.decision,
                rationale=authoritative_approval.rationale,
                acknowledges_simulation_prototype=authoritative_approval.acknowledges_simulation_prototype,
                decided_at=decision_time,
                plan_digest=current_digest,
            )
            updated_plan = plan.model_copy(
                update={
                    "lifecycle_status": target_status,
                    "official_approval": record,
                }
            )
            captured_response.append(
                OfficialApprovalResponse(
                    plan_id=plan_id,
                    lifecycle_status=target_status,
                    is_simulated=updated_plan.is_simulated,
                    simulation_notice=updated_plan.simulation_notice,
                    approval_record=record,
                )
            )
            return updated_plan

        updated = self._repository.atomic_update_plan(plan_id, _atomic_transition)
        if updated is None:
            raise PlanNotFoundError(plan_id)

        return captured_response[0]

    def advance_world_state(
        self, scenario_id: str, state_payload: dict[str, object]
    ) -> int:
        """Advance world-state version and invalidate prior unapproved plans."""
        advancer = getattr(self._delegate, "advance_world_state", None)
        if advancer is not None:
            return int(advancer(scenario_id, state_payload))
        store = getattr(self._repository, "store", None)
        if store is not None:
            return int(
                store.create_world_state_snapshot(
                    scenario_id, state_payload, invalidate_existing=True
                )
            )
        return 1
