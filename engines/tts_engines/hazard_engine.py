"""Phase 00 interface placeholder for ENG-01 (Hazard Impact Engine)."""

from __future__ import annotations

from tts_contracts import (
    EngineCalculationReceipt,
    HazardFeedSnapshot,
    HazardImpactResult,
    PopulationZone,
)


class DeterministicHazardEngine:
    """Placeholder for ENG-01; full implementation scheduled in task ENG-102."""

    def evaluate_impacts(
        self,
        zones: list[PopulationZone],
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        raise NotImplementedError("ENG-01 is deferred to Phase 01 (task ENG-102).")
