"""Deterministic computational engine request/result contracts."""

from __future__ import annotations

from pydantic import Field, model_validator

from .common import StrictContractModel, ZoneEvacuationStatus


class HazardImpactResult(StrictContractModel):
    """Output from ENG-01 (Hazard Impact & Lead-Time Engine)."""

    zone_id: str = Field(..., min_length=2)
    time_to_impact_minutes: float = Field(..., ge=0.0)
    hazard_severity_index: float = Field(..., ge=0.0, le=1.0)
    impact_level: str = Field(..., min_length=2)
    calculation_ref: str = Field(..., min_length=6)


class RouteAssessment(StrictContractModel):
    """Output from ENG-02 (Evacuation Graph & Routing Engine)."""

    route_id: str = Field(..., min_length=2)
    zone_id: str = Field(..., min_length=2)
    destination_shelter_id: str = Field(..., min_length=2)
    segment_ids: list[str]
    total_distance_km: float = Field(..., ge=0.0)
    estimated_transit_minutes: float = Field(..., ge=0.0)
    congestion_factor: float = Field(..., ge=1.0)
    is_available: bool
    blocked_segments: list[str] = Field(default_factory=list)
    calculation_ref: str = Field(..., min_length=6)


class ZoneTimeToSafetyResult(StrictContractModel):
    """Output from ENG-03 (Time-to-Safety Margin Engine)."""

    zone_id: str = Field(..., min_length=2)
    mobilization_minutes: float = Field(..., ge=0.0)
    clearance_minutes: float = Field(..., ge=0.0)
    transit_minutes: float | None = Field(default=None, ge=0.0)
    safety_buffer_minutes: float = Field(..., ge=0.0)
    time_to_safety_minutes: float | None = Field(default=None, ge=0.0)
    time_to_impact_minutes: float = Field(..., ge=0.0)
    safety_margin_minutes: float | None = None
    evacuation_feasible: bool = True
    preparation_estimate_minutes: float | None = Field(default=None, ge=0.0)
    evacuation_status: ZoneEvacuationStatus
    recommended_route_id: str | None = None
    calculation_ref: str = Field(..., min_length=6)

    @model_validator(mode="after")
    def _validate_tts_math(self) -> ZoneTimeToSafetyResult:
        if not self.evacuation_feasible:
            if self.time_to_safety_minutes is not None:
                raise ValueError(
                    "Infeasible evacuation cannot report a valid time_to_safety_minutes."
                )
            if self.safety_margin_minutes is not None and self.safety_margin_minutes >= 0.0:
                raise ValueError(
                    "Infeasible evacuation cannot report a non-negative safety_margin_minutes."
                )
            return self

        if (
            self.transit_minutes is None
            or self.time_to_safety_minutes is None
            or self.safety_margin_minutes is None
        ):
            raise ValueError(
                "Feasible evacuation requires transit_minutes, time_to_safety_minutes, and safety_margin_minutes."
            )

        expected_tts = round(
            self.mobilization_minutes
            + self.clearance_minutes
            + self.transit_minutes
            + self.safety_buffer_minutes,
            4,
        )
        if abs(self.time_to_safety_minutes - expected_tts) > 0.05:
            raise ValueError(
                "time_to_safety_minutes must equal mobilization + clearance + transit + buffer"
            )
        expected_margin = round(self.time_to_impact_minutes - self.time_to_safety_minutes, 4)
        if abs(self.safety_margin_minutes - expected_margin) > 0.05:
            raise ValueError("safety_margin_minutes must equal time_to_impact - time_to_safety")
        return self


class ShelterAllocation(StrictContractModel):
    """Output from ENG-04 (Shelter & Resource Allocation Engine)."""

    shelter_id: str = Field(..., min_length=2)
    zone_id: str = Field(..., min_length=2)
    assigned_population: int = Field(..., ge=0)
    shelter_available_capacity: int = Field(..., ge=0)
    utilization_ratio: float = Field(..., ge=0.0, le=1.0)
    unassigned_overflow: int = Field(..., ge=0)
    calculation_ref: str = Field(..., min_length=6)

    @model_validator(mode="after")
    def _validate_capacity_invariant(self) -> ShelterAllocation:
        if self.assigned_population > self.shelter_available_capacity:
            raise ValueError("assigned_population cannot exceed shelter_available_capacity")
        return self
