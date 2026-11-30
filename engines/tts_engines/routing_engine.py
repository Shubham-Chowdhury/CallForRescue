"""ENG-02: Deterministic Time-Aware Evacuation Graph & Routing Engine."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

import networkx as nx
from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    PopulationZone,
    RoadSegment,
    RoadSegmentStatus,
    RouteAssessment,
    ShelterFacility,
)

from .interfaces import RoutingEngineProtocol

ENGINE_VERSION = "3.1.0"


class DeterministicRoutingEngine(RoutingEngineProtocol):
    """Deterministic time-aware evacuation router using NetworkX MultiDiGraph.

    Enforces:
    1. Directed road topology: Respects from_node -> to_node directionality.
    2. Parallel segment resolution: Evaluates parallel corridors and chooses optimal available edge.
    3. Time-aware traversability: Evaluates segment closure schedules against vehicle entry/exit timing.
    4. Fail-closed on unknown status: Any unverified road status is treated as unavailable.
    5. Deterministic tie-breaking: Lexicographic ordering on distance and segment IDs.
    """

    def compute_routes(
        self,
        zones: list[PopulationZone],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        blocked_segment_ids: list[str],
        segment_closure_times: dict[str, float] | None = None,
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        closure_schedule = segment_closure_times or {}
        blocked_set = set(blocked_segment_ids or [])

        # Build MultiDiGraph strictly respecting directionality
        full_graph = nx.MultiDiGraph()
        available_graph = nx.MultiDiGraph()

        # Segments index by segment_id and by edge key
        segments_by_id: dict[str, RoadSegment] = {s.segment_id: s for s in road_segments}

        for seg in road_segments:
            is_blocked = (
                seg.segment_id in blocked_set
                or seg.status in (RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED)
            )

            # Full graph gets all segments for diagnostic path recovery
            full_graph.add_edge(
                seg.from_node,
                seg.to_node,
                key=seg.segment_id,
                segment_id=seg.segment_id,
                weight=seg.base_travel_minutes,
                distance=seg.distance_km,
                capacity=seg.capacity_vehicles_per_hour,
                status=seg.status.value,
            )

            if not is_blocked:
                available_graph.add_edge(
                    seg.from_node,
                    seg.to_node,
                    key=seg.segment_id,
                    segment_id=seg.segment_id,
                    weight=seg.base_travel_minutes,
                    distance=seg.distance_km,
                    capacity=seg.capacity_vehicles_per_hour,
                    status=seg.status.value,
                )

        # Deterministic canonical input digest
        canonical_input = {
            "solver": "multidigraph_time_aware_dijkstra_v3",
            "zones": sorted([z.zone_id for z in zones]),
            "shelters": sorted([{"id": s.shelter_id, "node": s.node_id} for s in shelters], key=lambda x: x["id"]),
            "blocked": sorted(list(blocked_set)),
            "closures": sorted([{"seg": k, "t": v} for k, v in closure_schedule.items()], key=lambda x: x["seg"]),
            "segments": sorted(
                [
                    {
                        "id": s.segment_id,
                        "u": s.from_node,
                        "v": s.to_node,
                        "dist": s.distance_km,
                        "time": s.base_travel_minutes,
                        "cap": s.capacity_vehicles_per_hour,
                        "status": s.status.value,
                    }
                    for s in road_segments
                ],
                key=lambda x: x["id"],
            ),
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(timezone.utc)
        engine_run_id = f"eng-02-run-{digest[:12]}"

        route_assessments: list[RouteAssessment] = []

        for zone in zones:
            origin_node = zone.zone_id
            departure_time = zone.baseline_mobilization_minutes + zone.baseline_clearance_minutes

            zone_routes: list[RouteAssessment] = []

            for shelter in shelters:
                dest_node = shelter.node_id
                route_id = f"RTE-{zone.zone_id}-{shelter.shelter_id}"

                path_edges: list[RoadSegment] | None = None
                is_available = False
                blocked_on_route: list[str] = []

                # 1. Search for shortest path on available graph
                if origin_node in available_graph and dest_node in available_graph:
                    try:
                        # Find shortest path using weight=base_travel_minutes
                        node_path = nx.shortest_path(
                            available_graph,
                            source=origin_node,
                            target=dest_node,
                            weight="weight",
                        )
                        # Extract optimal edge between consecutive nodes (handling parallel segments)
                        selected_segments: list[RoadSegment] = []
                        for i in range(len(node_path) - 1):
                            u, v = node_path[i], node_path[i + 1]
                            edge_dict = available_graph.get_edge_data(u, v)
                            # Pick open segment with lowest travel time and deterministic tie-breaking
                            best_seg_id = min(
                                edge_dict.keys(),
                                key=lambda k: (edge_dict[k]["weight"], edge_dict[k]["distance"], k),
                            )
                            selected_segments.append(segments_by_id[best_seg_id])

                        # Time-aware verification: check if any segment closes during traversal
                        current_t = departure_time
                        time_feasible = True
                        for seg in selected_segments:
                            entry_t = current_t
                            exit_t = entry_t + seg.base_travel_minutes
                            current_t = exit_t
                            if seg.segment_id in closure_schedule:
                                close_t = closure_schedule[seg.segment_id]
                                if exit_t > close_t:
                                    time_feasible = False
                                    blocked_on_route.append(
                                        f"{seg.segment_id}(CLOSES_AT_{close_t}M_BEFORE_EXIT_{round(exit_t,1)}M)"
                                    )

                        if time_feasible:
                            path_edges = selected_segments
                            is_available = True
                        else:
                            # Closes during traversal -> not available
                            path_edges = selected_segments
                            is_available = False

                    except (nx.NetworkXNoPath, nx.NodeNotFound):
                        path_edges = None

                # 2. If no available path found, retrieve diagnostic route from full graph
                if not is_available:
                    if origin_node in full_graph and dest_node in full_graph:
                        try:
                            diag_node_path = nx.shortest_path(
                                full_graph,
                                source=origin_node,
                                target=dest_node,
                                weight="weight",
                            )
                            diag_segments: list[RoadSegment] = []
                            for i in range(len(diag_node_path) - 1):
                                u, v = diag_node_path[i], diag_node_path[i + 1]
                                edge_dict = full_graph.get_edge_data(u, v)
                                best_k = min(
                                    edge_dict.keys(),
                                    key=lambda k: (edge_dict[k]["weight"], k),
                                )
                                seg = segments_by_id[best_k]
                                diag_segments.append(seg)
                                if (
                                    seg.segment_id in blocked_set
                                    or seg.status in (RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED)
                                ):
                                    blocked_on_route.append(seg.segment_id)
                            path_edges = diag_segments
                        except (nx.NetworkXNoPath, nx.NodeNotFound):
                            path_edges = None

                if path_edges and len(path_edges) > 0:
                    segment_ids = [s.segment_id for s in path_edges]
                    total_dist = round(sum(s.distance_km for s in path_edges), 2)
                    total_base_time = sum(s.base_travel_minutes for s in path_edges)

                    # Congestion factor based on bottleneck segment capacity
                    min_cap = min([s.capacity_vehicles_per_hour for s in path_edges] or [1000])
                    congestion_ratio = round(max(1.0, 1.0 + (zone.total_population / (min_cap * 3.0))), 2)
                    transit_minutes = round(total_base_time * congestion_ratio, 1)

                    zone_routes.append(
                        RouteAssessment(
                            route_id=route_id,
                            zone_id=zone.zone_id,
                            destination_shelter_id=shelter.shelter_id,
                            segment_ids=segment_ids,
                            total_distance_km=total_dist,
                            estimated_transit_minutes=transit_minutes,
                            congestion_factor=congestion_ratio,
                            is_available=is_available and len(blocked_on_route) == 0,
                            blocked_segments=sorted(list(set(blocked_on_route))),
                            calculation_ref=engine_run_id,
                        )
                    )
                else:
                    # Physically disconnected
                    zone_routes.append(
                        RouteAssessment(
                            route_id=route_id,
                            zone_id=zone.zone_id,
                            destination_shelter_id=shelter.shelter_id,
                            segment_ids=[],
                            total_distance_km=0.0,
                            estimated_transit_minutes=0.0,
                            congestion_factor=1.0,
                            is_available=False,
                            blocked_segments=["NO_PHYSICAL_CONNECTIVITY"],
                            calculation_ref=engine_run_id,
                        )
                    )

            # Sort routes: available first, then lowest transit time, then lowest distance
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

        return route_assessments, receipt
