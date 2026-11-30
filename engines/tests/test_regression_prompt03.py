"""12 Mandatory Regression and Integrity Tests for Time-to-Safety V3.0 (Prompt 03).

Covers:
1. Shortest closes -> longer alternative selected.
2. Fast parallel closes -> slower parallel selected.
3. Congestion exceeds closure deadline -> route marked infeasible.
4. Adapter forwards closure schedules.
5. Shelter reachable but evacuation exceeds hazard arrival -> zero allocation.
6. Zone allocated to multiple shelters when primary is filled.
7. Isolated zone preserved with unresolved population.
8. Population conservation identity across all zones.
9. Population change alters routing digest.
10. Prep duration change alters routing digest.
11. Repeated deterministic execution yields identical digests.
12. Input permutation consistency (independent of zone input ordering).
"""

from __future__ import annotations

import copy
from datetime import datetime, timezone
import pytest

from tts_contracts import (
    DataProvenance,
    EngineCalculationReceipt,
    GeoPoint,
    HazardFeedSnapshot,
    HazardImpactResult,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    RouteAssessment,
    ScenarioDataset,
    ScenarioMetadata,
    ShelterAllocation,
    ShelterFacility,
    ZoneHazardSignal,
)
from tts_engines.hazard_engine import DeterministicHazardEngine
from tts_engines.routing_engine import DeterministicRoutingEngine
from tts_engines.shelter_engine import DeterministicShelterEngine
from tts_engines.tts_engine import DeterministicTTSEngine
from backend.app.engine_adapters.adapter import EngineAdapter
from engines.tests.test_benchmarks import (
    evaluate_allocation_plan,
    run_conventional_baseline,
    run_time_to_safety_v3,
)


@pytest.fixture
def base_zones() -> list[PopulationZone]:
    return [
        PopulationZone(
            zone_id="Z1",
            name="Zone 1",
            centroid=GeoPoint(lat=17.0, lon=82.0),
            total_population=1000,
            vulnerable_population=100,
            critical_facilities=[],
            baseline_mobilization_minutes=5.0,
            baseline_clearance_minutes=5.0,
        ),
        PopulationZone(
            zone_id="Z2",
            name="Zone 2",
            centroid=GeoPoint(lat=17.1, lon=82.1),
            total_population=500,
            vulnerable_population=50,
            critical_facilities=[],
            baseline_mobilization_minutes=5.0,
            baseline_clearance_minutes=5.0,
        ),
    ]


@pytest.fixture
def base_shelters() -> list[ShelterFacility]:
    return [
        ShelterFacility(
            shelter_id="S1",
            name="North Safe Hub",
            node_id="NODE-S1",
            location=GeoPoint(lat=17.2, lon=82.2),
            total_capacity=1200,
            occupied_capacity=0,
            available_capacity=1200,
            has_medical_support=True,
            has_backup_power=True,
        ),
        ShelterFacility(
            shelter_id="S2",
            name="East Safe Hub",
            node_id="NODE-S2",
            location=GeoPoint(lat=17.3, lon=82.3),
            total_capacity=800,
            occupied_capacity=0,
            available_capacity=800,
            has_medical_support=False,
            has_backup_power=True,
        ),
    ]


# Test 1: Shortest closes -> longer alternative selected
def test_shortest_closes_longer_alternative_selected(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    roads = [
        RoadSegment(
            segment_id="R_SHORT",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="R_LONG_1",
            from_node="Z1",
            to_node="NODE-INTER",
            distance_km=15.0,
            base_travel_minutes=15.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="R_LONG_2",
            from_node="NODE-INTER",
            to_node="NODE-S1",
            distance_km=15.0,
            base_travel_minutes=15.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
    ]

    # Without closure, R_SHORT is picked
    routes_open, _ = engine.compute_routes([base_zones[0]], roads, [base_shelters[0]], [])
    avail_open = [r for r in routes_open if r.is_available]
    assert len(avail_open) >= 1
    assert "R_SHORT" in avail_open[0].segment_ids

    # With closure at T=12 min (departure 10 min + travel 10 min = 20 min > 12 min)
    closures = {"R_SHORT": 12.0}
    routes_closed, _ = engine.compute_routes(
        [base_zones[0]], roads, [base_shelters[0]], [], segment_closure_times=closures
    )
    avail_closed = [r for r in routes_closed if r.is_available]
    assert len(avail_closed) >= 1
    assert "R_SHORT" not in avail_closed[0].segment_ids
    assert "R_LONG_1" in avail_closed[0].segment_ids
    assert "R_LONG_2" in avail_closed[0].segment_ids


# Test 2: Fast parallel closes -> slower parallel selected
def test_fast_parallel_closes_slower_parallel_selected(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    roads = [
        RoadSegment(
            segment_id="R_FAST",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=8.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="R_SLOW",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=12.0,
            base_travel_minutes=18.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        ),
    ]
    # Fast road closes at T=10 min. Departure 10 min + 8 min transit = 18 min > 10 min.
    closures = {"R_FAST": 10.0}
    routes, _ = engine.compute_routes(
        [base_zones[0]], roads, [base_shelters[0]], [], segment_closure_times=closures
    )
    avail = [r for r in routes if r.is_available]
    assert len(avail) >= 1
    assert "R_SLOW" in avail[0].segment_ids


# Test 3: Congestion exceeds closure deadline
def test_congestion_exceeds_closure_deadline(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    zone_large = copy.deepcopy(base_zones[0])
    zone_large.total_population = 50000

    roads = [
        RoadSegment(
            segment_id="R_BOTTLENECK",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=100,  # low capacity -> high congestion
            status=RoadSegmentStatus.OPEN,
        )
    ]
    # Closure at T=30. Congestion pushes arrival far beyond 30 min.
    closures = {"R_BOTTLENECK": 30.0}
    routes, _ = engine.compute_routes(
        [zone_large], roads, [base_shelters[0]], [], segment_closure_times=closures
    )
    avail = [r for r in routes if r.is_available]
    assert len(avail) == 0


# Test 4: Adapter forwards closure schedules
def test_adapter_forwards_closure_schedules(base_zones, base_shelters):
    adapter = EngineAdapter()
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    dataset = ScenarioDataset(
        metadata=ScenarioMetadata(
            scenario_id="SCEN-ADAPTER",
            title="Adapter Test",
            region_name="Coastal Testing Zone",
            hazard_type="CYCLONE",
            provider_type=ProviderType.HISTORICAL_REPLAY,
            data_provenance=DataProvenance.HISTORICAL_REPLAY,
            provenance_label="Synthetic Benchmark",
            is_simulated=True,
            summary="Adapter schedule test",
        ),
        zones=[base_zones[0]],
        road_segments=roads,
        shelters=[base_shelters[0]],
    )
    closures = {"R1": 2.0}  # Closes before departure
    routes, receipt = adapter.run_routing_engine(
        dataset=dataset,
        blocked_segment_ids=[],
        segment_closure_times=closures,
    )
    avail = [r for r in routes if r.is_available]
    assert len(avail) == 0
    assert receipt.deterministic is True


# Test 5: Shelter reachable but evacuation exceeds hazard arrival -> zero allocation
def test_shelter_reachable_but_evacuation_exceeds_hazard_arrival(base_zones, base_shelters):
    routing_engine = DeterministicRoutingEngine()
    shelter_engine = DeterministicShelterEngine()

    roads = [
        RoadSegment(
            segment_id="R_CLEAR",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=100.0,
            base_travel_minutes=80.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    routes, _ = routing_engine.compute_routes([base_zones[0]], roads, [base_shelters[0]], [])

    # Hazard hits at T=40 minutes. Evacuation takes >80 minutes.
    snap = HazardFeedSnapshot(
        snapshot_id="SNAP-TEST",
        scenario_id="SCEN-01",
        provider_id="test",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.HISTORICAL_REPLAY,
        is_simulated=True,
        provenance_label="Synthetic Test",
        generated_at=datetime.now(timezone.utc),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="Z1",
                projected_arrival_minutes=40.0,
                raw_intensity_score=0.8,
                peak_metric_label="Peak Gusts",
            )
        ],
    )
    hazard_engine = DeterministicHazardEngine()
    hazard_impacts, _ = hazard_engine.evaluate_impacts([base_zones[0]], snap)

    allocations, _ = shelter_engine.allocate_shelters(
        zones=[base_zones[0]],
        shelters=[base_shelters[0]],
        routes=routes,
        hazard_impacts=hazard_impacts,
    )
    # Zone 1 should receive 0 positive allocation because TTS > Hazard deadline!
    s1_alloc = [a for a in allocations if a.shelter_id == "S1"]
    assert len(s1_alloc) == 1
    assert s1_alloc[0].assigned_population == 0
    assert s1_alloc[0].unassigned_overflow == 1000


# Test 6: Zone allocated to multiple shelters when primary is filled
def test_zone_allocated_to_multiple_shelters(base_zones, base_shelters):
    shelter_engine = DeterministicShelterEngine()
    s1 = copy.deepcopy(base_shelters[0])
    s1.available_capacity = 600
    s2 = copy.deepcopy(base_shelters[1])
    s2.available_capacity = 800

    routes = [
        RouteAssessment(
            route_id="RTE-Z1-S1",
            zone_id="Z1",
            destination_shelter_id="S1",
            segment_ids=["R1"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="calc_ref_01",
        ),
        RouteAssessment(
            route_id="RTE-Z1-S2",
            zone_id="Z1",
            destination_shelter_id="S2",
            segment_ids=["R2"],
            total_distance_km=8.0,
            estimated_transit_minutes=15.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="calc_ref_02",
        ),
    ]
    hazard_impacts = [
        HazardImpactResult(
            zone_id="Z1",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MEDIUM",
            calculation_ref="test-hz-z1",
        )
    ]
    allocs, _ = shelter_engine.allocate_shelters(
        zones=[base_zones[0]], shelters=[s1, s2], routes=routes, hazard_impacts=hazard_impacts
    )
    assigned_s1 = sum(a.assigned_population for a in allocs if a.shelter_id == "S1")
    assigned_s2 = sum(a.assigned_population for a in allocs if a.shelter_id == "S2")
    assert assigned_s1 == 600
    assert assigned_s2 == 400
    assert assigned_s1 + assigned_s2 == 1000


# Test 7: Isolated zone preserved with unresolved population
def test_isolated_zone_preserved_with_unresolved_population(base_zones, base_shelters):
    shelter_engine = DeterministicShelterEngine()
    routes = [
        RouteAssessment(
            route_id="RTE-Z1-S1",
            zone_id="Z1",
            destination_shelter_id="S1",
            segment_ids=["R_BLOCKED"],
            total_distance_km=10.0,
            estimated_transit_minutes=15.0,
            congestion_factor=1.0,
            is_available=False,
            blocked_segments=["R_BLOCKED"],
            calculation_ref="calc_ref_isolated",
        )
    ]
    allocs, _ = shelter_engine.allocate_shelters(
        zones=[base_zones[0]], shelters=base_shelters, routes=routes
    )
    assert len(allocs) == 1
    assert allocs[0].assigned_population == 0
    assert allocs[0].unassigned_overflow == 1000


# Test 8: Population conservation identity across all zones
def test_population_conservation_identity(base_zones, base_shelters):
    shelter_engine = DeterministicShelterEngine()
    routes = [
        RouteAssessment(
            route_id="RTE-Z1-S1",
            zone_id="Z1",
            destination_shelter_id="S1",
            segment_ids=["R1"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="calc_ref_z1",
        ),
        RouteAssessment(
            route_id="RTE-Z2-S1",
            zone_id="Z2",
            destination_shelter_id="S1",
            segment_ids=["R2"],
            total_distance_km=10.0,
            estimated_transit_minutes=20.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="calc_ref_z2",
        ),
    ]
    allocs, _ = shelter_engine.allocate_shelters(
        zones=base_zones, shelters=base_shelters, routes=routes
    )
    for z in base_zones:
        zone_allocs = [a for a in allocs if a.zone_id == z.zone_id]
        total_accounted = sum(a.assigned_population + a.unassigned_overflow for a in zone_allocs)
        assert total_accounted == z.total_population


# Test 9: Population change alters routing digest
def test_population_change_alters_routing_digest(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    _, r1 = engine.compute_routes([base_zones[0]], roads, [base_shelters[0]], [])

    z_mod = copy.deepcopy(base_zones[0])
    z_mod.total_population = 9999
    _, r2 = engine.compute_routes([z_mod], roads, [base_shelters[0]], [])

    assert r1.input_digest != r2.input_digest


# Test 10: Prep duration change alters routing digest
def test_prep_duration_change_alters_routing_digest(base_zones, base_shelters):
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    z1 = copy.deepcopy(base_zones[0])
    z1.baseline_mobilization_minutes = 5.0
    z2 = copy.deepcopy(base_zones[0])
    z2.baseline_mobilization_minutes = 25.0

    engine = DeterministicRoutingEngine()
    _, r1 = engine.compute_routes([z1], roads, [base_shelters[0]], [])
    _, r2 = engine.compute_routes([z2], roads, [base_shelters[0]], [])

    assert r1.input_digest != r2.input_digest


# Test 11: Repeated deterministic execution yields identical digests
def test_repeated_deterministic_execution(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]
    routes1, r1 = engine.compute_routes(base_zones, roads, base_shelters, [])
    routes2, r2 = engine.compute_routes(base_zones, roads, base_shelters, [])

    assert r1.input_digest == r2.input_digest
    assert [r.segment_ids for r in routes1] == [r.segment_ids for r in routes2]


# Test 12: Input permutation consistency
def test_input_permutation_consistency(base_zones, base_shelters):
    engine = DeterministicRoutingEngine()
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="R2",
            from_node="Z2",
            to_node="NODE-S2",
            distance_km=12.0,
            base_travel_minutes=12.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
    ]
    routes_orig, _ = engine.compute_routes(base_zones, roads, base_shelters, [])
    permuted_zones = [base_zones[1], base_zones[0]]
    routes_perm, _ = engine.compute_routes(permuted_zones, roads, base_shelters, [])

    orig_map = {r.zone_id: r.segment_ids for r in routes_orig if r.is_available}
    perm_map = {r.zone_id: r.segment_ids for r in routes_perm if r.is_available}
    assert orig_map == perm_map


# Benchmark verification test
def test_benchmark_suite(base_zones, base_shelters):
    roads = [
        RoadSegment(
            segment_id="R1",
            from_node="Z1",
            to_node="NODE-S1",
            distance_km=10.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="R2",
            from_node="Z2",
            to_node="NODE-S2",
            distance_km=15.0,
            base_travel_minutes=15.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        ),
    ]
    snap = HazardFeedSnapshot(
        snapshot_id="SNAP-BENCH",
        scenario_id="SCEN-01",
        provider_id="test",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.HISTORICAL_REPLAY,
        is_simulated=True,
        provenance_label="Synthetic Benchmark",
        generated_at=datetime.now(timezone.utc),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="Z1",
                projected_arrival_minutes=60.0,
                raw_intensity_score=0.7,
                peak_metric_label="Wind Speed",
            ),
            ZoneHazardSignal(
                zone_id="Z2",
                projected_arrival_minutes=60.0,
                raw_intensity_score=0.7,
                peak_metric_label="Wind Speed",
            ),
        ],
    )
    # R1 closes early at T=8 min (departure at 10 min, so baseline route gets blocked by closure)
    closures = {"R1": 8.0}

    base_routes, base_allocs, base_lat = run_conventional_baseline(base_zones, roads, base_shelters, snap, closures)
    v3_routes, v3_allocs, v3_lat = run_time_to_safety_v3(base_zones, roads, base_shelters, snap, closures)

    base_metrics = evaluate_allocation_plan(base_zones, roads, base_shelters, base_routes, base_allocs, snap, closures)
    v3_metrics = evaluate_allocation_plan(base_zones, roads, base_shelters, v3_routes, v3_allocs, snap, closures)

    # Conventional baseline has road closure violations because it ignores temporal closure schedules
    assert base_metrics["road_closure_violations"] > 0
    # Time-to-Safety V3 strictly enforces temporal feasibility, yielding 0 road closure violations
    assert v3_metrics["road_closure_violations"] == 0
    assert v3_metrics["hazard_deadline_violations"] == 0
    assert v3_metrics["shelter_capacity_violations"] == 0
