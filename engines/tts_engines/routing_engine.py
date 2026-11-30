"""Phase 00 interface placeholder for ENG-02 (Evacuation Graph Routing Engine)."""

from __future__ import annotations

from tts_contracts import (
    EngineCalculationReceipt,
    PopulationZone,
    RoadSegment,
    RouteAssessment,
    ShelterFacility,
)


class DeterministicRoutingEngine:
    """Placeholder for ENG-02; full implementation scheduled in task ENG-103."""

    def compute_routes(
        self,
        zones: list[PopulationZone],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        blocked_segment_ids: list[str],
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        raise NotImplementedError("ENG-02 is deferred to Phase 01 (task ENG-103).")
