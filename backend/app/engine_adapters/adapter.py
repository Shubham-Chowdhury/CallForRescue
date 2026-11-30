"""Engine Adapter implementation exposing deterministic computational engines to backend."""

from __future__ import annotations

from tts_contracts import (
    EngineCalculationReceipt,
    HazardFeedSnapshot,
    HazardImpactResult,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    ZoneTimeToSafetyResult,
)
from tts_engines import (
    DeterministicHazardEngine,
    DeterministicRoutingEngine,
    DeterministicShelterEngine,
    DeterministicTTSEngine,
    HazardEngineProtocol,
    RoutingEngineProtocol,
    ShelterEngineProtocol,
    TimeToSafetyEngineProtocol,
)

from .port import EngineAdapterPort


class EngineAdapter(EngineAdapterPort):
    """Production adapter wiring deterministic computational engines behind EngineAdapterPort."""

    def __init__(
        self,
        hazard_engine: HazardEngineProtocol | None = None,
        routing_engine: RoutingEngineProtocol | None = None,
        tts_engine: TimeToSafetyEngineProtocol | None = None,
        shelter_engine: ShelterEngineProtocol | None = None,
    ) -> None:
        self._hazard_engine = hazard_engine or DeterministicHazardEngine()
        self._routing_engine = routing_engine or DeterministicRoutingEngine()
        self._tts_engine = tts_engine or DeterministicTTSEngine()
        self._shelter_engine = shelter_engine or DeterministicShelterEngine()

    def run_hazard_engine(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        return self._hazard_engine.evaluate_impacts(
            zones=dataset.zones,
            snapshot=snapshot,
            severity_multiplier=severity_multiplier,
        )

    def run_routing_engine(
        self,
        dataset: ScenarioDataset,
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        return self._routing_engine.compute_routes(
            zones=dataset.zones,
            road_segments=dataset.road_segments,
            shelters=dataset.shelters,
            blocked_segment_ids=blocked_segment_ids,
            segment_closure_times=segment_closure_times,
            safety_buffer_minutes=safety_buffer_minutes,
        )

    def run_tts_engine(
        self,
        dataset: ScenarioDataset,
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        return self._tts_engine.compute_tts_margins(
            zones=dataset.zones,
            hazard_impacts=hazard_impacts,
            routes=routes,
            safety_buffer_minutes=safety_buffer_minutes,
            shelter_allocations=shelter_allocations,
        )

    def run_shelter_engine(
        self,
        dataset: ScenarioDataset,
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        return self._shelter_engine.allocate_shelters(
            zones=dataset.zones,
            shelters=dataset.shelters,
            routes=routes,
            hazard_impacts=hazard_impacts,
            safety_buffer_minutes=safety_buffer_minutes,
        )

    @property
    def last_routing_explanations(self) -> list[object]:
        """Structured route feasibility explanations from the latest routing run."""
        return list(getattr(self._routing_engine, "last_explanations", []))

    @property
    def last_shelter_explanations(self) -> list[object]:
        """Structured shelter allocation explanations from the latest allocation run."""
        return list(getattr(self._shelter_engine, "last_explanations", []))

    @property
    def last_tts_honest_results(self) -> list[object]:
        """Mathematically honest TTS results (unavailable transit/margin as None)."""
        return list(getattr(self._tts_engine, "last_honest_results", []))

    @property
    def last_tts_explanations(self) -> list[object]:
        """Structured TTS feasibility explanations from the latest TTS run."""
        return list(getattr(self._tts_engine, "last_explanations", []))
