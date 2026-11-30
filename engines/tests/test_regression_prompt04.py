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

import pytest
from tts_contracts import (
    DataProvenance,
    GeoPoint,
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
)
from tts_engines.routing_engine import DeterministicRoutingEngine
from tts_engines.shelter_engine import DeterministicShelterEngine

from backend.app.engine_adapters.adapter import EngineAdapter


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

    routes, _receipt = engine.compute_routes([precision_zone], [road], [precision_shelter], [])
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


def test_missing_hazard_impacts_omitted_or_none_strictly_fails_closed(precision_zone, precision_shelter):
    """TASK 2: Omitted, None, or empty hazard_impacts must produce 0 positive allocation."""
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
    # 1. hazard_impacts=None
    allocs_none, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[precision_shelter],
        routes=routes,
        hazard_impacts=None,
    )
    assert allocs_none[0].assigned_population == 0
    assert allocs_none[0].unassigned_overflow == precision_zone.total_population

    # 2. hazard_impacts omitted (default None)
    allocs_default, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[precision_shelter],
        routes=routes,
    )
    assert allocs_default[0].assigned_population == 0
    assert allocs_default[0].unassigned_overflow == precision_zone.total_population

    # 3. hazard_impacts=[] (empty list)
    allocs_empty, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[precision_shelter],
        routes=routes,
        hazard_impacts=[],
    )
    assert allocs_empty[0].assigned_population == 0
    assert allocs_empty[0].unassigned_overflow == precision_zone.total_population


def test_tts_engine_does_not_overwrite_feasible_route_with_blocked_diagnostic_route(precision_zone, precision_shelter):
    """TASK 3: When a blocked primary and feasible alternative share the same destination shelter,

    tts_engine must select the available and feasible route, not overwrite it with the blocked route.
    """
    from tts_engines.tts_engine import DeterministicTTSEngine
    tts_engine = DeterministicTTSEngine()

    routes = [
        # Available alternative detour route to S_PRECISION
        RouteAssessment(
            route_id="RTE-DETOUR",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_PRECISION",
            segment_ids=["R_DETOUR"],
            total_distance_km=15.0,
            estimated_transit_minutes=25.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="ref-avail",
        ),
        # Blocked primary route to same S_PRECISION destination
        RouteAssessment(
            route_id="RTE-PRIMARY-BLOCKED",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_PRECISION",
            segment_ids=["R_PRIMARY"],
            total_distance_km=10.0,
            estimated_transit_minutes=15.0,
            congestion_factor=1.0,
            is_available=False,
            blocked_segments=["R_PRIMARY"],
            calculation_ref="ref-blocked",
        ),
    ]

    hazard_impacts = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=100.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="calc-ref-h",
        )
    ]

    allocations = [
        ShelterAllocation(
            shelter_id="S_PRECISION",
            zone_id="Z_PRECISION",
            assigned_population=precision_zone.total_population,
            shelter_available_capacity=precision_shelter.available_capacity,
            utilization_ratio=0.6,
            unassigned_overflow=0,
            calculation_ref="alloc-ref",
        )
    ]

    # Evaluate TTS margins
    tts_results, _ = tts_engine.compute_tts_margins(
        zones=[precision_zone],
        hazard_impacts=hazard_impacts,
        routes=routes,
        shelter_allocations=allocations,
    )

    assert len(tts_results) == 1
    res = tts_results[0]
    # Must pick the viable route RTE-DETOUR, NOT fail to shelter-in-place due to the blocked primary!
    assert res.recommended_route_id == "RTE-DETOUR"
    assert res.transit_minutes == 25.0
    assert res.evacuation_status != "SHELTER_IN_PLACE_REQUIRED"


def test_partially_missing_hazard_signal_fails_closed_per_zone(precision_zone, precision_shelter):
    """TASK 2: In a multi-zone scenario where one zone is missing hazard impacts,

    the missing zone must strictly fail closed (0 allocated), while the verified zone succeeds.
    """
    shelter_engine = DeterministicShelterEngine()
    zone_missing = precision_zone.model_copy(update={"zone_id": "Z_MISSING", "name": "Missing Zone"})
    s2 = precision_shelter.model_copy(update={"shelter_id": "S_EXTRA", "available_capacity": 5000})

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
            calculation_ref="calc_ref_p",
        ),
        RouteAssessment(
            route_id="RTE-M-S",
            zone_id="Z_MISSING",
            destination_shelter_id="S_EXTRA",
            segment_ids=["R2"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="calc_ref_m",
        ),
    ]

    # Only supply hazard impact for Z_PRECISION, omit Z_MISSING
    hazard_impacts = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="calc_ref_hz",
        )
    ]

    allocs, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone, zone_missing],
        shelters=[precision_shelter, s2],
        routes=routes,
        hazard_impacts=hazard_impacts,
    )

    # Z_PRECISION gets allocated
    p_alloc = [a for a in allocs if a.zone_id == "Z_PRECISION"]
    assert len(p_alloc) == 1
    assert p_alloc[0].assigned_population == precision_zone.total_population

    # Z_MISSING strictly fails closed to 0
    m_alloc = [a for a in allocs if a.zone_id == "Z_MISSING"]
    assert len(m_alloc) == 1
    assert m_alloc[0].assigned_population == 0
    assert m_alloc[0].unassigned_overflow == zone_missing.total_population


def test_split_zone_allocation_conservative_transit_selection(precision_zone):
    """TASK 4: When a zone is split across multiple shelters, TTS engine must take

    the conservative maximum transit duration among assigned shelters.
    """
    from tts_engines.tts_engine import DeterministicTTSEngine
    tts_engine = DeterministicTTSEngine()

    routes = [
        RouteAssessment(
            route_id="RTE-NEAR",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_NEAR",
            segment_ids=["R_NEAR"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="ref-near",
        ),
        RouteAssessment(
            route_id="RTE-FAR",
            zone_id="Z_PRECISION",
            destination_shelter_id="S_FAR",
            segment_ids=["R_FAR"],
            total_distance_km=20.0,
            estimated_transit_minutes=35.0,
            congestion_factor=1.0,
            is_available=True,
            blocked_segments=[],
            calculation_ref="ref-far",
        ),
    ]

    hazard_impacts = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="calc-ref-h",
        )
    ]

    # Split allocation: 400 to S_NEAR, 200 to S_FAR
    allocations = [
        ShelterAllocation(
            shelter_id="S_NEAR",
            zone_id="Z_PRECISION",
            assigned_population=400,
            shelter_available_capacity=400,
            utilization_ratio=1.0,
            unassigned_overflow=0,
            calculation_ref="alloc-1",
        ),
        ShelterAllocation(
            shelter_id="S_FAR",
            zone_id="Z_PRECISION",
            assigned_population=200,
            shelter_available_capacity=500,
            utilization_ratio=0.4,
            unassigned_overflow=0,
            calculation_ref="alloc-2",
        ),
    ]

    tts_results, _ = tts_engine.compute_tts_margins(
        zones=[precision_zone],
        hazard_impacts=hazard_impacts,
        routes=routes,
        shelter_allocations=allocations,
    )

    assert len(tts_results) == 1
    res = tts_results[0]
    # Conservative transit must be max(10.0, 35.0) = 35.0 min
    assert res.transit_minutes == 35.0
    # Time to safety = mobilization (10) + clearance (15) + transit (35) + safety_buffer (10) = 70.0 min
    assert res.time_to_safety_minutes == 70.0


def test_unknown_hazard_impact_cannot_produce_positive_allocation(precision_zone, precision_shelter):
    """TASK 5: Unknown hazard conditions cannot be treated as verified even with non-zero arrival."""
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
            calculation_ref="calc_ref_p",
        )
    ]
    unknown_impact = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=120.0,
            hazard_severity_index=1.0,
            impact_level="UNKNOWN_HAZARD",
            calculation_ref="calc_ref_unk",
        )
    ]
    allocs, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[precision_shelter],
        routes=routes,
        hazard_impacts=unknown_impact,
    )
    assert len(allocs) == 1
    assert allocs[0].assigned_population == 0
    assert allocs[0].unassigned_overflow == precision_zone.total_population


def test_no_available_shelters_preserves_unresolved_population(precision_zone):
    """TASK 5: Empty shelter list must preserve full unresolved population without crashing."""
    shelter_engine = DeterministicShelterEngine()
    hazard_impacts = [
        HazardImpactResult(
            zone_id="Z_PRECISION",
            time_to_impact_minutes=120.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="calc_ref_h",
        )
    ]
    allocs, _ = shelter_engine.allocate_shelters(
        zones=[precision_zone],
        shelters=[],
        routes=[],
        hazard_impacts=hazard_impacts,
    )
    assert len(allocs) == 1
    assert allocs[0].shelter_id == "NONE"
    assert allocs[0].assigned_population == 0
    assert allocs[0].unassigned_overflow == precision_zone.total_population


def test_cross_process_determinism():
    """TASK 5: Deterministic output must remain identical across separate processes."""
    import json
    import os
    import subprocess
    import sys

    script = """
import json
from datetime import datetime, timezone
from pathlib import Path
from tts_contracts import DataProvenance, HazardFeedSnapshot, ProviderType, ScenarioDataset, ZoneHazardSignal
from tts_engines import DeterministicHazardEngine, DeterministicRoutingEngine, DeterministicShelterEngine, DeterministicTTSEngine

ds = ScenarioDataset.model_validate(json.loads(Path("data/historical/coastal-cyclone-hist-01.json").read_text()))
snap = HazardFeedSnapshot(
    snapshot_id="SNAP-DET",
    scenario_id=ds.metadata.scenario_id,
    provider_id="det-test",
    provider_type=ProviderType.HISTORICAL_REPLAY,
    data_provenance=DataProvenance.SIMULATED,
    is_simulated=True,
    provenance_label="Determinism Test",
    generated_at=datetime(2026, 11, 30, 0, 0, tzinfo=timezone.utc),
    zone_signals=[
        ZoneHazardSignal(zone_id="ZONE-COASTAL-01", projected_arrival_minutes=200.0, raw_intensity_score=0.8, peak_metric_label="Wind"),
        ZoneHazardSignal(zone_id="ZONE-INLAND-02", projected_arrival_minutes=260.0, raw_intensity_score=0.6, peak_metric_label="Wind"),
    ],
)
hz, hz_r = DeterministicHazardEngine().evaluate_impacts(ds.zones, snap)
rt, rt_r = DeterministicRoutingEngine().compute_routes(ds.zones, ds.road_segments, ds.shelters, [], {"SEG-DIRECT-ESCAPE-4": 180.0})
al, al_r = DeterministicShelterEngine().allocate_shelters(ds.zones, ds.shelters, rt, hazard_impacts=hz)
tt, tt_r = DeterministicTTSEngine().compute_tts_margins(ds.zones, hz, rt, shelter_allocations=al)
print(json.dumps({
    "receipts": [hz_r.input_digest, rt_r.input_digest, al_r.input_digest, tt_r.input_digest],
    "run_ids": [hz_r.engine_run_id, rt_r.engine_run_id, al_r.engine_run_id, tt_r.engine_run_id],
    "allocs": [(a.zone_id, a.shelter_id, a.assigned_population, a.unassigned_overflow) for a in al],
    "tts": [(t.zone_id, t.time_to_safety_minutes, t.safety_margin_minutes, t.recommended_route_id) for t in tt],
}))
"""
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    outputs = []
    for seed in ("11", "987654321"):
        env = os.environ.copy()
        env["PYTHONHASHSEED"] = seed
        env["PYTHONPATH"] = os.pathsep.join([
            os.path.join(repo_root, "backend"),
            os.path.join(repo_root, "contracts", "python"),
            os.path.join(repo_root, "engines"),
        ])
        proc = subprocess.run(
            [sys.executable, "-c", script],
            cwd=repo_root,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
        outputs.append(json.loads(proc.stdout.strip()))

    assert outputs[0] == outputs[1]


