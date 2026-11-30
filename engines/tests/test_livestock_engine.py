"""Unit tests for Experimental Livestock Allocation Module."""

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


def test_livestock_engine_missing_road_data_fails_closed() -> None:
    """Missing animal compatibility or unverified roads must produce unresolved results."""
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
    # Road without verified animal width or gradient
    roads = [
        RoadSegment(
            segment_id="R_UNVERIFIED",
            from_node="Z1",
            to_node="S1",
            distance_km=10.0,
            base_travel_minutes=12.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    shelters = [
        ShelterFacility(
            shelter_id="S1",
            name="Generic Human Shelter",
            node_id="NODE-S1",
            location=GeoPoint(lat=17.1, lon=82.1),
            total_capacity=1000,
            occupied_capacity=0,
            available_capacity=500,
            has_medical_support=False,
            has_backup_power=True,
        )
    ]

    allocations, receipt = engine.allocate_livestock(zones, herds, roads, shelters)
    # Fails closed: 0 allocated, 200 unresolved overflow
    assert len(allocations) == 1
    assert allocations[0].destination_facility_id == "UNRESOLVED_OVERFLOW"
    assert allocations[0].allocated_head_count == 0
    assert allocations[0].unallocated_head_count == 200
    assert receipt.deterministic is True


def test_livestock_engine_verified_animal_facility_allocation() -> None:
    """When verified animal width and designated shelter facility are provided, allocates up to capacity."""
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
    road = RoadSegment(
        segment_id="ANIMAL_CORRIDOR_01",
        from_node="Z1",
        to_node="SHLT_ANIMAL_01",
        distance_km=8.0,
        base_travel_minutes=10.0,
        capacity_vehicles_per_hour=1000,
        status=RoadSegmentStatus.OPEN,
    )

    shelter = ShelterFacility(
        shelter_id="SHLT_ANIMAL_01",
        name="Sanctuary Mound",
        node_id="NODE-S-HIGH",
        location=GeoPoint(lat=17.1, lon=82.1),
        total_capacity=200,
        occupied_capacity=0,
        available_capacity=200,
        has_medical_support=False,
        has_backup_power=False,
    )

    allocations, _ = engine.allocate_livestock(zones, herds, [road], [shelter])
    total_allocated = sum(a.allocated_head_count for a in allocations)
    total_unallocated = sum(a.unallocated_head_count for a in allocations)
    assert total_allocated == 200
    assert total_unallocated == 150
    assert total_allocated + total_unallocated == 350
