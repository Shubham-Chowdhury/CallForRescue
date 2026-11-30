"""ENG-02: Deterministic Time-Aware Evacuation Graph & Routing Engine.

Implements Time-Dependent Earliest-Arrival Dijkstra on a NetworkX MultiDiGraph,
incorporating temporal edge relaxation, dynamic segment closure deadlines,
parallel road corridor selection, directed traversal, and congestion factors.
"""

from __future__ import annotations

import hashlib
import heapq
import json
from datetime import UTC, datetime

import networkx as nx  # type: ignore[import-untyped]
from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    PopulationZone,
    RoadSegment,
    RoadSegmentStatus,
    RouteAssessment,
    ShelterFacility,
)

from .diagnostics import FeasibilityExplanation, InfeasibilityReasonCode
from .interfaces import RoutingEngineProtocol

ENGINE_VERSION = "3.2.0"


class DeterministicRoutingEngine(RoutingEngineProtocol):
    """Deterministic time-dependent evacuation router.

    Mathematical Formulation:
    - Directed multi-graph G = (V, E) where each edge e in E has:
        u(e) -> v(e), distance(e), base_time(e), capacity(e), status(e).
    - Evacuation departure time from zone z:
        T_depart(z) = baseline_mobilization_minutes(z) + baseline_clearance_minutes(z).
    - Congestion ratio per zone:
        C(z) = max(1.0, 1.0 + (population(z) / (min_capacity * 3.0))).
    - Segment traversal duration:
        Delta_t(e, z) = base_time(e) * C(z).
    - Time-Dependent Earliest Arrival Search (FIFO property):
        At current node u with arrival time t:
        Edge e is temporally feasible iff:
          status(e) in {OPEN, CONGESTED, RESTRICTED}
          and e not in blocked_segment_ids
          and (e not in closure_schedule or (t + Delta_t(e, z) + safety_buffer <= closure_schedule[e])).
    - Edge relaxation explores all parallel corridors, pruning closed or closing branches
      and discovering feasible alternative bypasses.
    """

    def compute_routes(
        self,
        zones: list[PopulationZone],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        closure_schedule = segment_closure_times or {}
        blocked_set = set(blocked_segment_ids or [])
        buffer_min = max(0.0, float(safety_buffer_minutes))

        # Build MultiDiGraph strictly respecting from_node -> to_node directionality
        graph = nx.MultiDiGraph()
        segments_by_id: dict[str, RoadSegment] = {}

        for seg in road_segments:
            segments_by_id[seg.segment_id] = seg
            graph.add_edge(
                seg.from_node,
                seg.to_node,
                key=seg.segment_id,
                segment_id=seg.segment_id,
                distance=seg.distance_km,
                base_time=seg.base_travel_minutes,
                capacity=seg.capacity_vehicles_per_hour,
                status=seg.status,
            )

        # Deterministic canonical input digest incorporating ALL material inputs
        canonical_input = {
            "solver": "time_dependent_earliest_arrival_dijkstra_v3",
            "safety_buffer_minutes": buffer_min,
            "zones": [
                {
                    "id": z.zone_id,
                    "pop": z.total_population,
                    "mob": z.baseline_mobilization_minutes,
                    "clr": z.baseline_clearance_minutes,
                }
                for z in sorted(zones, key=lambda z: z.zone_id)
            ],
            "shelters": [
                {"id": s.shelter_id, "node": s.node_id, "cap": s.available_capacity}
                for s in sorted(shelters, key=lambda s: s.shelter_id)
            ],
            "blocked": sorted(blocked_set),
            "closures": [
                {"seg": k, "t": float(v)}
                for k, v in sorted(closure_schedule.items(), key=lambda kv: kv[0])
            ],
            "segments": [
                {
                    "id": s.segment_id,
                    "u": s.from_node,
                    "v": s.to_node,
                    "dist": s.distance_km,
                    "time": s.base_travel_minutes,
                    "cap": s.capacity_vehicles_per_hour,
                    "status": s.status.value,
                }
                for s in sorted(road_segments, key=lambda s: s.segment_id)
            ],
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(UTC)
        engine_run_id = f"eng-02-run-{digest[:12]}"

        route_assessments: list[RouteAssessment] = []
        explanations: list[FeasibilityExplanation] = []

        for zone in sorted(zones, key=lambda z: z.zone_id):
            origin_node = zone.zone_id
            departure_time = zone.baseline_mobilization_minutes + zone.baseline_clearance_minutes

            zone_routes: list[RouteAssessment] = []

            for shelter in sorted(shelters, key=lambda s: s.shelter_id):
                dest_node = shelter.node_id
                route_id = f"RTE-{zone.zone_id}-{shelter.shelter_id}"

                # Run Time-Dependent Earliest-Arrival Dijkstra
                feasible_path_edges: list[RoadSegment] | None = None
                total_transit_min = 0.0
                total_dist_km = 0.0
                congestion_ratio = 1.0

                if origin_node in graph and dest_node in graph:
                    feasible_path_edges, total_transit_min, total_dist_km, congestion_ratio = (
                        self._find_time_feasible_path(
                            graph=graph,
                            origin=origin_node,
                            destination=dest_node,
                            departure_time=departure_time,
                            population=zone.total_population,
                            blocked_set=blocked_set,
                            closure_schedule=closure_schedule,
                            safety_buffer=buffer_min,
                            segments_by_id=segments_by_id,
                        )
                    )

                if feasible_path_edges is not None and len(feasible_path_edges) > 0:
                    # Feasible time-aware route discovered
                    segment_ids = [s.segment_id for s in feasible_path_edges]
                    # Conservative rounding: ceil to 1 decimal place so transit is never understated into a false deadline pass
                    import math
                    cons_transit_min = math.ceil(total_transit_min * 10.0) / 10.0
                    zone_routes.append(
                        RouteAssessment(
                            route_id=route_id,
                            zone_id=zone.zone_id,
                            destination_shelter_id=shelter.shelter_id,
                            segment_ids=segment_ids,
                            total_distance_km=round(total_dist_km, 2),
                            estimated_transit_minutes=cons_transit_min,
                            congestion_factor=round(congestion_ratio, 2),
                            is_available=True,
                            blocked_segments=[],
                            calculation_ref=engine_run_id,
                        )
                    )
                    explanations.append(
                        FeasibilityExplanation(
                            entity_type="route",
                            zone_id=zone.zone_id,
                            shelter_id=shelter.shelter_id,
                            route_id=route_id,
                            is_feasible=True,
                            reason_codes=[],
                            details=f"Time-feasible route via {', '.join(segment_ids)}",
                            calculation_ref=engine_run_id,
                        )
                    )
                    # Also include diagnostic evaluation of the static direct/primary path if it was rejected due to closures
                    diag_segments, diag_dist, diag_time, diag_blocked = self._diagnose_infeasible_path(
                        graph=graph,
                        origin=origin_node,
                        destination=dest_node,
                        departure_time=departure_time,
                        population=zone.total_population,
                        blocked_set=blocked_set,
                        closure_schedule=closure_schedule,
                        safety_buffer=buffer_min,
                        segments_by_id=segments_by_id,
                    )
                    diag_seg_ids = [s.segment_id for s in diag_segments]
                    if diag_blocked and diag_seg_ids != segment_ids:
                        zone_routes.append(
                            RouteAssessment(
                                route_id=f"{route_id}-BLOCKED-PRIMARY",
                                zone_id=zone.zone_id,
                                destination_shelter_id=shelter.shelter_id,
                                segment_ids=diag_seg_ids,
                                total_distance_km=round(diag_dist, 2),
                                estimated_transit_minutes=round(diag_time, 1),
                                congestion_factor=1.0,
                                is_available=False,
                                blocked_segments=sorted(set(diag_blocked)),
                                calculation_ref=engine_run_id,
                            )
                        )
                else:
                    # No feasible route: perform diagnostic search on static graph to explain blockages
                    diag_segments, diag_dist, diag_time, diag_blocked = self._diagnose_infeasible_path(
                        graph=graph,
                        origin=origin_node,
                        destination=dest_node,
                        departure_time=departure_time,
                        population=zone.total_population,
                        blocked_set=blocked_set,
                        closure_schedule=closure_schedule,
                        safety_buffer=buffer_min,
                        segments_by_id=segments_by_id,
                    )
                    blocked_sorted = sorted(set(diag_blocked))
                    zone_routes.append(
                        RouteAssessment(
                            route_id=route_id,
                            zone_id=zone.zone_id,
                            destination_shelter_id=shelter.shelter_id,
                            segment_ids=[s.segment_id for s in diag_segments],
                            total_distance_km=round(diag_dist, 2),
                            estimated_transit_minutes=round(diag_time, 1),
                            congestion_factor=1.0,
                            is_available=False,
                            blocked_segments=blocked_sorted,
                            calculation_ref=engine_run_id,
                        )
                    )
                    reason_codes: list[InfeasibilityReasonCode] = []
                    if not diag_segments:
                        reason_codes.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)
                    else:
                        for entry in blocked_sorted:
                            if entry.startswith("NO_PATH_FOUND"):
                                if InfeasibilityReasonCode.PHYSICAL_DISCONNECTION not in reason_codes:
                                    reason_codes.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)
                                continue
                            raw_seg_id = entry.split("(", 1)[0]
                            seg_opt = segments_by_id.get(raw_seg_id)
                            if (
                                raw_seg_id in blocked_set
                                or (
                                    seg_opt is not None
                                    and seg_opt.status in {RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED}
                                )
                            ) and InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD not in reason_codes:
                                reason_codes.append(InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD)
                            if (
                                "(CLOSES_AT_" in entry or raw_seg_id in closure_schedule
                            ) and InfeasibilityReasonCode.ROAD_CLOSURE_DEADLINE not in reason_codes:
                                reason_codes.append(InfeasibilityReasonCode.ROAD_CLOSURE_DEADLINE)
                        if not reason_codes:
                            reason_codes.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)
                    explanations.append(
                        FeasibilityExplanation(
                            entity_type="route",
                            zone_id=zone.zone_id,
                            shelter_id=shelter.shelter_id,
                            route_id=route_id,
                            is_feasible=False,
                            reason_codes=reason_codes,
                            details=f"No time-feasible route; blocked/closed segments: {', '.join(blocked_sorted) if blocked_sorted else 'none (disconnected)'}",
                            calculation_ref=engine_run_id,
                        )
                    )

            # Sort routes: available first, then lowest transit time, then distance, then route ID
            zone_routes.sort(
                key=lambda r: (
                    not r.is_available,
                    r.estimated_transit_minutes,
                    r.total_distance_km,
                    r.route_id,
                )
            )
            route_assessments.extend(zone_routes)

        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.ROUTING_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )

        self.last_explanations = explanations
        return route_assessments, receipt

    def _find_time_feasible_path(
        self,
        graph: nx.MultiDiGraph,
        origin: str,
        destination: str,
        departure_time: float,
        population: int,
        blocked_set: set[str],
        closure_schedule: dict[str, float],
        safety_buffer: float,
        segments_by_id: dict[str, RoadSegment],
    ) -> tuple[list[RoadSegment] | None, float, float, float]:
        """Finds earliest-arrival path incorporating temporal closure checks during edge relaxation."""
        # Priority queue entries:
        # (current_time, total_distance, node, path_keys, path_segments, min_capacity)
        # Tie-breaker counter for deterministic ordering
        counter = 0
        pq: list[tuple[float, float, int, str, list[str], list[RoadSegment], int]] = []
        heapq.heappush(pq, (departure_time, 0.0, counter, origin, [], [], 100000))

        # Best arrival time per node
        best_arrival: dict[str, float] = {origin: departure_time}

        while pq:
            curr_time, curr_dist, _, curr_node, path_keys, path_segments, min_cap = heapq.heappop(pq)

            if curr_node == destination:
                congestion_ratio = max(1.0, 1.0 + (population / (max(1, min_cap) * 3.0)))
                # Transit minutes is exactly the difference between destination arrival and departure time.
                # Congestion is already accumulated per-segment during edge relaxation; do not multiply again!
                total_transit = curr_time - departure_time
                return path_segments, total_transit, curr_dist, congestion_ratio

            # If we already found a faster way to this node, skip
            if curr_time > best_arrival.get(curr_node, float("inf")):
                continue

            # Explore outgoing directed edges
            if curr_node not in graph:
                continue

            for neighbor in sorted(graph.neighbors(curr_node)):
                edge_dict = graph.get_edge_data(curr_node, neighbor)
                if not edge_dict:
                    continue

                for seg_key in sorted(edge_dict.keys()):
                    edge_data = edge_dict[seg_key]
                    seg_id = edge_data["segment_id"]

                    # 1. Status check: must be open / congested / restricted
                    if seg_id in blocked_set or edge_data["status"] in (
                        RoadSegmentStatus.CLOSED,
                        RoadSegmentStatus.FLOODED,
                    ):
                        continue

                    seg = segments_by_id.get(seg_id)
                    if not seg:
                        continue

                    # Congestion-adjusted duration for this segment
                    edge_cong_ratio = max(1.0, 1.0 + (population / (max(1, seg.capacity_vehicles_per_hour) * 3.0)))
                    edge_time = seg.base_travel_minutes * edge_cong_ratio
                    exit_time = curr_time + edge_time

                    # 2. Time-aware check: does edge close before or during traversal?
                    if seg_id in closure_schedule:
                        close_time = closure_schedule[seg_id]
                        if exit_time + safety_buffer > close_time:
                            # Prune: closes before vehicle exits with safety buffer!
                            continue

                    next_dist = curr_dist + seg.distance_km
                    next_min_cap = min(min_cap, seg.capacity_vehicles_per_hour)

                    if exit_time < best_arrival.get(neighbor, float("inf")):
                        best_arrival[neighbor] = exit_time
                        counter += 1
                        heapq.heappush(
                            pq,
                            (
                                exit_time,
                                next_dist,
                                counter,
                                neighbor,
                                path_keys + [seg_id],
                                path_segments + [seg],
                                next_min_cap,
                            ),
                        )

        return None, 0.0, 0.0, 1.0

    def _diagnose_infeasible_path(
        self,
        graph: nx.MultiDiGraph,
        origin: str,
        destination: str,
        departure_time: float,
        population: int,
        blocked_set: set[str],
        closure_schedule: dict[str, float],
        safety_buffer: float,
        segments_by_id: dict[str, RoadSegment],
    ) -> tuple[list[RoadSegment], float, float, list[str]]:
        """Diagnostic path search over full topology to explain which segments blocked the corridor."""
        if origin not in graph or destination not in graph:
            return [], 0.0, 0.0, ["NO_PHYSICAL_CONNECTIVITY"]

        try:
            # Shortest topological path ignoring availability
            node_path = nx.shortest_path(graph, source=origin, target=destination, weight="base_time")
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            return [], 0.0, 0.0, ["NO_PHYSICAL_CONNECTIVITY"]

        diag_segments: list[RoadSegment] = []
        diag_blocked: list[str] = []
        total_dist = 0.0
        total_time = 0.0
        curr_t = departure_time

        for i in range(len(node_path) - 1):
            u, v = node_path[i], node_path[i + 1]
            edge_dict = graph.get_edge_data(u, v)
            best_key = min(edge_dict.keys(), key=lambda k: (edge_dict[k]["base_time"], k))
            seg = segments_by_id[best_key]
            diag_segments.append(seg)
            total_dist += seg.distance_km

            edge_cong_ratio = max(1.0, 1.0 + (population / (max(1, seg.capacity_vehicles_per_hour) * 3.0)))
            edge_time = seg.base_travel_minutes * edge_cong_ratio
            total_time += edge_time

            exit_t = curr_t + edge_time
            curr_t = exit_t

            if seg.segment_id in blocked_set or seg.status in (RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED):
                diag_blocked.append(seg.segment_id)
            elif seg.segment_id in closure_schedule:
                close_t = closure_schedule[seg.segment_id]
                if exit_t + safety_buffer > close_t:
                    diag_blocked.append(f"{seg.segment_id}(CLOSES_AT_{close_t}M_BEFORE_EXIT_{round(exit_t, 1)}M)")

        if not diag_blocked:
            diag_blocked.append("INSUFFICIENT_TIMING_MARGIN")

        return diag_segments, total_dist, total_time, diag_blocked
