"""Unit tests for ENG-05 (Deterministic Livestock Evacuation & Shared Corridor Engine)."""

from __future__ import annotations

import pytest
from tts_contracts import (
    GeoPoint,
    PopulationZone,
    RoadSegment,
    RoadSegmentStatus,
    ShelterFacility,
)
from tts_engines.livestock_engine import (
    DeterministicLivestockEngine,
    LivestockAllocation,
    LivestockHerd,
)


def test_livestock_engine_human_corridor_precedence() -> None:
    engine = DeterministicLivestockEngine()

    zones = [
        PopulationZone(
            zone_id="Z1",
            name="Rural Zone 1",
            centroid=GeoPoint(lat=17.0, lon=82.0),
            total_population=500,
            vulnerable_population=50,
            critical_facilities=[],
            baseline_mobilization_minutes=10.0,
            baseline_clearance_minutes=15.0,
        )
    ]
    herds = [
        LivestockHerd(
            zone_id="Z1",
            animal_type="cattle",
            head_count=200,
        )
    ]
    roads = [
        RoadSegment(
            segment_id="CORRIDOR-HUMAN",
            from_node="Z1",
            to_node="S1",
            distance_km=10.0,
            base_travel_minutes=12.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="CORRIDOR-LIVESTOCK-ALT",
            from_node="Z1",
            to_node="S1",
            distance_km=12.0,
            base_travel_minutes=15.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        ),
    ]
    shelters = [
        ShelterFacility(
            shelter_id="S1",
            name="High Ground Sanctuary",
            node_id="NODE-S1",
            location=GeoPoint(lat=17.1, lon=82.1),
            total_capacity=1000,
            occupied_capacity=0,
            available_capacity=500,
            has_medical_support=False,
            has_backup_power=True,
        )
    ]

    # Reserve CORRIDOR-HUMAN exclusively for human traffic
    allocations, receipt = engine.allocate_livestock(
        zones=zones,
        herds=herds,
        road_segments=roads,
        shelters=shelters,
        human_evacuation_corridor_ids={"CORRIDOR-HUMAN"},
    )

    assert len(allocations) >= 1
    assert receipt.deterministic is True
    # Human corridor must NOT be assigned to livestock
    for alloc in allocations:
        assert alloc.evacuation_corridor_id != "CORRIDOR-HUMAN"
        assert alloc.priority_order == 2  # Livestock is lower priority than human (priority 1)


def test_livestock_engine_capacity_and_conservation() -> None:
    engine = DeterministicLivestockEngine()
    zones = [
        PopulationZone(
            zone_id="Z1",
            name="Rural Zone 1",
            centroid=GeoPoint(lat=17.0, lon=82.0),
            total_population=500,
            vulnerable_population=50,
            critical_facilities=[],
            baseline_mobilization_minutes=10.0,
            baseline_clearance_minutes=15.0,
        )
    ]
    herds = [
        LivestockHerd(
            zone_id="Z1",
            animal_type="sheep",
            head_count=350,
        )
    ]
    roads = [
        RoadSegment(
            segment_id="R_AGRI",
            from_node="Z1",
            to_node="S_HIGH",
            distance_km=8.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    shelters = [
        ShelterFacility(
            shelter_id="S_HIGH",
            name="Sanctuary Mound",
            node_id="NODE-S-HIGH",
            location=GeoPoint(lat=17.1, lon=82.1),
            total_capacity=200,
            occupied_capacity=0,
            available_capacity=200,
            has_medical_support=False,
            has_backup_power=False,
        )
    ]

    allocations, _ = engine.allocate_livestock(zones, herds, roads, shelters)
    # Total headcount 350, shelter capacity 200 -> 200 allocated, 150 overflow
    total_allocated = sum(a.allocated_head_count for a in allocations)
    total_unallocated = sum(a.unallocated_head_count for a in allocations)
    assert total_allocated == 200
    assert total_unallocated == 150
    assert total_allocated + total_unallocated == 350
