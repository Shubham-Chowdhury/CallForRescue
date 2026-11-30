"""Historical Replay Prediction Provider implementation."""

from __future__ import annotations

from datetime import UTC, datetime

from tts_contracts import (
    DataProvenance,
    GeoPoint,
    HazardFeedSnapshot,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    ScenarioDataset,
    ScenarioMetadata,
    ShelterFacility,
    ZoneHazardSignal,
)

from .base import BasePredictionProvider

DEFAULT_HISTORICAL_SCENARIO_ID = "coastal-cyclone-hist-01"


class HistoricalReplayProvider(BasePredictionProvider):
    """Prediction provider replaying archived meteorological & flood observations."""

    @property
    def provider_id(self) -> str:
        return "historical-replay-provider"

    @property
    def provider_type(self) -> ProviderType:
        return ProviderType.HISTORICAL_REPLAY

    @property
    def data_provenance(self) -> DataProvenance:
        return DataProvenance.SIMULATED

    @property
    def provenance_label(self) -> str:
        return "Synthetic Benchmark (Historical-Style Calibration, Not Live Forecast)"

    def list_scenarios(self) -> list[ScenarioMetadata]:
        return [
            ScenarioMetadata(
                scenario_id=DEFAULT_HISTORICAL_SCENARIO_ID,
                title="Subansiri Basin Storm Surge Drill 01 (Synthetic Calibration)",
                hazard_type="coastal_surge",
                region_name="Subansiri Coastal Basin (Synthetic Calibration)",
                provider_type=self.provider_type,
                data_provenance=self.data_provenance,
                is_simulated=True,
                provenance_label=self.provenance_label,
                summary=(
                    "Synthetic benchmark calibrated on Subansiri embankment topology "
                    "(CC0; not a verified historical archive or live telemetry)."
                ),
            )
        ]

    def load_dataset(self, scenario_id: str) -> ScenarioDataset:
        from_disk = self._try_load_from_disk(scenario_id, "historical")
        if from_disk:
            return from_disk

        if scenario_id != DEFAULT_HISTORICAL_SCENARIO_ID:
            raise KeyError(f"Scenario '{scenario_id}' not found in historical provider catalog.")

        # Built-in curated historical scenario
        return ScenarioDataset(
            metadata=self.list_scenarios()[0],
            zones=[
                PopulationZone(
                    zone_id="ZONE-COASTAL-01",
                    name="Coastal Estuary Flats",
                    centroid=GeoPoint(lat=27.48, lon=94.90),
                    total_population=4500,
                    vulnerable_population=850,
                    critical_facilities=["Primary Clinic A", "Subansiri Pump House"],
                    baseline_mobilization_minutes=25.0,
                    baseline_clearance_minutes=35.0,
                ),
                PopulationZone(
                    zone_id="ZONE-INLAND-02",
                    name="Lower Embankment Village",
                    centroid=GeoPoint(lat=27.52, lon=94.95),
                    total_population=6200,
                    vulnerable_population=1100,
                    critical_facilities=["Community Health Subcenter", "Power Substation B"],
                    baseline_mobilization_minutes=30.0,
                    baseline_clearance_minutes=45.0,
                ),
            ],
            road_segments=[
                RoadSegment(
                    segment_id="SEG-COASTAL-LINK-1",
                    from_node="NODE-Z1",
                    to_node="NODE-JCT-1",
                    distance_km=8.2,
                    base_travel_minutes=18.0,
                    capacity_vehicles_per_hour=900,
                    status=RoadSegmentStatus.OPEN,
                ),
                RoadSegment(
                    segment_id="SEG-MAIN-HIGHWAY-2",
                    from_node="NODE-JCT-1",
                    to_node="NODE-SHLT-1",
                    distance_km=14.5,
                    base_travel_minutes=22.0,
                    capacity_vehicles_per_hour=1600,
                    status=RoadSegmentStatus.OPEN,
                ),
                RoadSegment(
                    segment_id="SEG-LOWER-CAUSEWAY-3",
                    from_node="NODE-Z2",
                    to_node="NODE-JCT-1",
                    distance_km=11.0,
                    base_travel_minutes=25.0,
                    capacity_vehicles_per_hour=750,
                    status=RoadSegmentStatus.CONGESTED,
                ),
            ],
            shelters=[
                ShelterFacility(
                    shelter_id="SHLT-HIGH-GROUND-01",
                    name="Subansiri District Polytech Relief Center",
                    node_id="NODE-SHLT-1",
                    location=GeoPoint(lat=27.60, lon=95.02),
                    total_capacity=12000,
                    occupied_capacity=1500,
                    available_capacity=10500,
                    has_medical_support=True,
                    has_backup_power=True,
                )
            ],
        )

    def fetch_snapshot(
        self,
        scenario_id: str,
        severity_multiplier: float = 1.0,
        blocked_road_segment_ids: list[str] | None = None,
    ) -> HazardFeedSnapshot:
        dataset = self.load_dataset(scenario_id)
        blocked_segments = list(blocked_road_segment_ids or [])

        # Map signals directly to dataset zones (preserving deterministic defaults for built-in zones)
        preset_signals = {
            "ZONE-COASTAL-01": (75.0, 0.85, "Surge Elevation +3.4m MSL"),
            "ZONE-INLAND-02": (110.0, 0.65, "Water Inflow Rate 420 m3/s"),
        }
        signals: list[ZoneHazardSignal] = []
        for idx, zone in enumerate(dataset.zones):
            base_arrival, base_intensity, label = preset_signals.get(
                zone.zone_id,
                (max(20.0, 90.0 - idx * 15.0), 0.70, "Historical Replay Hydrograph"),
            )
            signals.append(
                ZoneHazardSignal(
                    zone_id=zone.zone_id,
                    projected_arrival_minutes=round(max(10.0, base_arrival / severity_multiplier), 1),
                    raw_intensity_score=min(1.0, round(base_intensity * severity_multiplier, 2)),
                    peak_metric_label=label,
                )
            )

        return HazardFeedSnapshot(
            snapshot_id=f"snap-hist-{scenario_id[:12]}-{int(datetime.now(UTC).timestamp())}",
            scenario_id=scenario_id,
            provider_id=self.provider_id,
            provider_type=self.provider_type,
            data_provenance=self.data_provenance,
            is_simulated=True,
            provenance_label=self.provenance_label,
            generated_at=datetime.now(UTC),
            zone_signals=signals,
            blocked_segment_ids=blocked_segments,
        )
