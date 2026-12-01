"""Engine Adapter Port exposing deterministic engines to Intelligence & Product."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import (
    EngineCalculationReceipt,
    HazardFeedSnapshot,
    HazardImpactResult,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    ZoneTimeToSafetyResult,
)


@runtime_checkable
class EngineAdapterPort(Protocol):
    """Stable integration boundary owned by Engines (`dev/engines`)."""

    def run_hazard_engine(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        """Execute ENG-01 deterministically."""

    def run_routing_engine(
        self,
        dataset: ScenarioDataset,
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        """Execute ENG-02 deterministically with dynamic road closure schedules and safety buffers."""

    def run_tts_engine(
        self,
        dataset: ScenarioDataset,
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        """Execute ENG-03 deterministically with optional assigned-shelter alignment."""

    def run_shelter_engine(
        self,
        dataset: ScenarioDataset,
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        """Execute ENG-04 deterministically with hazard deadline validation and safety buffers."""
