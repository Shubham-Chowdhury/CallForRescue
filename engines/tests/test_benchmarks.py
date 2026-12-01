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

import json
import time
from datetime import UTC, datetime
from pathlib import Path

from tts_contracts import (
    DataProvenance,
    HazardFeedSnapshot,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    ShelterFacility,
    ZoneHazardSignal,
)
from tts_engines.hazard_engine import DeterministicHazardEngine
from tts_engines.routing_engine import DeterministicRoutingEngine
from tts_engines.shelter_engine import DeterministicShelterEngine


def validate_closure_schedule(
    road_segments: list[RoadSegment],
    segment_closure_times: dict[str, float],
) -> None:
    """Validate that every closure schedule identifier exists in the road network."""
    valid_segment_ids = {s.segment_id for s in road_segments}
    unknown = set(segment_closure_times.keys()) - valid_segment_ids
    if unknown:
        raise ValueError(f"Unknown segment IDs in closure schedule: {sorted(unknown)}")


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
    validate_closure_schedule(road_segments, segment_closure_times)

    zone_map = {z.zone_id: z for z in zones}
    shelter_map = {s.shelter_id: s for s in shelters}
    shelter_cap_map = {s.shelter_id: s.available_capacity for s in shelters}

    # Build route map prioritizing available routes over diagnostic routes
    route_map: dict[tuple[str, str], RouteAssessment] = {}
    for r in routes:
        key = (r.zone_id, r.destination_shelter_id)
        if key not in route_map or (not route_map[key].is_available and r.is_available) or (
            route_map[key].is_available
            and r.is_available
            and r.estimated_transit_minutes < route_map[key].estimated_transit_minutes
        ):
            route_map[key] = r

    segment_map = {s.segment_id: s for s in road_segments}
    passable_statuses = {RoadSegmentStatus.OPEN, RoadSegmentStatus.CONGESTED}

    # Evaluate hazard impact deadlines independently
    hazard_engine = DeterministicHazardEngine()
    hazard_impacts, _ = hazard_engine.evaluate_impacts(zones, hazard_snapshot)
    impact_map = {h.zone_id: h.time_to_impact_minutes for h in hazard_impacts}

    total_population = sum(z.total_population for z in zones)
    feasible_population = 0
    unresolved_population = 0
    road_closure_violations = 0
    hazard_deadline_violations = 0
    route_inconsistency_violations = 0
    population_conservation_violations = 0

    shelter_usage: dict[str, int] = {s.shelter_id: 0 for s in shelters}
    zone_accounted: dict[str, int] = {z.zone_id: 0 for z in zones}

    for alloc in allocations:
        z = zone_map.get(alloc.zone_id)
        if not z:
            continue

        assigned = alloc.assigned_population
        overflow = alloc.unassigned_overflow
        zone_accounted[z.zone_id] += assigned + overflow
        unresolved_population += overflow

        if assigned <= 0:
            continue

        shlt = shelter_map.get(alloc.shelter_id)
        if not shlt:
            unresolved_population += assigned
            route_inconsistency_violations += assigned
            continue

        shelter_usage[shlt.shelter_id] += assigned

        # Check route existence & availability (never trust availability flag alone)
        route_key = (alloc.zone_id, shlt.shelter_id)
        r = route_map.get(route_key)
        if not r or not r.is_available or not r.segment_ids:
            unresolved_population += assigned
            route_inconsistency_violations += assigned
            continue

        # Independently verify origin, segment connectivity, road direction, destination,
        # road status, congestion-adjusted traversal, and closure deadlines.
        curr_node = z.zone_id
        t_accum = z.baseline_mobilization_minutes + z.baseline_clearance_minutes
        topology_invalid = False
        road_closed = False

        for seg_id in r.segment_ids:
            seg = segment_map.get(seg_id)
            if not seg:
                topology_invalid = True
                break
            if seg.from_node != curr_node:
                topology_invalid = True
                break
            if seg.status not in passable_statuses:
                road_closed = True
                break
            curr_node = seg.to_node
            edge_cong = max(
                1.0,
                1.0 + (z.total_population / (max(1, seg.capacity_vehicles_per_hour) * 3.0)),
            )
            edge_dur = seg.base_travel_minutes * edge_cong
            t_accum += edge_dur
            closure_t = segment_closure_times.get(seg_id, float("inf"))
            if t_accum + safety_buffer_minutes > closure_t:
                road_closed = True
                break

        if not topology_invalid and not road_closed and curr_node != shlt.node_id:
            topology_invalid = True

        if topology_invalid:
            route_inconsistency_violations += assigned
            unresolved_population += assigned
            continue

        if road_closed:
            road_closure_violations += assigned
            unresolved_population += assigned
            continue

        # Independently check hazard arrival deadline using recomputed t_accum
        t_impact = impact_map.get(alloc.zone_id, 0.0)
        if t_impact <= 0.0 or (t_accum + safety_buffer_minutes) > t_impact:
            hazard_deadline_violations += assigned
            unresolved_population += assigned
            continue

        feasible_population += assigned

    # Verify per-zone population conservation
    for z in zones:
        if zone_accounted[z.zone_id] != z.total_population:
            diff = abs(zone_accounted[z.zone_id] - z.total_population)
            population_conservation_violations += diff
            if zone_accounted[z.zone_id] < z.total_population:
                unresolved_population += z.total_population - zone_accounted[z.zone_id]

    # Calculate shelter capacity violations and reflect overcapacity in unresolved accounting
    shelter_capacity_violations = sum(
        max(0, used - shelter_cap_map[s_id]) for s_id, used in shelter_usage.items()
    )
    if shelter_capacity_violations > 0:
        deducted = min(feasible_population, shelter_capacity_violations)
        feasible_population -= deducted
        unresolved_population += deducted

    return {
        "total_population": total_population,
        "feasible_assigned_population": feasible_population,
        "unresolved_population": unresolved_population,
        "road_closure_violations": road_closure_violations,
        "hazard_deadline_violations": hazard_deadline_violations,
        "shelter_capacity_violations": shelter_capacity_violations,
        "route_inconsistency_violations": route_inconsistency_violations,
        "population_conservation_violations": population_conservation_violations,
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


def run_benchmark_suite_and_export(export_path: Path | None = None) -> dict[str, object]:
    """Run benchmark against actual synthetic datasets and optionally export JSON."""
    root_data = Path(__file__).resolve().parents[2] / "data"

    # --- Scenario 1: coastal-cyclone-hist-01 (dynamic road closure rerouting) ---
    with open(root_data / "historical" / "coastal-cyclone-hist-01.json", "r", encoding="utf-8") as f:
        cyclone_ds = ScenarioDataset.model_validate(json.load(f))

    cyclone_snapshot = HazardFeedSnapshot(
        snapshot_id="SNAP-BENCH-CYCLONE-01",
        scenario_id=cyclone_ds.metadata.scenario_id,
        provider_id="bench-historical-replay",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Calibrated Synthetic Cyclone Benchmark",
        generated_at=datetime.now(UTC),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-COASTAL-01",
                projected_arrival_minutes=200.0,
                raw_intensity_score=0.85,
                peak_metric_label="Wind Speed",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-INLAND-02",
                projected_arrival_minutes=260.0,
                raw_intensity_score=0.65,
                peak_metric_label="Wind Speed",
            ),
        ],
    )

    # Actual road segment SEG-DIRECT-ESCAPE-4 closes dynamically at T=180.0 min
    cyclone_closures = {"SEG-DIRECT-ESCAPE-4": 180.0}
    validate_closure_schedule(cyclone_ds.road_segments, cyclone_closures)

    b_routes_c, b_allocs_c, b_lat_c = run_conventional_baseline(
        cyclone_ds.zones, cyclone_ds.road_segments, cyclone_ds.shelters, cyclone_snapshot, cyclone_closures
    )
    b_eval_c = evaluate_allocation_plan(
        cyclone_ds.zones, cyclone_ds.road_segments, cyclone_ds.shelters, b_routes_c, b_allocs_c, cyclone_snapshot, cyclone_closures
    )

    # Initial V3.0 plan (before closure) & dynamic replanning (after closure update)
    _, _, v3_init_lat_c = run_time_to_safety_v3(
        cyclone_ds.zones, cyclone_ds.road_segments, cyclone_ds.shelters, cyclone_snapshot, {}
    )
    v3_routes_c, v3_allocs_c, v3_replan_lat_c = run_time_to_safety_v3(
        cyclone_ds.zones, cyclone_ds.road_segments, cyclone_ds.shelters, cyclone_snapshot, cyclone_closures
    )
    v3_eval_c = evaluate_allocation_plan(
        cyclone_ds.zones, cyclone_ds.road_segments, cyclone_ds.shelters, v3_routes_c, v3_allocs_c, cyclone_snapshot, cyclone_closures
    )

    # --- Scenario 2: flash-flood-sim-02 (flooded bridge isolation + safe sector) ---
    with open(root_data / "scenarios" / "flash-flood-sim-02.json", "r", encoding="utf-8") as f:
        flood_ds = ScenarioDataset.model_validate(json.load(f))

    flood_snapshot = HazardFeedSnapshot(
        snapshot_id="SNAP-BENCH-FLOOD-02",
        scenario_id=flood_ds.metadata.scenario_id,
        provider_id="bench-synthetic-sim",
        provider_type=ProviderType.SYNTHETIC_SIMULATION,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Calibrated Synthetic Flash Flood Benchmark",
        generated_at=datetime.now(UTC),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-NORTH-SECTOR-A",
                projected_arrival_minutes=200.0,
                raw_intensity_score=0.70,
                peak_metric_label="Flood Depth",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-SOUTH-ISLAND-B",
                projected_arrival_minutes=90.0,
                raw_intensity_score=0.92,
                peak_metric_label="Flood Depth",
            ),
        ],
    )
    flood_closures: dict[str, float] = {}
    validate_closure_schedule(flood_ds.road_segments, flood_closures)

    b_routes_f, b_allocs_f, b_lat_f = run_conventional_baseline(
        flood_ds.zones, flood_ds.road_segments, flood_ds.shelters, flood_snapshot, flood_closures
    )
    b_eval_f = evaluate_allocation_plan(
        flood_ds.zones, flood_ds.road_segments, flood_ds.shelters, b_routes_f, b_allocs_f, flood_snapshot, flood_closures
    )

    v3_routes_f, v3_allocs_f, v3_lat_f = run_time_to_safety_v3(
        flood_ds.zones, flood_ds.road_segments, flood_ds.shelters, flood_snapshot, flood_closures
    )
    v3_eval_f = evaluate_allocation_plan(
        flood_ds.zones, flood_ds.road_segments, flood_ds.shelters, v3_routes_f, v3_allocs_f, flood_snapshot, flood_closures
    )

    report: dict[str, object] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "data_provenance": "SIMULATED",
        "scenarios": {
            cyclone_ds.metadata.scenario_id: {
                "closure_schedule": cyclone_closures,
                "conventional_baseline": {
                    **b_eval_c,
                    "calculation_latency_ms": round(b_lat_c, 3),
                    "replanning_latency_ms": None,
                },
                "time_to_safety_v3": {
                    **v3_eval_c,
                    "calculation_latency_ms": round(v3_init_lat_c, 3),
                    "replanning_latency_ms": round(v3_replan_lat_c, 3),
                },
            },
            flood_ds.metadata.scenario_id: {
                "closure_schedule": flood_closures,
                "conventional_baseline": {
                    **b_eval_f,
                    "calculation_latency_ms": round(b_lat_f, 3),
                    "replanning_latency_ms": None,
                },
                "time_to_safety_v3": {
                    **v3_eval_f,
                    "calculation_latency_ms": round(v3_lat_f, 3),
                    "replanning_latency_ms": round(v3_lat_f, 3),
                },
            },
        },
    }

    if export_path is not None:
        with open(export_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)

    return report


def test_synthetic_scenario_benchmark() -> None:
    """Verify Time-to-Safety V3.0 vs conventional baseline on genuine synthetic scenarios."""
    export_path = Path(__file__).resolve().parents[2] / "data" / "benchmark_results.json"
    report = run_benchmark_suite_and_export(export_path=export_path)
    scenarios = report["scenarios"]
    assert isinstance(scenarios, dict)

    # 1. coastal-cyclone-hist-01: positive feasible evacuation + dynamic closure rerouting
    c = scenarios["coastal-cyclone-hist-01"]
    b_c = c["conventional_baseline"]
    v3_c = c["time_to_safety_v3"]

    assert b_c["total_population"] == 10700
    assert b_c["road_closure_violations"] == 6200
    assert b_c["feasible_assigned_population"] == 4500

    assert v3_c["total_population"] == 10700
    assert v3_c["feasible_assigned_population"] == 10700
    assert v3_c["unresolved_population"] == 0
    assert v3_c["road_closure_violations"] == 0
    assert v3_c["hazard_deadline_violations"] == 0
    assert v3_c["shelter_capacity_violations"] == 0
    assert v3_c["population_conservation_violations"] == 0
    assert v3_c["calculation_latency_ms"] < 100.0
    assert v3_c["replanning_latency_ms"] < 100.0

    # 2. flash-flood-sim-02: isolated island remains unresolved, north sector evacuates safely
    f = scenarios["flash-flood-sim-02"]
    v3_f = f["time_to_safety_v3"]
    assert v3_f["total_population"] == 8300
    assert v3_f["feasible_assigned_population"] == 5200
    assert v3_f["unresolved_population"] == 3100
    assert v3_f["road_closure_violations"] == 0
    assert v3_f["hazard_deadline_violations"] == 0
    assert v3_f["shelter_capacity_violations"] == 0
    assert v3_f["population_conservation_violations"] == 0


def test_closure_schedule_rejects_unknown_segment_id() -> None:
    """TASK 2: Every closure schedule identifier must exist in the road network."""
    import pytest

    root_data = Path(__file__).resolve().parents[2] / "data" / "historical" / "coastal-cyclone-hist-01.json"
    with open(root_data, "r", encoding="utf-8") as f:
        cyclone_ds = ScenarioDataset.model_validate(json.load(f))

    with pytest.raises(ValueError, match="Unknown segment IDs"):
        validate_closure_schedule(cyclone_ds.road_segments, {"SEG-COAST-01": 40.0})



