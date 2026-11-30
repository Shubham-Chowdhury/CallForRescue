"""Reproducible scenario dataset generation script for Time-to-Safety V3.0 (ENG-101).

Generates curated benchmark datasets in data/historical/ and data/scenarios/
conforming strictly to ScenarioDataset Pydantic contracts and DataProvenance rules.
"""

from __future__ import annotations

import json
from pathlib import Path

from tts_contracts import (
    DataProvenance,
    GeoPoint,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    ScenarioDataset,
    ScenarioMetadata,
    ShelterFacility,
)


def create_coastal_cyclone_dataset() -> ScenarioDataset:
    """Calibrated regional surge simulation scenario in Subansiri Coastal Basin."""
    metadata = ScenarioMetadata(
        scenario_id="coastal-cyclone-hist-01",
        title="Cyclone Storm Surge Benchmark — Subansiri Coastal Basin",
        hazard_type="coastal_surge",
        region_name="Subansiri Coastal Basin",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Calibrated Regional Simulation (Subansiri Estuary Benchmark)",
        summary="Synthetic storm surge benchmark scenario calibrated against Brahmaputra-Subansiri regional topography for algorithm stress-testing.",
    )

    zones = [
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
    ]

    road_segments = [
        RoadSegment(
            segment_id="SEG-COASTAL-LINK-1",
            from_node="ZONE-COASTAL-01",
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
            from_node="ZONE-INLAND-02",
            to_node="NODE-JCT-1",
            distance_km=11.0,
            base_travel_minutes=25.0,
            capacity_vehicles_per_hour=750,
            status=RoadSegmentStatus.CONGESTED,
        ),
        RoadSegment(
            segment_id="SEG-DIRECT-ESCAPE-4",
            from_node="ZONE-INLAND-02",
            to_node="NODE-SHLT-1",
            distance_km=21.0,
            base_travel_minutes=38.0,
            capacity_vehicles_per_hour=1100,
            status=RoadSegmentStatus.OPEN,
        ),
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-HIGH-GROUND-01",
            name="Subansiri District Polytech Relief Center",
            node_id="NODE-SHLT-1",
            location=GeoPoint(lat=27.60, lon=95.02),
            total_capacity=15000,
            occupied_capacity=2000,
            available_capacity=13000,
            has_medical_support=True,
            has_backup_power=True,
        )
    ]

    return ScenarioDataset(
        metadata=metadata,
        zones=zones,
        road_segments=road_segments,
        shelters=shelters,
    )


def create_flash_flood_dataset() -> ScenarioDataset:
    """Synthetic rapid flash flood simulation in Brahmaputra Sector 4."""
    metadata = ScenarioMetadata(
        scenario_id="flash-flood-sim-02",
        title="Rapid Flash Flood Inundation — Brahmaputra Sector 4",
        hazard_type="flash_flood",
        region_name="Brahmaputra Sector 4",
        provider_type=ProviderType.SYNTHETIC_SIMULATION,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Synthetic Simulation (Hydrological Stress Model)",
        summary="High-intensity upstream cloudburst simulation causing embankment breaches and bridge washouts.",
    )

    zones = [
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
    ]

    road_segments = [
        RoadSegment(
            segment_id="SEG-EMBANKMENT-ACCESS-1",
            from_node="ZONE-NORTH-SECTOR-A",
            to_node="NODE-JCT-CENTRAL",
            distance_km=6.5,
            base_travel_minutes=14.0,
            capacity_vehicles_per_hour=1100,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="SEG-ISLAND-BRIDGE-2",
            from_node="ZONE-SOUTH-ISLAND-B",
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
    ]

    shelters = [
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
    ]

    return ScenarioDataset(
        metadata=metadata,
        zones=zones,
        road_segments=road_segments,
        shelters=shelters,
    )


def main() -> None:
    data_dir = Path(__file__).resolve().parent
    hist_dir = data_dir / "historical"
    scen_dir = data_dir / "scenarios"

    hist_dir.mkdir(parents=True, exist_ok=True)
    scen_dir.mkdir(parents=True, exist_ok=True)

    ds_hist = create_coastal_cyclone_dataset()
    hist_file = hist_dir / f"{ds_hist.metadata.scenario_id}.json"
    with hist_file.open("w", encoding="utf-8") as f:
        json.dump(ds_hist.model_dump(mode="json"), f, indent=2)
    print(f"Generated {hist_file}")

    ds_scen = create_flash_flood_dataset()
    scen_file = scen_dir / f"{ds_scen.metadata.scenario_id}.json"
    with scen_file.open("w", encoding="utf-8") as f:
        json.dump(ds_scen.model_dump(mode="json"), f, indent=2)
    print(f"Generated {scen_file}")


if __name__ == "__main__":
    main()
