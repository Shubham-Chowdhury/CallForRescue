"""Structured feasibility explanations and honest TTS diagnostics (B1 & B2).

Provides:
1. Canonical infeasibility reason codes distinguishing physical disconnection,
   blocked/flooded roads, closure deadlines, excessive travel time, hazard arrival
   deadlines, shelter capacity exhaustion, and missing required data.
2. Honest Time-to-Safety diagnostics that NEVER treat missing travel time as zero
   and preserve preparation time separately from unavailable evacuation timing.
"""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field
from tts_contracts import ZoneEvacuationStatus


class InfeasibilityReasonCode(StrEnum):
    """Structured reason codes explaining why a route or allocation is infeasible."""

    PHYSICAL_DISCONNECTION = "PHYSICAL_DISCONNECTION"
    BLOCKED_OR_FLOODED_ROAD = "BLOCKED_OR_FLOODED_ROAD"
    ROAD_CLOSURE_DEADLINE = "ROAD_CLOSURE_DEADLINE"
    EXCESSIVE_TRAVEL_TIME = "EXCESSIVE_TRAVEL_TIME"
    HAZARD_ARRIVAL_DEADLINE = "HAZARD_ARRIVAL_DEADLINE"
    SHELTER_CAPACITY_EXHAUSTED = "SHELTER_CAPACITY_EXHAUSTED"
    MISSING_REQUIRED_DATA = "MISSING_REQUIRED_DATA"


class FeasibilityExplanation(BaseModel):
    """Structured explanation for route, allocation, or TTS infeasibility."""

    entity_type: str = Field(..., pattern="^(route|allocation|tts)$")
    zone_id: str
    shelter_id: str | None = None
    route_id: str | None = None
    is_feasible: bool
    reason_codes: list[InfeasibilityReasonCode] = Field(default_factory=list)
    details: str
    calculation_ref: str


class HonestZoneTTSResult(BaseModel):
    """Mathematically honest Time-to-Safety evaluation per zone (B1).

    When no feasible evacuation route/allocation exists:
    - `preparation_minutes` (`mobilization + clearance`) is preserved.
    - `transit_minutes`, `time_to_safety_minutes`, and `safety_margin_minutes`
      are explicitly `None` (unavailable / not applicable), NEVER 0.0.
    """

    zone_id: str
    mobilization_minutes: float = Field(..., ge=0.0)
    clearance_minutes: float = Field(..., ge=0.0)
    preparation_minutes: float = Field(..., ge=0.0)
    transit_minutes: float | None = Field(default=None, ge=0.0)
    safety_buffer_minutes: float = Field(..., ge=0.0)
    time_to_safety_minutes: float | None = Field(default=None, ge=0.0)
    time_to_impact_minutes: float | None = Field(default=None, ge=0.0)
    safety_margin_minutes: float | None = None
    evacuation_timing_available: bool
    evacuation_status: ZoneEvacuationStatus
    recommended_route_id: str | None = None
    infeasibility_reasons: list[InfeasibilityReasonCode] = Field(default_factory=list)
    explanation: str = ""
    calculation_ref: str
