"""Tests for INT-103 deterministic tool-binding framework and EngineAdapterPort doubles."""

from __future__ import annotations

import time
from datetime import UTC, datetime

import pytest
from app.agents import (
    CalculationLedger,
    DeterministicToolRegistry,
    FabricatedMetricError,
    ToolCallStatus,
    ToolCategory,
    ToolDefinition,
    ToolTimeoutError,
    ToolValidationError,
    UnauthorizedToolError,
    register_engine_adapter_tools,
)
from app.engine_adapters.port import EngineAdapterPort
from app.providers import get_default_provider_registry
from pydantic import BaseModel
from tts_contracts import (
    AgentRoleId,
    EngineCalculationReceipt,
    EngineId,
    HazardFeedSnapshot,
    HazardImpactResult,
    ProviderType,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    ZoneEvacuationStatus,
    ZoneTimeToSafetyResult,
)


class _ControlledEngineDouble(EngineAdapterPort):
    """Controlled test double implementing EngineAdapterPort until ENG-105 lands."""

    def run_hazard_engine(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        run_id = "eng-01-double-001"
        receipt = EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.HAZARD_ENGINE,
            engine_version="0.0.1-double",
            input_digest="a" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )
        impacts = [
            HazardImpactResult(
                zone_id=sig.zone_id,
                time_to_impact_minutes=sig.projected_arrival_minutes,
                hazard_severity_index=sig.raw_intensity_score,
                impact_level="SIMULATED_TEST",
                calculation_ref=run_id,
            )
            for sig in snapshot.zone_signals
        ]
        return impacts, receipt

    def run_routing_engine(
        self,
        dataset: ScenarioDataset,
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        run_id = "eng-02-double-001"
        receipt = EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.ROUTING_ENGINE,
            engine_version="0.0.1-double",
            input_digest="b" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )
        routes = [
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
        ]
        return routes, receipt

    def run_tts_engine(
        self,
        dataset: ScenarioDataset,
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        run_id = "eng-03-double-001"
        receipt = EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.TTS_ENGINE,
            engine_version="0.0.1-double",
            input_digest="c" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )
        z = dataset.zones[0]
        transit = routes[0].estimated_transit_minutes
        tts = z.baseline_mobilization_minutes + z.baseline_clearance_minutes + transit + safety_buffer_minutes
        impact = hazard_impacts[0].time_to_impact_minutes
        margin = round(impact - tts, 4)
        status = ZoneEvacuationStatus.SAFE_MARGIN if margin >= 15.0 else ZoneEvacuationStatus.TIGHT_MARGIN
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
        ], receipt

    def run_shelter_engine(
        self,
        dataset: ScenarioDataset,
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        run_id = "eng-04-double-001"
        receipt = EngineCalculationReceipt(
            engine_run_id=run_id,
            engine_id=EngineId.SHELTER_ENGINE,
            engine_version="0.0.1-double",
            input_digest="d" * 32,
            computed_at=datetime.now(UTC),
            deterministic=True,
        )
        shelter = dataset.shelters[0]
        assigned = min(dataset.zones[0].total_population, shelter.available_capacity)
        return [
            ShelterAllocation(
                shelter_id=shelter.shelter_id,
                zone_id=dataset.zones[0].zone_id,
                assigned_population=assigned,
                shelter_available_capacity=shelter.available_capacity,
                utilization_ratio=round(assigned / shelter.available_capacity, 4),
                unassigned_overflow=max(0, dataset.zones[0].total_population - assigned),
                calculation_ref=run_id,
            )
        ], receipt


class _EchoInput(BaseModel):
    value: int


class _EchoOutput(BaseModel):
    doubled: int


def test_tool_registry_executes_engine_adapter_and_records_receipts() -> None:
    registry = DeterministicToolRegistry()
    adapter = _ControlledEngineDouble()
    register_engine_adapter_tools(registry, adapter)

    provider = get_default_provider_registry().get_by_type(ProviderType.HISTORICAL_REPLAY)
    dataset = provider.load_dataset("coastal-cyclone-hist-01")
    snapshot = provider.fetch_snapshot("coastal-cyclone-hist-01")

    result = registry.invoke(
        AgentRoleId.ROUTE_STRATEGIST,
        "engine.hazard.evaluate",
        {"dataset": dataset, "snapshot": snapshot, "severity_multiplier": 1.0},
    )
    assert result.receipt is not None
    assert result.receipt.engine_id == EngineId.HAZARD_ENGINE
    assert result.audit_record.status == ToolCallStatus.SUCCESS
    assert result.audit_record.calculation_run_id == result.receipt.engine_run_id

    # Verify calculation_ref ledger rejects fabricated references
    registry.ledger.verify_ref(result.receipt.engine_run_id, EngineId.HAZARD_ENGINE)
    with pytest.raises(FabricatedMetricError):
        registry.ledger.verify_ref("eng-01-fabricated-999", EngineId.HAZARD_ENGINE)
    with pytest.raises(FabricatedMetricError):
        registry.ledger.verify_ref(result.receipt.engine_run_id, EngineId.ROUTING_ENGINE)


def test_unauthorized_agent_cannot_invoke_protected_tool() -> None:
    registry = DeterministicToolRegistry()
    register_engine_adapter_tools(registry, _ControlledEngineDouble())

    # Communication agent (AGT-08) is NOT authorized to run ENG-03 TTS engine
    with pytest.raises(UnauthorizedToolError):
        registry.invoke(AgentRoleId.PUBLIC_BRIEFING_LIAISON, "engine.tts.compute", {})

    audit = registry.get_audit_log()
    assert len(audit) == 1
    assert audit[0].status == ToolCallStatus.UNAUTHORIZED
    assert audit[0].error_code == "UNAUTHORIZED_TOOL_ACCESS"


def test_tool_input_validation_and_timeout_handling() -> None:
    registry = DeterministicToolRegistry(ledger=CalculationLedger())

    def _slow_handler(inp: _EchoInput) -> dict[str, int]:
        time.sleep(0.3)
        return {"doubled": inp.value * 2}

    registry.register(
        ToolDefinition(
            tool_id="test.slow_echo",
            description="Test timeout enforcement",
            category=ToolCategory.DETERMINISTIC_ENGINE,
            allowed_agents=frozenset({AgentRoleId.CHIEF_COORDINATOR}),
            input_model=_EchoInput,
            output_model=_EchoOutput,
            handler=_slow_handler,
            timeout_seconds=0.05,
        )
    )

    with pytest.raises(ToolValidationError):
        registry.invoke(AgentRoleId.CHIEF_COORDINATOR, "test.slow_echo", {"value": "bad-int"})

    with pytest.raises(ToolTimeoutError):
        registry.invoke(AgentRoleId.CHIEF_COORDINATOR, "test.slow_echo", {"value": 5})

    statuses = [entry.status for entry in registry.get_audit_log()]
    assert statuses == [ToolCallStatus.VALIDATION_ERROR, ToolCallStatus.TIMEOUT]
