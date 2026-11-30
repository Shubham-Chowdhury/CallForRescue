"""Phase 00 interface placeholder for ENG-04 (Shelter Allocation Engine)."""

from __future__ import annotations

from tts_contracts import (
    EngineCalculationReceipt,
    PopulationZone,
    RouteAssessment,
    ShelterAllocation,
    ShelterFacility,
)


class DeterministicShelterEngine:
    """Placeholder for ENG-04; full implementation scheduled in task ENG-105."""

    def allocate_shelters(
        self,
        zones: list[PopulationZone],
        shelters: list[ShelterFacility],
        routes: list[RouteAssessment],
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        raise NotImplementedError("ENG-04 is deferred to Phase 01 (task ENG-105).")
