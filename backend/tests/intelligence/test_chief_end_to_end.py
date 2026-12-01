"""End-to-end tests for INT-201 Five Divisions and INT-202 CHIEFCoordinator."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from app.chief import CHIEFCoordinator
from app.engine_adapters.port import EngineAdapterPort
from app.persistence import (
    SqlAlchemyPersistenceStore,
    TokenAuthenticator,
    create_sqlite_engine,
    init_db,
)
from app.services.orchestration_port import ScenarioOrchestrationPort
from tts_contracts import (
    ApprovalDecision,
    EngineCalculationReceipt,
    EngineId,
    HazardFeedSnapshot,
    HazardImpactResult,
    OfficialApprovalRequest,
    PlanLifecycleStatus,
    ProviderType,
    RouteAssessment,
    ScenarioDataset,
    ScenarioRunRequest,
    ShelterAllocation,
    ZoneEvacuationStatus,
    ZoneTimeToSafetyResult,
)


class _EngineDouble(EngineAdapterPort):
    def run_hazard_engine(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        run_id = "eng-01-e2e-001"
        return [
            HazardImpactResult(
                zone_id=s.zone_id,
                time_to_impact_minutes=s.projected_arrival_minutes,
                hazard_severity_index=s.raw_intensity_score,
                impact_level="SIMULATED",
                calculation_ref=run_id,
            )
            for s in snapshot.zone_signals
        ], EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.HAZARD_ENGINE,
            engine_version="0.0.1-double",
            input_digest="a" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )

    def run_routing_engine(
        self,
        dataset: ScenarioDataset,
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        run_id = "eng-02-e2e-001"
        return [
            RouteAssessment(
                route_id=f"RTE-{dataset.zones[0].zone_id}",
                zone_id=dataset.zones[0].zone_id,
                destination_shelter_id=dataset.shelters[0].shelter_id,
                segment_ids=[dataset.road_segments[0].segment_id],
                total_distance_km=dataset.road_segments[0].distance_km,
                estimated_transit_minutes=dataset.road_segments[0].base_travel_minutes,
                congestion_factor=1.0,
                is_available=True,
                blocked_segments=[],
                calculation_ref=run_id,
            )
        ], EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.ROUTING_ENGINE,
            engine_version="0.0.1-double",
            input_digest="b" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )

    def run_tts_engine(
        self,
        dataset: ScenarioDataset,
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        run_id = "eng-03-e2e-001"
        z = dataset.zones[0]
        transit = routes[0].estimated_transit_minutes
        tts = z.baseline_mobilization_minutes + z.baseline_clearance_minutes + transit + safety_buffer_minutes
        impact = hazard_impacts[0].time_to_impact_minutes
        margin = round(impact - tts, 4)
        status = (
            ZoneEvacuationStatus.SAFE_MARGIN
            if margin >= 15.0
            else (
                ZoneEvacuationStatus.TIGHT_MARGIN
                if margin >= 0.0
                else (
                    ZoneEvacuationStatus.CRITICAL_DEFICIT
                    if margin >= -15.0
                    else ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
                )
            )
        )
        return [
            ZoneTimeToSafetyResult(
                zone_id=z.zone_id,
                mobilization_minutes=z.baseline_mobilization_minutes,
                clearance_minutes=z.baseline_clearance_minutes,
                transit_minutes=transit,
                safety_buffer_minutes=safety_buffer_minutes,
                time_to_safety_minutes=tts,
                time_to_impact_minutes=impact,
                safety_margin_minutes=margin,
                evacuation_status=status,
                recommended_route_id=routes[0].route_id,
                calculation_ref=run_id,
            )
        ], EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.TTS_ENGINE,
            engine_version="0.0.1-double",
            input_digest="c" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )

    def run_shelter_engine(
        self,
        dataset: ScenarioDataset,
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        run_id = "eng-04-e2e-001"
        s = dataset.shelters[0]
        assigned = min(dataset.zones[0].total_population, s.available_capacity)
        return [
            ShelterAllocation(
                shelter_id=s.shelter_id,
                zone_id=dataset.zones[0].zone_id,
                assigned_population=assigned,
                shelter_available_capacity=s.available_capacity,
                utilization_ratio=round(assigned / s.available_capacity, 4),
                unassigned_overflow=max(0, dataset.zones[0].total_population - assigned),
                calculation_ref=run_id,
            )
        ], EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.SHELTER_ENGINE,
            engine_version="0.0.1-double",
            input_digest="d" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )


def test_chief_end_to_end_pipeline_with_persistence_and_safety_gate(tmp_path: Path) -> None:
    db_file = tmp_path / "chief_e2e.db"
    engine = create_sqlite_engine(db_file)
    store = SqlAlchemyPersistenceStore(init_db(engine))

    chief = CHIEFCoordinator(
        engine_adapter=_EngineDouble(),
        persistence_store=store,
    )
    assert isinstance(chief, ScenarioOrchestrationPort)

    catalog = chief.list_scenarios()
    assert catalog.total >= 2

    req = ScenarioRunRequest(
        scenario_id="coastal-cyclone-hist-01",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        requested_by="eoc-analyst-01",
        severity_multiplier=1.0,
        safety_buffer_minutes=10.0,
    )
    plan = chief.run_scenario(req)
    assert plan.is_simulated is True
    assert len(plan.division_assessments) == 5
    assert plan.lifecycle_status in (
        PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL,
        PlanLifecycleStatus.SAFETY_CHECK_BLOCKED,
    )
    assert plan.safety_verification.override_permitted is False

    # Verify plan was persisted and can be retrieved & approved if safety passed
    reloaded = chief.get_plan(plan.plan_id)
    assert reloaded.plan_id == plan.plan_id

    if plan.safety_verification.passed:
        auth = TokenAuthenticator(
            {
                "cmd-token": {
                    "official_id": "OFF-01",
                    "official_name": "Commander",
                    "official_role": "Incident Commander",
                    "can_approve": True,
                }
            }
        )
        principal = auth.authenticate_approval_official("cmd-token")
        from app.persistence import compute_plan_digest

        approval = chief.submit_official_approval(
            plan.plan_id,
            OfficialApprovalRequest(
                official_id="OFF-01",
                official_name="Commander",
                official_role="Incident Commander",
                decision=ApprovalDecision.APPROVE,
                rationale="All 5 divisions and safety gate verified.",
                acknowledges_simulation_prototype=True,
                expected_world_state_version=plan.world_state_version,
                expected_plan_revision=plan.plan_revision,
            ),
            principal=principal,
            expected_plan_digest=compute_plan_digest(reloaded),
        )
        assert approval.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    engine.dispose()


def test_bounded_chief_execution_plan_acceptance_and_fallback() -> None:
    """TASK 4: Bounded CHIEF ExecutionPlanDraft accepts valid tools/divisions and falls back on invalid."""
    from app.chief.planning import ExecutionPlanDraft, build_bounded_chief_plan
    from tts_contracts import DivisionId

    allowed = {
        "engine.hazard.assess",
        "engine.routing.evaluate",
        "engine.shelter.allocate",
        "engine.tts.evaluate",
    }

    class _ValidPlanLLM:
        provider_name = "mock-gemini"
        is_live_provider = True

        def generate_structured(self, prompt: str, response_model):  # type: ignore[no-untyped-def]
            return ExecutionPlanDraft(
                risk_assessment="High coastal storm surge risk.",
                prioritized_divisions=[DivisionId.DIV_01, DivisionId.DIV_02, DivisionId.DIV_05],
                selected_tools=["engine.hazard.assess", "engine.routing.evaluate"],
                rationale="Prioritize hazard and routing before safety gate.",
            )

    accepted = build_bounded_chief_plan(
        llm_provider=_ValidPlanLLM(),  # type: ignore[arg-type]
        scenario_id="coastal-cyclone-hist-01",
        blocked_segments=[],
        allowed_tools=allowed,
    )
    assert accepted.accepted is True
    assert accepted.plan_mode == "llm_bounded_plan"

    class _InvalidToolLLM:
        provider_name = "mock-gemini"
        is_live_provider = True

        def generate_structured(self, prompt: str, response_model):  # type: ignore[no-untyped-def]
            return ExecutionPlanDraft(
                risk_assessment="High coastal storm surge risk.",
                prioritized_divisions=[DivisionId.DIV_01, DivisionId.DIV_02, DivisionId.DIV_03],
                selected_tools=["shell.exec"],
                rationale="Missing DIV-05 and unpermitted tool.",
            )

    rejected = build_bounded_chief_plan(
        llm_provider=_InvalidToolLLM(),  # type: ignore[arg-type]
        scenario_id="coastal-cyclone-hist-01",
        blocked_segments=[],
        allowed_tools=allowed,
    )
    assert rejected.accepted is False
    assert rejected.plan_mode == "deterministic_fallback"
    assert rejected.fallback_reason is not None
    assert "DIV-05" in rejected.fallback_reason
    assert "shell.exec" in rejected.fallback_reason
