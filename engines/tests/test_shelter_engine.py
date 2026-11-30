"""Unit and benchmark tests for ENG-04 (Shelter Allocation Engine)."""

from tts_contracts import (
    EngineId,
    GeoPoint,
    PopulationZone,
    RouteAssessment,
    ShelterFacility,
)
from tts_engines import DeterministicShelterEngine, ShelterEngineProtocol


def _make_shelter_test_inputs() -> tuple[list[PopulationZone], list[ShelterFacility], list[RouteAssessment]]:
    zones = [
        PopulationZone(
            zone_id="ZONE-HIGH-VULN",
            name="High Vulnerability Village",
            centroid=GeoPoint(lat=26.0, lon=91.0),
            total_population=1200,
            vulnerable_population=600,
            critical_facilities=[],
            baseline_mobilization_minutes=20.0,
            baseline_clearance_minutes=30.0,
        ),
        PopulationZone(
            zone_id="ZONE-LOW-VULN",
            name="Low Vulnerability Town",
            centroid=GeoPoint(lat=26.1, lon=91.1),
            total_population=2000,
            vulnerable_population=200,
            critical_facilities=[],
            baseline_mobilization_minutes=15.0,
            baseline_clearance_minutes=20.0,
        ),
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-PRIMARY",
            name="Primary Safe Facility",
            node_id="NODE-SHLT-1",
            location=GeoPoint(lat=26.2, lon=91.2),
            total_capacity=2500,
            occupied_capacity=500,
            available_capacity=2000,
            has_medical_support=True,
            has_backup_power=True,
        )
    ]

    routes = [
        RouteAssessment(
            route_id="RTE-HV-SHLT",
            zone_id="ZONE-HIGH-VULN",
            destination_shelter_id="SHLT-PRIMARY",
            segment_ids=["SEG-1"],
            total_distance_km=10.0,
            estimated_transit_minutes=20.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="eng-02-test-receipt",
        ),
        RouteAssessment(
            route_id="RTE-LV-SHLT",
            zone_id="ZONE-LOW-VULN",
            destination_shelter_id="SHLT-PRIMARY",
            segment_ids=["SEG-2"],
            total_distance_km=15.0,
            estimated_transit_minutes=25.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="eng-02-test-receipt",
        ),
    ]
    return zones, shelters, routes


def test_shelter_engine_protocol_and_capacity_conservation() -> None:
    engine = DeterministicShelterEngine()
    assert isinstance(engine, ShelterEngineProtocol)

    zones, shelters, routes = _make_shelter_test_inputs()
    allocations, receipt = engine.allocate_shelters(zones, shelters, routes)

    assert len(allocations) >= 2
    assert receipt.engine_id == EngineId.SHELTER_ENGINE
    assert receipt.deterministic is True

    # Capacity constraint check: total assigned across both zones <= shelter available capacity (2000)
    total_assigned = sum(a.assigned_population for a in allocations if a.shelter_id == "SHLT-PRIMARY")
    assert total_assigned <= shelters[0].available_capacity

    # High vulnerability zone was served first (1200 pop absorbed entirely)
    alloc_hv = next(a for a in allocations if a.zone_id == "ZONE-HIGH-VULN")
    assert alloc_hv.assigned_population == 1200
    assert alloc_hv.unassigned_overflow == 0

    # Low vulnerability zone had 2000 pop, but shelter only had 800 slots left
    alloc_lv = next(a for a in allocations if a.zone_id == "ZONE-LOW-VULN")
    assert alloc_lv.assigned_population == 800
    assert alloc_lv.unassigned_overflow == 1200  # Explicit unassigned deficit reported


def test_shelter_engine_zero_capacity_fallback() -> None:
    engine = DeterministicShelterEngine()
    zones, shelters, routes = _make_shelter_test_inputs()

    # Set shelter available capacity to 0
    shelters[0].available_capacity = 0
    allocations, _ = engine.allocate_shelters(zones, shelters, routes)

    for alloc in allocations:
        assert alloc.assigned_population == 0
        assert alloc.unassigned_overflow > 0
