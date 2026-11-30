"""ENG-02: Deterministic Evacuation Graph & Routing Engine."""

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

ENGINE_VERSION = "3.0.0"


class DeterministicRoutingEngine(RoutingEngineProtocol):
    """Deterministic implementation of ENG-02 using NetworkX.

    Computes primary and fallback evacuation corridors across road network graphs,
    strictly identifying blocked/flooded segments and never hallucinating routes.
    """

    def compute_routes(
        self,
        zones: list[PopulationZone],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        blocked_segment_ids: list[str],
    ) -> tuple[list[RouteAssessment], EngineCalculationReceipt]:
        blocked_set = set(blocked_segment_ids or [])
        # Add road segments inherently closed/flooded
        for seg in road_segments:
            if seg.status in (RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED):
                blocked_set.add(seg.segment_id)

        # Build graphs
        full_graph = nx.DiGraph()
        available_graph = nx.DiGraph()

        # Track segment metadata
        segments_by_edge: dict[tuple[str, str], RoadSegment] = {}
        for seg in road_segments:
            # Bidirectional traversability for evacuation corridors
            edges = [
                (seg.from_node, seg.to_node),
                (seg.to_node, seg.from_node),
            ]
            for u, v in edges:
                full_graph.add_edge(
                    u,
                    v,
                    segment_id=seg.segment_id,
                    weight=seg.base_travel_minutes,
                    distance=seg.distance_km,
                    capacity=seg.capacity_vehicles_per_hour,
                )
                segments_by_edge[(u, v)] = seg

                if seg.segment_id not in blocked_set:
                    available_graph.add_edge(
                        u,
                        v,
                        segment_id=seg.segment_id,
                        weight=seg.base_travel_minutes,
                        distance=seg.distance_km,
                        capacity=seg.capacity_vehicles_per_hour,
                    )

        # Deterministic input digest
        canonical_input = {
            "zones": sorted([z.zone_id for z in zones]),
            "shelters": sorted([s.shelter_id for s in shelters]),
            "blocked": sorted(list(blocked_set)),
            "segments": sorted(
                [
                    {
                        "id": s.segment_id,
                        "u": s.from_node,
                        "v": s.to_node,
                        "dist": s.distance_km,
                        "time": s.base_travel_minutes,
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

            # Evaluate paths to each open shelter
            zone_routes: list[RouteAssessment] = []

            for shelter in shelters:
                dest_node = shelter.node_id
                route_id = f"RTE-{zone.zone_id}-{shelter.shelter_id}"

                # 1. Try available graph first
                path_nodes: list[str] | None = None
                is_available = False
                blocked_on_route: list[str] = []

                if origin_node in available_graph and dest_node in available_graph:
                    try:
                        path_nodes = nx.shortest_path(
                            available_graph,
                            source=origin_node,
                            target=dest_node,
                            weight="weight",
                        )
                        is_available = True
                    except (nx.NetworkXNoPath, nx.NodeNotFound):
                        path_nodes = None

                # 2. If no available path, find what blocked it on the full graph
                if path_nodes is None:
                    if origin_node in full_graph and dest_node in full_graph:
                        try:
                            path_nodes = nx.shortest_path(
                                full_graph,
                                source=origin_node,
                                target=dest_node,
                                weight="weight",
                            )
                        except (nx.NetworkXNoPath, nx.NodeNotFound):
                            path_nodes = None

                # Extract edge segments and metrics
                if path_nodes and len(path_nodes) > 1:
                    path_segments: list[str] = []
                    total_dist = 0.0
                    total_time = 0.0

                    for i in range(len(path_nodes) - 1):
                        u, v = path_nodes[i], path_nodes[i + 1]
                        seg = segments_by_edge.get((u, v))
                        if seg:
                            path_segments.append(seg.segment_id)
                            total_dist += seg.distance_km
                            total_time += seg.base_travel_minutes
                            if seg.segment_id in blocked_set:
                                blocked_on_route.append(seg.segment_id)

                    # Congestion factor scales if zone population is high relative to road capacity
                    min_cap = min(
                        [
                            segments_by_edge[(path_nodes[i], path_nodes[i + 1])].capacity_vehicles_per_hour
                            for i in range(len(path_nodes) - 1)
                            if (path_nodes[i], path_nodes[i + 1]) in segments_by_edge
                        ]
                        or [1000]
                    )
                    congestion_ratio = round(max(1.0, 1.0 + (zone.total_population / (min_cap * 3.0))), 2)
                    transit_minutes = round(total_time * congestion_ratio, 1)

                    zone_routes.append(
                        RouteAssessment(
                            route_id=route_id,
                            zone_id=zone.zone_id,
                            destination_shelter_id=shelter.shelter_id,
                            segment_ids=path_segments,
                            total_distance_km=round(total_dist, 2),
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

            # Prioritize available routes with shortest transit time
            zone_routes.sort(key=lambda r: (not r.is_available, r.estimated_transit_minutes))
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
