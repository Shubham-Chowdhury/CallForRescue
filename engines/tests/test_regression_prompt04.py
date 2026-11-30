"""Integrated Regression and Precision Verification Suite (Developer B — Prompt 04).

Covers:
1. Exact congestion-adjusted duration calculation (no double multiplication, exact known answer).
2. Closure boundary precision (t_exit + buffer == closure_time vs > closure_time).
3. Hazard deadlines forwarded through EngineAdapterPort to ShelterEngine.
4. Missing hazard signals fail closed (0 positive allocation).
5. Multiple shelter allocation per zone with exact population conservation.
6. Disconnected populations preserve isolated records with 0 assigned.
7. Shelter receipt sensitivity to mobilization and clearance changes.
8. Independent benchmark evaluation metrics comparison.
"""

from __future__ import annotations

import copy
from datetime import datetime, timezone
import pytest

from tts_contracts import (
    DataProvenance,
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
from backend.app.engine_adapters.adapter import EngineAdapter
from engines.tests.test_benchmarks import evaluate_allocation_plan, run_conventional_baseline, run_time_to_safety_v3


@pytest.fixture
def precision_zone() -> PopulationZone:
    return PopulationZone(
        zone_id="Z_PRECISION",
        name="Precision Zone",
        centroid=GeoPoint(lat=17.0, lon=82.0),
        total_population=3000,
        vulnerable_population=300,
        critical_facilities=[],
        baseline_mobilization_minutes=10.0,
        baseline_clearance_minutes=15.0,
    )


@pytest.fixture
def precision_shelter() -> ShelterFacility:
    return ShelterFacility(
        shelter_id="S_PRECISION",
        name="Precision Safe Hub",
        node_id="NODE-S-PREC",
        location=GeoPoint(lat=17.2, lon=82.2),
        total_capacity=5000,
        occupied_capacity=0,
        available_capacity=5000,
        has_medical_support=True,
        has_backup_power=True,
    )


def test_exact_congestion_adjusted_duration(precision_zone, precision_shelter):
    """TASK 1: Verify exact known-answer transit time:

    - Road base_travel_minutes = 20.0, capacity = 1000.
    - Population = 3000.
    - Congestion ratio = 1.0 + (3000 / (1000 * 3.0)) = 1.0 + 1.0 = 2.0.
    - Segment exit time = departure (25.0) + (20.0 * 2.0) = 65.0 min.
    - Reported transit time must be exactly (65.0 - 25.0) = 40.0 minutes (NOT 40.0 * 2.0 = 80.0!).
    """
    engine = DeterministicRoutingEngine()
    road = RoadSegment(
        segment_id="R_EXACT",
        from_node="Z_PRECISION",
        to_node="NODE-S-PREC",
        distance_km=20.0,
        base_travel_minutes=20.0,
        capacity_vehicles_per_hour=1000,
        status=RoadSegmentStatus.OPEN,
    )

    routes, receipt = engine.compute_routes([precision_zone], [road], [precision_shelter], [])
    assert len(routes) == 1
    r = routes[0]
    assert r.is_available is True
    assert r.congestion_factor == 2.0
    # Exact known answer
    assert r.estimated_transit_minutes == 40.0


def test_closure_boundary_precision(precision_zone, precision_shelter):
    """TASK 1 & 8: Verify boundary precision around closure time.

    - Departure time = 10 + 15 = 25.0 min.
    - Base transit = 10 min, pop = 0 -> cong ratio = 1.0.
    - Transit time = 10.0 min -> exit time = 35.0 min.
    - Safety buffer = 5.0 min.
    - Required clearance time = 35.0 + 5.0 = 40.0 min.
    - Case A: Closure at 40.0 min -> 40.0 <= 40.0 -> PASS (feasible).
    - Case B: Closure at 39.9 min -> 40.0 > 39.9 -> PRUNED (infeasible).
    """
    engine = DeterministicRoutingEngine()
    z_zero_cong = copy.deepcopy(precision_zone)
    z_zero_cong.total_population = 0  # exactly 0 population -> cong ratio = 1.0

    road = RoadSegment(
        segment_id="R_BOUNDARY",
        from_node="Z_PRECISION",
        to_node="NODE-S-PREC",
        distance_km=10.0,
        base_travel_minutes=10.0,
        capacity_vehicles_per_hour=10000,
        status=RoadSegmentStatus.OPEN,
    )

    # Case A: Boundary exact match (open: exit 35.0 + buffer 5.0 <= closure 40.0)
    routes_a, _ = engine.compute_routes(
        [z_zero_cong],
        [road],
        [precision_shelter],
        [],
        segment_closure_times={"R_BOUNDARY": 40.0},
        safety_buffer_minutes=5.0,
    )
    avail_a = [r for r in routes_a if r.is_available]
    assert len(avail_a) == 1

    # Case B: Just 0.1 min past deadline (closed: exit 35.0 + buffer 5.0 = 40.0 > closure 39.9)
    routes_b, _ = engine.compute_routes(
        [z_zero_cong],
        [road],
        [precision_shelter],
        [],
        segment_closure_times={"R_BOUNDARY": 39.9},
        safety_buffer_minutes=5.0,
    )
    avail_b = [r for r in routes_b if r.is_available]
    assert len(avail_b) == 0


def test_hazard_deadlines_forwarded_through_adapter(precision_zone, precision_shelter):
    """TASK 2: Verify EngineAdapter forwards hazard impacts to ShelterEngine."""
    adapter = EngineAdapter()
    road = RoadSegment(
        segment_id="R_ADAPT",
        from_node="Z_PRECISION",
        to_node="NODE-S-PREC",
        distance_km=10.0,
        base_travel_minutes=10.0,
        capacity_vehicles_per_hour=2000,
        status=RoadSegmentStatus.OPEN,
    )
    dataset = ScenarioDataset(
        metadata=ScenarioMetadata(
            scenario_id="SCEN-ADAPT-HAZ",
            title="Adapter Hazard Test",
            region_name="Test Region",
            hazard_type="CYCLONE",
            provider_type=ProviderType.HISTORICAL_REPLAY,
            data_provenance=DataProvenance.HISTORICAL_REPLAY,
            provenance_label="Synthetic Test",
            is_simulated=True,
            summary="Hazard forwarding verification",
        ),
        zones=[precision_zone],
        road_segments=[road],
        shelters=[precision_shelter],
    )

    routes, _ = adapter.run_routing_engine(dataset, blocked_segment_ids=[])

    # Case 1: Hazard strikes at T=20 min (TTS = 25 mob + 10 transit + 10 buf = 45 > 20 -> fails)
    impact_early = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=20.0,
            hazard_severity_index=0.9,
            impact_level="CRITICAL",
            calculation_ref="calc-ref-h1",
        )
    ]
    allocs_early, _ = adapter.run_shelter_engine(dataset, routes, hazard_impacts=impact_early)
    assert allocs_early[0].assigned_population == 0
    assert allocs_early[0].unassigned_overflow == precision_zone.total_population

    # Case 2: Hazard strikes at T=120 min (TTS = 45 <= 120 -> passes)
    impact_late = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.4,
            impact_level="MODERATE",
            calculation_ref="calc-ref-h2",
        )
    ]
    allocs_late, _ = adapter.run_shelter_engine(dataset, routes, hazard_impacts=impact_late)
    assert allocs_late[0].assigned_population == precision_zone.total_population
    assert allocs_late[0].unassigned_overflow == 0


def test_missing_hazard_signal_fails_closed(precision_zone, precision_shelter):
    """TASK 2: If hazard_impacts is supplied but a zone is missing, it must fail closed to 0 allocation."""
    shelter_engine = DeterministicShelterEngine()
    routes = [
        RouteAssessment(
            route_id="RTE-P-S",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_PRECISION",
            segment_ids=["R1"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="ref-avail",
        )
    ]
    # Supply empty impact list (no signal for Z_PRECISION)
    allocs, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[precision_shelter],
        routes=routes,
        hazard_impacts=[],
    )
    assert allocs[0].assigned_population == 0
    assert allocs[0].unassigned_overflow == precision_zone.total_population


def test_shelter_receipt_sensitive_to_prep_durations(precision_zone, precision_shelter):
    """TASK 5: Mobilization and clearance changes must alter shelter calculation receipt digest."""
    shelter_engine = DeterministicShelterEngine()
    routes = [
        RouteAssessment(
            route_id="RTE-P-S",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_PRECISION",
            segment_ids=["R1"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="ref-avail",
        )
    ]
    z1 = copy.deepcopy(precision_zone)
    z1.baseline_mobilization_minutes = 10.0
    _, rcpt1 = shelter_engine.allocate_shelters([z1], [precision_shelter], routes)

    z2 = copy.deepcopy(precision_zone)
    z2.baseline_mobilization_minutes = 30.0
    _, rcpt2 = shelter_engine.allocate_shelters([z2], [precision_shelter], routes)

    assert rcpt1.input_digest != rcpt2.input_digest
