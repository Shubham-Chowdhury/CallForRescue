"""Unit and benchmark tests for ENG-02 (Routing Engine)."""

from tts_contracts import (
    EngineId,
    GeoPoint,
    PopulationZone,
    RoadSegment,
    RoadSegmentStatus,
    ShelterFacility,
)
from tts_engines import DeterministicRoutingEngine, RoutingEngineProtocol


def _make_sample_network() -> tuple[list[PopulationZone], list[RoadSegment], list[ShelterFacility]]:
    zones = [
        PopulationZone(
            zone_id="ZONE-ORIGIN",
            name="Origin Zone",
            centroid=GeoPoint(lat=26.0, lon=91.0),
            total_population=2000,
            vulnerable_population=300,
            critical_facilities=[],
            baseline_mobilization_minutes=15.0,
            baseline_clearance_minutes=20.0,
        )
    ]

    # Directed road segments: from ZONE-ORIGIN -> NODE-JCT -> NODE-SHELTER
    segments = [
        RoadSegment(
            segment_id="SEG-1-PRIMARY",
            from_node="ZONE-ORIGIN",
            to_node="NODE-JCT",
            distance_km=5.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="SEG-2-PRIMARY",
            from_node="NODE-JCT",
            to_node="NODE-SHELTER",
            distance_km=10.0,
            base_travel_minutes=15.0,
            capacity_vehicles_per_hour=1200,
            status=RoadSegmentStatus.OPEN,
        ),
        RoadSegment(
            segment_id="SEG-3-FALLBACK",
            from_node="ZONE-ORIGIN",
            to_node="NODE-SHELTER",
            distance_km=25.0,
            base_travel_minutes=40.0,
            capacity_vehicles_per_hour=800,
            status=RoadSegmentStatus.OPEN,
        ),
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-SAFE-01",
            name="Community Relief Shelter",
            node_id="NODE-SHELTER",
            location=GeoPoint(lat=26.1, lon=91.1),
            total_capacity=5000,
            occupied_capacity=500,
            available_capacity=4500,
            has_medical_support=True,
            has_backup_power=True,
        )
    ]
    return zones, segments, shelters


def test_routing_engine_protocol_and_open_path() -> None:
    engine = DeterministicRoutingEngine()
    assert isinstance(engine, RoutingEngineProtocol)

    zones, segments, shelters = _make_sample_network()
    routes, receipt = engine.compute_routes(zones, segments, shelters, blocked_segment_ids=[])

    assert len(routes) >= 1
    assert receipt.engine_id == EngineId.ROUTING_ENGINE
    assert receipt.deterministic is True

    route = routes[0]
    assert route.is_available is True
    assert route.segment_ids == ["SEG-1-PRIMARY", "SEG-2-PRIMARY"]
    assert route.total_distance_km == 15.0
    assert route.estimated_transit_minutes >= 25.0
    assert route.congestion_factor >= 1.0
    assert len(route.blocked_segments) == 0
    assert route.calculation_ref == receipt.engine_run_id


def test_routing_engine_road_closing_during_traversal() -> None:
    """Regression test for Step 4: Route becomes unavailable if a segment closes before traversal exit."""
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Departure time = mob (15) + clr (20) = 35.0 min
    # Segment 1 entry = 35.0, exit = 45.0.
    # Segment 2 entry = 45.0, exit = 60.0.
    # If Segment 2 closes at t=50.0 min, vehicle cannot exit in time!
    closure_schedule = {"SEG-2-PRIMARY": 50.0}

    routes, _ = engine.compute_routes(
        zones,
        segments,
        shelters,
        blocked_segment_ids=[],
        segment_closure_times=closure_schedule,
    )

    # Primary route must be rejected due to closure during traversal
    primary_route = next(r for r in routes if r.segment_ids == ["SEG-1-PRIMARY", "SEG-2-PRIMARY"])
    assert primary_route.is_available is False
    assert any("CLOSES_AT_50.0M" in b for b in primary_route.blocked_segments)


def test_routing_engine_parallel_road_segments() -> None:
    """Regression test for parallel segments between same nodes."""
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Add parallel segment between NODE-JCT and NODE-SHELTER with faster transit
    parallel_seg = RoadSegment(
        segment_id="SEG-2-EXPRESSWAY",
        from_node="NODE-JCT",
        to_node="NODE-SHELTER",
        distance_km=9.0,
        base_travel_minutes=8.0,  # 8 min vs 15 min for SEG-2-PRIMARY
        capacity_vehicles_per_hour=2500,
        status=RoadSegmentStatus.OPEN,
    )
    segments_with_parallel = segments + [parallel_seg]

    routes, _ = engine.compute_routes(zones, segments_with_parallel, shelters, blocked_segment_ids=[])
    best_route = routes[0]
    assert best_route.is_available is True
    assert "SEG-2-EXPRESSWAY" in best_route.segment_ids


def test_routing_engine_directed_road_restriction() -> None:
    """Regression test: Cannot traverse against road direction."""
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Invert SEG-1-PRIMARY direction (NODE-JCT -> ZONE-ORIGIN instead of origin to junction)
    inverted_segments = [
        RoadSegment(
            segment_id="SEG-1-PRIMARY",
            from_node="NODE-JCT",
            to_node="ZONE-ORIGIN",  # Backwards!
            distance_km=5.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        ),
        segments[1],
        # Drop fallback so there is no alternative
    ]

    routes, _ = engine.compute_routes(zones, inverted_segments, shelters, blocked_segment_ids=[])
    assert len(routes) == 1
    assert routes[0].is_available is False
    assert "NO_PHYSICAL_CONNECTIVITY" in routes[0].blocked_segments


def test_routing_engine_digest_sensitivity() -> None:
    """Changing road capacity or status changes input digest."""
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    _, receipt_1 = engine.compute_routes(zones, segments, shelters, blocked_segment_ids=[])
    _, receipt_2 = engine.compute_routes(zones, segments, shelters, blocked_segment_ids=["SEG-1-PRIMARY"])

    assert receipt_1.input_digest != receipt_2.input_digest
