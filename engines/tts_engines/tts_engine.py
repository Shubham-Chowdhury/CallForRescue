"""Phase 00 interface placeholder for ENG-03 (Time-to-Safety Margin Engine)."""

from __future__ import annotations

from tts_contracts import (
    EngineCalculationReceipt,
    HazardImpactResult,
    PopulationZone,
    RouteAssessment,
    ZoneTimeToSafetyResult,
)


class DeterministicTTSEngine:
    """Placeholder for ENG-03; full implementation scheduled in task ENG-104."""

    def compute_tts_margins(
        self,
        zones: list[PopulationZone],
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        raise NotImplementedError("ENG-03 is deferred to Phase 01 (task ENG-104).")
