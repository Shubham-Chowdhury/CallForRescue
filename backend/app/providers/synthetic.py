"""Synthetic Simulation Prediction Provider implementation."""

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

DEFAULT_SYNTHETIC_SCENARIO_ID = "flash-flood-sim-02"
DEMO_CYCLONE_V3_SCENARIO_ID = "coastal-cyclone-demo-v3"


class SyntheticScenarioProvider(BasePredictionProvider):
    """Prediction provider simulating synthetic flash-flood / high-stress hydro scenarios."""

    def __init__(self) -> None:
        super().__init__()
        self._custom_scenarios: dict[str, tuple[ScenarioDataset, HazardFeedSnapshot]] = {}

    def register_custom_scenario(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        *,
        allow_overwrite: bool = False,
    ) -> ScenarioMetadata:
        """Validate and register a custom synthetic scenario without hardcoding."""
        meta = dataset.metadata
        if not allow_overwrite and meta.scenario_id in (
            {DEFAULT_SYNTHETIC_SCENARIO_ID, DEMO_CYCLONE_V3_SCENARIO_ID, "coastal-cyclone-hist-01"}
            | set(self._custom_scenarios.keys())
        ):
            raise ValueError(f"Duplicate scenario_id '{meta.scenario_id}' is already registered.")
        if len({z.zone_id for z in dataset.zones}) != len(dataset.zones):
            raise ValueError("Duplicate zone_id detected in scenario zones.")
        if len({s.shelter_id for s in dataset.shelters}) != len(dataset.shelters):
            raise ValueError("Duplicate shelter_id detected in scenario shelters.")
        if len({r.segment_id for r in dataset.road_segments}) != len(dataset.road_segments):
            raise ValueError("Duplicate segment_id detected in scenario road_segments.")
        if not meta.is_simulated or meta.data_provenance != DataProvenance.SIMULATED:
            raise ValueError("Custom scenarios must declare is_simulated=True and data_provenance='simulated'.")
        if snapshot.scenario_id != meta.scenario_id:
            raise ValueError(
                f"Snapshot scenario_id '{snapshot.scenario_id}' does not match dataset '{meta.scenario_id}'."
            )
        road_nodes = {seg.from_node for seg in dataset.road_segments} | {
            seg.to_node for seg in dataset.road_segments
        }
        for s in dataset.shelters:
            if s.node_id not in road_nodes:
                raise ValueError(
                    f"Shelter '{s.shelter_id}' node_id '{s.node_id}' is disconnected from road_segments."
                )
        signal_zones = {sig.zone_id for sig in snapshot.zone_signals}
        missing_signals = [z.zone_id for z in dataset.zones if z.zone_id not in signal_zones]
        if missing_signals:
            raise ValueError(
                f"Incomplete hazard information: missing explicit ZoneHazardSignal for {missing_signals}."
            )
        self._custom_scenarios[meta.scenario_id] = (dataset, snapshot)
        return meta

    @property
    def provider_id(self) -> str:
        return "synthetic-simulation-provider"

    @property
    def provider_type(self) -> ProviderType:
        return ProviderType.SYNTHETIC_SIMULATION

    @property
    def data_provenance(self) -> DataProvenance:
        return DataProvenance.SIMULATED

    @property
    def provenance_label(self) -> str:
        return "Synthetic Simulation (Hydrological Stress Model)"

    def list_scenarios(self) -> list[ScenarioMetadata]:
        return [
            ScenarioMetadata(
                scenario_id=DEFAULT_SYNTHETIC_SCENARIO_ID,
                title="Rapid Flash Flood Inundation — Brahmaputra Sector 4",
                hazard_type="flash_flood",
                region_name="Brahmaputra Sector 4",
                provider_type=self.provider_type,
                data_provenance=self.data_provenance,
                is_simulated=True,
                provenance_label=self.provenance_label,
                summary="High-intensity upstream cloudburst simulation causing embankment breaches and bridge washouts.",
            ),
            ScenarioMetadata(
                scenario_id=DEMO_CYCLONE_V3_SCENARIO_ID,
                title="Coastal Cyclone Demo V3 — Estuary & Inland Corridor",
                hazard_type="cyclone_storm_surge",
                region_name="Coastal Estuary & Inland Basin (Synthetic)",
                provider_type=self.provider_type,
                data_provenance=self.data_provenance,
                is_simulated=True,
                provenance_label=self.provenance_label,
                summary="Synthetic demonstration scenario with scheduled T+180m corridor closure and estuary bridge failure.",
            ),
            *[ds.metadata for ds, _ in self._custom_scenarios.values()],
        ]

    def load_dataset(self, scenario_id: str) -> ScenarioDataset:
        if scenario_id in self._custom_scenarios:
            return self._custom_scenarios[scenario_id][0]
        from_disk = self._try_load_from_disk(scenario_id, "scenarios")
        if from_disk:
            return from_disk

        if scenario_id != DEFAULT_SYNTHETIC_SCENARIO_ID:
            raise KeyError(f"Scenario '{scenario_id}' not found in synthetic provider catalog.")

        return ScenarioDataset(
            metadata=self.list_scenarios()[0],
            zones=[
                PopulationZone(
                    zone_id="ZONE-NORTH-SECTOR-A",
                    name="Upper Floodplain Colony",
                    centroid=GeoPoint(lat=26.18, lon=91.73),
                    total_population=5200,
                    vulnerable_population=1200,
                    critical_facilities=["District General Hospital", "Water Filtration Station #1"],
                    baseline_mobilization_minutes=20.0,
                    baseline_clearance_minutes=30.0,
                ),
                PopulationZone(
                    zone_id="ZONE-SOUTH-ISLAND-B",
                    name="Low Island Settlement",
                    centroid=GeoPoint(lat=26.14, lon=91.76),
                    total_population=3100,
                    vulnerable_population=950,
                    critical_facilities=["Primary School Shelter Support"],
                    baseline_mobilization_minutes=35.0,
                    baseline_clearance_minutes=40.0,
                ),
            ],
            road_segments=[
                RoadSegment(
                    segment_id="SEG-EMBANKMENT-ACCESS-1",
                    from_node="NODE-Z-NORTH",
                    to_node="NODE-JCT-CENTRAL",
                    distance_km=6.5,
                    base_travel_minutes=14.0,
                    capacity_vehicles_per_hour=1100,
                    status=RoadSegmentStatus.OPEN,
                ),
                RoadSegment(
                    segment_id="SEG-ISLAND-BRIDGE-2",
                    from_node="NODE-Z-SOUTH",
                    to_node="NODE-JCT-CENTRAL",
                    distance_km=4.8,
                    base_travel_minutes=12.0,
                    capacity_vehicles_per_hour=600,
                    status=RoadSegmentStatus.FLOODED,
                ),
                RoadSegment(
                    segment_id="SEG-HIGHWAY-ESCAPE-3",
                    from_node="NODE-JCT-CENTRAL",
                    to_node="NODE-SHELTER-NORTH",
                    distance_km=12.0,
                    base_travel_minutes=20.0,
                    capacity_vehicles_per_hour=2000,
                    status=RoadSegmentStatus.OPEN,
                ),
            ],
            shelters=[
                ShelterFacility(
                    shelter_id="SHLT-STADIUM-CAMPUS-01",
                    name="Guwahati Indoor Sports Stadium Complex",
                    node_id="NODE-SHELTER-NORTH",
                    location=GeoPoint(lat=26.22, lon=91.80),
                    total_capacity=15000,
                    occupied_capacity=3000,
                    available_capacity=12000,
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
        if scenario_id in self._custom_scenarios:
            _, base_snap = self._custom_scenarios[scenario_id]
            merged_blocked = sorted(
                set(base_snap.blocked_segment_ids) | set(blocked_road_segment_ids or [])
            )
            scaled_signals = [
                ZoneHazardSignal(
                    zone_id=sig.zone_id,
                    projected_arrival_minutes=round(
                        max(5.0, sig.projected_arrival_minutes / severity_multiplier), 1
                    ),
                    raw_intensity_score=min(
                        1.0, round(sig.raw_intensity_score * severity_multiplier, 2)
                    ),
                    peak_metric_label=sig.peak_metric_label,
                )
                for sig in base_snap.zone_signals
            ]
            return base_snap.model_copy(
                update={
                    "blocked_segment_ids": merged_blocked,
                    "zone_signals": scaled_signals,
                }
            )
        dataset = self.load_dataset(scenario_id)
        default_blocked = (
            []
            if scenario_id == DEMO_CYCLONE_V3_SCENARIO_ID
            else ["SEG-ISLAND-BRIDGE-2"]
        )
        overrides = list(blocked_road_segment_ids or [])
        all_blocked = sorted(set(default_blocked + overrides))

        preset_signals = (
            {
                "ZONE-COASTAL-01": (200.0, 0.85, "Wind Speed"),
                "ZONE-INLAND-02": (260.0, 0.65, "Wind Speed"),
                "ZONE-ESTUARY-03": (150.0, 0.80, "Storm Surge"),
            }
            if scenario_id == DEMO_CYCLONE_V3_SCENARIO_ID
            else {
                "ZONE-NORTH-SECTOR-A": (50.0, 0.78, "Peak Discharge 1850 m3/s"),
                "ZONE-SOUTH-ISLAND-B": (30.0, 0.96, "Overtopping Crest +2.8m above datum"),
            }
        )
        signals: list[ZoneHazardSignal] = []
        for idx, zone in enumerate(dataset.zones):
            base_arrival, base_intensity, label = preset_signals.get(
                zone.zone_id,
                (max(15.0, 60.0 - idx * 15.0), 0.75, "Synthetic Flood Simulation"),
            )
            signals.append(
                ZoneHazardSignal(
                    zone_id=zone.zone_id,
                    projected_arrival_minutes=round(max(5.0, base_arrival / severity_multiplier), 1),
                    raw_intensity_score=min(1.0, round(base_intensity * severity_multiplier, 2)),
                    peak_metric_label=label,
                )
            )

        return HazardFeedSnapshot(
            snapshot_id=f"snap-sim-{scenario_id[:12]}-{int(datetime.now(UTC).timestamp())}",
            scenario_id=scenario_id,
            provider_id=self.provider_id,
            provider_type=self.provider_type,
            data_provenance=self.data_provenance,
            is_simulated=True,
            provenance_label=self.provenance_label,
            generated_at=datetime.now(UTC),
            zone_signals=signals,
            blocked_segment_ids=all_blocked,
        )
