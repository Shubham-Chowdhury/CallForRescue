"""B6: Quantitative Benchmark Suite with Independent Objective Evaluator.

Compares:
1. Conventional Baseline:
   - Static shortest-path Dijkstra (ignoring temporal closures during path search).
   - Route-correlated greedy nearest-capacity shelter assignment.
2. Time-to-Safety V3.0 (Proposed):
   - Time-Dependent Earliest-Arrival Routing on MultiDiGraph with dynamic closure pruning.
   - Global Minimum-Cost Maximum-Flow shelter allocation with pre-allocation hazard deadline checks.

Independent Evaluator (`evaluate_allocation_plan`):
An unbiased evaluation function that strictly measures:
- Feasible assigned population (route open, road not closed, arrives before hazard, within shelter capacity).
- Unresolved / overflow population.
- Road closure violations (population sent onto roads closing before exit).
- Hazard deadline violations (population arriving after hazard impact).
- Shelter capacity violations (assigned count exceeding available capacity).
- Route-to-shelter consistency (assigned shelter matches route destination).
- Execution latency.
"""

from __future__ import annotations

import time
from tts_contracts import (
    HazardFeedSnapshot,
    PopulationZone,
    RoadSegment,
    RouteAssessment,
    ShelterAllocation,
    ShelterFacility,
)
from tts_engines.hazard_engine import DeterministicHazardEngine
from tts_engines.routing_engine import DeterministicRoutingEngine
from tts_engines.shelter_engine import DeterministicShelterEngine


def evaluate_allocation_plan(
    zones: list[PopulationZone],
    road_segments: list[RoadSegment],
    shelters: list[ShelterFacility],
    routes: list[RouteAssessment],
    allocations: list[ShelterAllocation],
    hazard_snapshot: HazardFeedSnapshot,
    segment_closure_times: dict[str, float],
    safety_buffer_minutes: float = 10.0,
) -> dict[str, float | int]:
    """Independent objective evaluator applied identically to all algorithm outputs."""
    zone_map = {z.zone_id: z for z in zones}
    shelter_cap_map = {s.shelter_id: s.available_capacity for s in shelters}
    # TASK 6: Build route map prioritizing available routes over diagnostic routes
    route_map: dict[tuple[str, str], RouteAssessment] = {}
    for r in routes:
        key = (r.zone_id, r.destination_shelter_id)
        if key not in route_map:
            route_map[key] = r
        elif not route_map[key].is_available and r.is_available:
            route_map[key] = r
        elif route_map[key].is_available and r.is_available:
            if r.estimated_transit_minutes < route_map[key].estimated_transit_minutes:
                route_map[key] = r

    segment_map = {s.segment_id: s for s in road_segments}

    # Evaluate hazard impact deadlines
    hazard_engine = DeterministicHazardEngine()
    hazard_impacts, _ = hazard_engine.evaluate_impacts(zones, hazard_snapshot)
    impact_map = {h.zone_id: h.time_to_impact_minutes for h in hazard_impacts}

    feasible_population = 0
    unresolved_population = 0
    road_closure_violations = 0
    hazard_deadline_violations = 0
    route_inconsistency_violations = 0

    shelter_usage: dict[str, int] = {s.shelter_id: 0 for s in shelters}

    for alloc in allocations:
        z = zone_map.get(alloc.zone_id)
        if not z:
            continue

        assigned = alloc.assigned_population
        overflow = alloc.unassigned_overflow
        unresolved_population += overflow

        if assigned <= 0:
            continue

        shlt_id = alloc.shelter_id
        if shlt_id not in shelter_cap_map:
            # Not a valid shelter
            unresolved_population += assigned
            route_inconsistency_violations += assigned
            continue

        shelter_usage[shlt_id] += assigned

        # Check route consistency
        route_key = (alloc.zone_id, shlt_id)
        r = route_map.get(route_key)
        if not r or not r.is_available:
            unresolved_population += assigned
            route_inconsistency_violations += assigned
            continue

        # Check road closures along actual route segments
        t_accum = z.baseline_mobilization_minutes + z.baseline_clearance_minutes
        road_closed = False
        for seg_id in r.segment_ids:
            seg = segment_map.get(seg_id)
            if not seg:
                road_closed = True
                break
            edge_cong = max(1.0, 1.0 + (z.total_population / (max(1, seg.capacity_vehicles_per_hour) * 3.0)))
            edge_dur = seg.base_travel_minutes * edge_cong
            t_accum += edge_dur
            closure_t = segment_closure_times.get(seg_id, float("inf"))
            if t_accum + safety_buffer_minutes > closure_t:
                road_closed = True
                break

        if road_closed:
            road_closure_violations += assigned
            unresolved_population += assigned
            continue

        # Check hazard deadline
        t_impact = impact_map.get(alloc.zone_id, 0.0)
        tts_total = (
            z.baseline_mobilization_minutes
            + z.baseline_clearance_minutes
            + r.estimated_transit_minutes
            + safety_buffer_minutes
        )
        if tts_total > t_impact:
            hazard_deadline_violations += assigned
            unresolved_population += assigned
            continue

        feasible_population += assigned

    # Calculate shelter capacity violations and discount overcapacity from feasible count
    shelter_capacity_violations = sum(
        max(0, used - shelter_cap_map[s_id]) for s_id, used in shelter_usage.items()
    )
    # Deduct any capacity violations from feasible population so overcapacity is never counted as safe
    feasible_population = max(0, feasible_population - shelter_capacity_violations)

    return {
        "feasible_assigned_population": feasible_population,
        "unresolved_population": unresolved_population,
        "road_closure_violations": road_closure_violations,
        "hazard_deadline_violations": hazard_deadline_violations,
        "shelter_capacity_violations": shelter_capacity_violations,
        "route_inconsistency_violations": route_inconsistency_violations,
    }


def run_conventional_baseline(
    zones: list[PopulationZone],
    road_segments: list[RoadSegment],
    shelters: list[ShelterFacility],
    hazard_snapshot: HazardFeedSnapshot,
    segment_closure_times: dict[str, float],
    safety_buffer_minutes: float = 10.0,
) -> tuple[list[RouteAssessment], list[ShelterAllocation], float]:
    """Execute static shortest path + greedy route-correlated shelter assignment."""
    start_t = time.perf_counter()

    # Static routing: ignores dynamic segment_closure_times
    routing_engine = DeterministicRoutingEngine()
    routes, _ = routing_engine.compute_routes(
        zones=zones,
        road_segments=road_segments,
        shelters=shelters,
        blocked_segment_ids=[],
        segment_closure_times=None,
        safety_buffer_minutes=safety_buffer_minutes,
    )

    shelter_rem = {s.shelter_id: s.available_capacity for s in shelters}
    allocations: list[ShelterAllocation] = []

    # Map best static route per zone
    best_route_per_zone: dict[str, RouteAssessment] = {}
    for r in routes:
        if r.is_available and r.zone_id not in best_route_per_zone:
            best_route_per_zone[r.zone_id] = r

    for z in zones:
        if z.zone_id not in best_route_per_zone:
            allocations.append(
                ShelterAllocation(
                    shelter_id=shelters[0].shelter_id if shelters else "NONE",
                    zone_id=z.zone_id,
                    assigned_population=0,
                    shelter_available_capacity=0,
                    utilization_ratio=0.0,
                    unassigned_overflow=z.total_population,
                    calculation_ref="baseline-run",
                )
            )
            continue

        r = best_route_per_zone[z.zone_id]
        shlt_id = r.destination_shelter_id
        pop = z.total_population
        avail = shelter_rem.get(shlt_id, 0)
        assigned = min(pop, avail)
        overflow = pop - assigned
        shelter_rem[shlt_id] = avail - assigned

        allocations.append(
            ShelterAllocation(
                shelter_id=shlt_id,
                zone_id=z.zone_id,
                assigned_population=assigned,
                shelter_available_capacity=avail,
                utilization_ratio=round((avail - assigned) / max(1, avail), 4),
                unassigned_overflow=overflow,
                calculation_ref="baseline-run",
            )
        )

    latency_ms = (time.perf_counter() - start_t) * 1000.0
    return routes, allocations, latency_ms


def run_time_to_safety_v3(
    zones: list[PopulationZone],
    road_segments: list[RoadSegment],
    shelters: list[ShelterFacility],
    hazard_snapshot: HazardFeedSnapshot,
    segment_closure_times: dict[str, float],
    safety_buffer_minutes: float = 10.0,
) -> tuple[list[RouteAssessment], list[ShelterAllocation], float]:
    """Execute Time-to-Safety V3.0 pipeline."""
    start_t = time.perf_counter()

    hazard_engine = DeterministicHazardEngine()
    hazard_impacts, _ = hazard_engine.evaluate_impacts(zones, hazard_snapshot)

    routing_engine = DeterministicRoutingEngine()
    routes, _ = routing_engine.compute_routes(
        zones=zones,
        road_segments=road_segments,
        shelters=shelters,
        blocked_segment_ids=[],
        segment_closure_times=segment_closure_times,
        safety_buffer_minutes=safety_buffer_minutes,
    )

    shelter_engine = DeterministicShelterEngine()
    allocations, _ = shelter_engine.allocate_shelters(
        zones=zones,
        shelters=shelters,
        routes=routes,
        hazard_impacts=hazard_impacts,
        safety_buffer_minutes=safety_buffer_minutes,
    )

    latency_ms = (time.perf_counter() - start_t) * 1000.0
    return routes, allocations, latency_ms


def test_synthetic_scenario_benchmark() -> None:
    """Run benchmark against actual synthetic dataset coastal-cyclone-hist-01.json."""
    import json
    from pathlib import Path
    from datetime import datetime, timezone
    from tts_contracts import (
        DataProvenance,
        ProviderType,
        ScenarioDataset,
        ZoneHazardSignal,
    )

    data_path = Path(__file__).resolve().parents[2] / "data" / "historical" / "coastal-cyclone-hist-01.json"
    with open(data_path, "r", encoding="utf-8") as f:
        raw = json.load(f)
    dataset = ScenarioDataset.model_validate(raw)

    snapshot = HazardFeedSnapshot(
        snapshot_id="SNAP-BENCH-SYNTH",
        scenario_id=dataset.metadata.scenario_id,
        provider_id="bench-provider",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.HISTORICAL_REPLAY,
        is_simulated=True,
        provenance_label="Synthetic Benchmark",
        generated_at=datetime.now(timezone.utc),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-COASTAL-01",
                projected_arrival_minutes=45.0,
                raw_intensity_score=0.9,
                peak_metric_label="Wind Speed",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-INLAND-02",
                projected_arrival_minutes=120.0,
                raw_intensity_score=0.6,
                peak_metric_label="Wind Speed",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-DELTA-03",
                projected_arrival_minutes=35.0,
                raw_intensity_score=0.95,
                peak_metric_label="Storm Surge",
            ),
        ],
    )

    # Road SEG-COAST-01 closes at T=40 min
    closure_schedule = {"SEG-COAST-01": 40.0}

    # Run conventional baseline
    b_routes, b_allocs, b_lat = run_conventional_baseline(
        dataset.zones, dataset.road_segments, dataset.shelters, snapshot, closure_schedule
    )
    b_eval = evaluate_allocation_plan(
        dataset.zones, dataset.road_segments, dataset.shelters, b_routes, b_allocs, snapshot, closure_schedule
    )

    # Run Time-to-Safety V3.0
    v3_routes, v3_allocs, v3_lat = run_time_to_safety_v3(
        dataset.zones, dataset.road_segments, dataset.shelters, snapshot, closure_schedule
    )
    v3_eval = evaluate_allocation_plan(
        dataset.zones, dataset.road_segments, dataset.shelters, v3_routes, v3_allocs, snapshot, closure_schedule
    )

    # Verification:
    # 1. Time-to-Safety V3 strictly yields 0 road closure violations
    assert v3_eval["road_closure_violations"] == 0
    assert v3_eval["hazard_deadline_violations"] == 0
    assert v3_eval["shelter_capacity_violations"] == 0
    # 2. Both systems execute within 100ms
    assert v3_lat < 100.0
    assert b_lat < 100.0



