"""Deterministic computational engine interfaces for Time-to-Safety V3.0."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import (
    EngineCalculationReceipt,
    HazardFeedSnapshot,
    HazardImpactResult,
    PopulationZone,
    RoadSegment,
    RouteAssessment,
    ShelterAllocation,
    ShelterFacility,
    ZoneTimeToSafetyResult,
)


@runtime_checkable
class HazardEngineProtocol(Protocol):
    """Contract for ENG-01: deterministic hazard impact & lead-time calculation."""

    def evaluate_impacts(
        self,
        zones: list[PopulationZone],
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        """Compute deterministic impact windows and severity scores per zone."""


@runtime_checkable
class RoutingEngineProtocol(Protocol):
    """Contract for ENG-02: deterministic evacuation graph routing."""

    def compute_routes(
        self,
        zones: list[PopulationZone],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        """Compute primary and fallback routes avoiding blocked segments and closures."""


@runtime_checkable
class TimeToSafetyEngineProtocol(Protocol):
    """Contract for ENG-03: deterministic Time-to-Safety and margin evaluation."""

    def compute_tts_margins(
        self,
        zones: list[PopulationZone],
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        """Compute mobilization + clearance + transit + buffer and margin classification."""


@runtime_checkable
class ShelterEngineProtocol(Protocol):
    """Contract for ENG-04: deterministic capacity-constrained shelter allocation."""

    def allocate_shelters(
        self,
        zones: list[PopulationZone],
        shelters: list[ShelterFacility],
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        """Assign evacuated population strictly within certified shelter capacities and hazard windows."""
