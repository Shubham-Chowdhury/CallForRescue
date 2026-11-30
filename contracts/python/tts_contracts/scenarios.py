"""Scenario, population zone, road topology, shelter, and hazard feed schemas."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field, model_validator

from .common import (
    DataProvenance,
    GeoPoint,
    ProviderType,
    RoadSegmentStatus,
    StrictContractModel,
)


class ScenarioMetadata(StrictContractModel):
    """Catalog summary describing an available simulation or historical scenario."""

    scenario_id: str = Field(..., min_length=3)
    title: str = Field(..., min_length=3)
    hazard_type: str = Field(..., min_length=2)
    region_name: str = Field(..., min_length=2)
    provider_type: ProviderType
    data_provenance: DataProvenance
    is_simulated: bool
    provenance_label: str = Field(..., min_length=5)
    summary: str = Field(..., min_length=10)


class PopulationZone(StrictContractModel):
    """Geographic evacuation zone with deterministic exposure parameters."""

    zone_id: str = Field(..., min_length=2)
    name: str = Field(..., min_length=2)
    centroid: GeoPoint
    total_population: int = Field(..., ge=0)
    vulnerable_population: int = Field(..., ge=0)
    critical_facilities: list[str] = Field(default_factory=list)
    baseline_mobilization_minutes: float = Field(..., ge=0.0)
    baseline_clearance_minutes: float = Field(..., ge=0.0)

    @model_validator(mode="after")
    def _validate_population_bounds(self) -> PopulationZone:
        if self.vulnerable_population > self.total_population:
            raise ValueError("vulnerable_population cannot exceed total_population")
        return self


class RoadSegment(StrictContractModel):
    """Directed or bidirectional road network edge."""

    segment_id: str = Field(..., min_length=2)
    from_node: str = Field(..., min_length=1)
    to_node: str = Field(..., min_length=1)
    distance_km: float = Field(..., gt=0.0)
    base_travel_minutes: float = Field(..., gt=0.0)
    capacity_vehicles_per_hour: int = Field(..., gt=0)
    status: RoadSegmentStatus = RoadSegmentStatus.OPEN
    closure_time_minutes: float | None = Field(default=None, ge=0.0)
    is_one_way: bool = False


class ShelterFacility(StrictContractModel):
    """Designated emergency shelter with strict certified capacity bounds."""

    shelter_id: str = Field(..., min_length=2)
    name: str = Field(..., min_length=2)
    node_id: str = Field(..., min_length=1)
    location: GeoPoint
    total_capacity: int = Field(..., ge=0)
    occupied_capacity: int = Field(..., ge=0)
    available_capacity: int = Field(..., ge=0)
    has_medical_support: bool = False
    has_backup_power: bool = False

    @model_validator(mode="after")
    def _validate_capacity_math(self) -> ShelterFacility:
        if self.occupied_capacity > self.total_capacity:
            raise ValueError("occupied_capacity cannot exceed total_capacity")
        if self.available_capacity > (self.total_capacity - self.occupied_capacity):
            raise ValueError("available_capacity cannot exceed remaining capacity")
        return self


class ZoneHazardSignal(StrictContractModel):
    """Raw hazard intensity signal per zone from a pluggable prediction provider."""

    zone_id: str = Field(..., min_length=2)
    projected_arrival_minutes: float = Field(..., ge=0.0)
    raw_intensity_score: float = Field(..., ge=0.0, le=1.0)
    peak_metric_label: str = Field(..., min_length=2)


class HazardFeedSnapshot(StrictContractModel):
    """Immutable prediction snapshot emitted by a PredictionProvider."""

    snapshot_id: str = Field(..., min_length=3)
    scenario_id: str = Field(..., min_length=3)
    provider_id: str = Field(..., min_length=3)
    provider_type: ProviderType
    data_provenance: DataProvenance
    is_simulated: bool
    provenance_label: str = Field(..., min_length=5)
    generated_at: datetime
    zone_signals: list[ZoneHazardSignal] = Field(..., min_length=1)
    blocked_segment_ids: list[str] = Field(default_factory=list)


class ScenarioDataset(StrictContractModel):
    """Complete scenario topology and baseline dataset stored in data/."""

    metadata: ScenarioMetadata
    zones: list[PopulationZone] = Field(..., min_length=1)
    road_segments: list[RoadSegment] = Field(..., min_length=1)
    shelters: list[ShelterFacility] = Field(..., min_length=1)
