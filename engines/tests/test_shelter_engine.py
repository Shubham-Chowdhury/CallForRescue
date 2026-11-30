"""Unit and benchmark tests for ENG-04 (Global Shelter Allocation Engine)."""

from tts_contracts import (
    EngineId,
    GeoPoint,
    HazardImpactResult,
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
    hazard_impacts = [
        HazardImpactResult(
            zone_id="ZONE-HIGH-VULN",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.8,
            impact_level="HIGH",
            calculation_ref="test-hz-hv",
        ),
        HazardImpactResult(
            zone_id="ZONE-LOW-VULN",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.3,
            impact_level="LOW",
            calculation_ref="test-hz-lv",
        ),
    ]
    allocations, receipt = engine.allocate_shelters(
        zones, shelters, routes, hazard_impacts=hazard_impacts
    )

    assert len(allocations) >= 2
    assert receipt.engine_id == EngineId.SHELTER_ENGINE
    assert receipt.deterministic is True

    # Total assigned across both zones <= shelter available capacity (2000)
    total_assigned = sum(a.assigned_population for a in allocations if a.shelter_id == "SHLT-PRIMARY")
    assert total_assigned <= shelters[0].available_capacity

    # High vulnerability zone was prioritized (1200 pop absorbed entirely)
    alloc_hv = next(a for a in allocations if a.zone_id == "ZONE-HIGH-VULN")
    assert alloc_hv.assigned_population == 1200
    assert alloc_hv.unassigned_overflow == 0

    # Low vulnerability zone had 2000 pop, but shelter only had 800 slots left
    alloc_lv = next(a for a in allocations if a.zone_id == "ZONE-LOW-VULN")
    assert alloc_lv.assigned_population == 800
    assert alloc_lv.unassigned_overflow == 1200


def test_two_zone_two_shelter_global_optimization_counterexample() -> None:
    """Proves global min-cost max-flow avoids greedy deadlock: evacuates 200 instead of 100."""
    engine = DeterministicShelterEngine()

    # Zone 1 can reach Shelter A and Shelter B
    # Zone 2 can ONLY reach Shelter A
    # Greedy (if Zone 1 runs first) fills Shelter A, leaving Zone 2 with 0 (total 100).
    # Global optimization places Zone 2 in A and Zone 1 in B (total 200).
    zones = [
        PopulationZone(
            zone_id="ZONE-FLEXIBLE-1",
            name="Flexible Zone",
            centroid=GeoPoint(lat=26.0, lon=91.0),
            total_population=100,
            vulnerable_population=10,
            baseline_mobilization_minutes=10.0,
            baseline_clearance_minutes=10.0,
        ),
        PopulationZone(
            zone_id="ZONE-CONSTRAINED-2",
            name="Constrained Zone",
            centroid=GeoPoint(lat=26.1, lon=91.1),
            total_population=100,
            vulnerable_population=10,
            baseline_mobilization_minutes=10.0,
            baseline_clearance_minutes=10.0,
        ),
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-A",
            name="Shelter A",
            node_id="NODE-A",
            location=GeoPoint(lat=26.2, lon=91.2),
            total_capacity=100,
            occupied_capacity=0,
            available_capacity=100,
        ),
        ShelterFacility(
            shelter_id="SHLT-B",
            name="Shelter B",
            node_id="NODE-B",
            location=GeoPoint(lat=26.3, lon=91.3),
            total_capacity=100,
            occupied_capacity=0,
            available_capacity=100,
        ),
    ]

    # Zone 1 has routes to A (shorter) and B (longer)
    # Zone 2 only has route to A
    routes = [
        RouteAssessment(
            route_id="RTE-Z1-A",
            zone_id="ZONE-FLEXIBLE-1",
            destination_shelter_id="SHLT-A",
            segment_ids=["SEG-1"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            calculation_ref="dummy-ref",
        ),
        RouteAssessment(
            route_id="RTE-Z1-B",
            zone_id="ZONE-FLEXIBLE-1",
            destination_shelter_id="SHLT-B",
            segment_ids=["SEG-2"],
            total_distance_km=15.0,
            estimated_transit_minutes=25.0,
            congestion_factor=1.0,
            is_available=True,
            calculation_ref="dummy-ref",
        ),
        RouteAssessment(
            route_id="RTE-Z2-A",
            zone_id="ZONE-CONSTRAINED-2",
            destination_shelter_id="SHLT-A",
            segment_ids=["SEG-3"],
            total_distance_km=8.0,
            estimated_transit_minutes=15.0,
            congestion_factor=1.0,
            is_available=True,
            calculation_ref="dummy-ref",
        ),
    ]

    hazard_impacts = [
        HazardImpactResult(
            zone_id="ZONE-FLEXIBLE-1",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MEDIUM",
            calculation_ref="test-hz-1",
        ),
        HazardImpactResult(
            zone_id="ZONE-CONSTRAINED-2",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MEDIUM",
            calculation_ref="test-hz-2",
        ),
    ]
    allocations, _ = engine.allocate_shelters(
        zones, shelters, routes, hazard_impacts=hazard_impacts
    )

    total_evacuated = sum(a.assigned_population for a in allocations)
    # Global optimization MUST achieve 200, strictly beating greedy 100
    assert total_evacuated == 200

    # Zone 1 is placed in Shelter B, Zone 2 is placed in Shelter A
    z1_alloc = next(a for a in allocations if a.zone_id == "ZONE-FLEXIBLE-1")
    z2_alloc = next(a for a in allocations if a.zone_id == "ZONE-CONSTRAINED-2")
    assert z1_alloc.shelter_id == "SHLT-B"
    assert z1_alloc.assigned_population == 100
    assert z2_alloc.shelter_id == "SHLT-A"
    assert z2_alloc.assigned_population == 100


def test_unreachable_shelter_allocation_strictly_prohibited() -> None:
    """Regression test for Fix P0: Flooded island with blocked bridge cannot receive positive allocation."""
    engine = DeterministicShelterEngine()

    zones = [
        PopulationZone(
            zone_id="ZONE-SOUTH-ISLAND-B",
            name="Low Island Settlement",
            centroid=GeoPoint(lat=26.14, lon=91.76),
            total_population=3100,
            vulnerable_population=950,
            baseline_mobilization_minutes=35.0,
            baseline_clearance_minutes=40.0,
        )
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-STADIUM-CAMPUS-01",
            name="Stadium Shelter",
            node_id="NODE-SHELTER",
            location=GeoPoint(lat=26.22, lon=91.80),
            total_capacity=10000,
            occupied_capacity=0,
            available_capacity=10000,
        )
    ]

    # Route is NOT available due to flooded bridge
    routes = [
        RouteAssessment(
            route_id="RTE-ISLAND-STADIUM",
            zone_id="ZONE-SOUTH-ISLAND-B",
            destination_shelter_id="SHLT-STADIUM-CAMPUS-01",
            segment_ids=["SEG-ISLAND-BRIDGE-2"],
            total_distance_km=15.0,
            estimated_transit_minutes=30.0,
            congestion_factor=1.0,
            is_available=False,
            blocked_segments=["SEG-ISLAND-BRIDGE-2"],
            calculation_ref="dummy-ref",
        )
    ]

    hazard_impacts = [
        HazardImpactResult(
            zone_id="ZONE-SOUTH-ISLAND-B",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.8,
            impact_level="HIGH",
            calculation_ref="test-hz-island",
        )
    ]
    allocations, _ = engine.allocate_shelters(
        zones, shelters, routes, hazard_impacts=hazard_impacts
    )

    # Positive assignment through blocked bridge is STRICTLY 0
    assigned_count = sum(a.assigned_population for a in allocations if a.zone_id == "ZONE-SOUTH-ISLAND-B")
    assert assigned_count == 0
    # The entire population remains unassigned
    for a in allocations:
        if a.zone_id == "ZONE-SOUTH-ISLAND-B":
            assert a.unassigned_overflow == 3100
            assert a.assigned_population == 0


def test_shelter_engine_digest_changes_on_material_input() -> None:
    """Tests calculation receipt digest sensitivity."""
    engine = DeterministicShelterEngine()
    zones, shelters, routes = _make_shelter_test_inputs()

    _, receipt_base = engine.allocate_shelters(zones, shelters, routes)

    # Modify available capacity
    shelters_mod = [s.model_copy(update={"available_capacity": 500}) for s in shelters]
    _, receipt_mod = engine.allocate_shelters(zones, shelters_mod, routes)

    assert receipt_base.input_digest != receipt_mod.input_digest
    assert receipt_base.engine_run_id != receipt_mod.engine_run_id
