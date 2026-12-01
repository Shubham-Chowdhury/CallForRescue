"""Structured feasibility explanations and canonical infeasibility reason codes (B2)."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, Field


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
