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


def test_routing_engine_dynamic_blockage_and_fallback() -> None:
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Block SEG-1-PRIMARY dynamically
    routes, _ = engine.compute_routes(
        zones, segments, shelters, blocked_segment_ids=["SEG-1-PRIMARY"]
    )
    assert len(routes) >= 1

    # Should fall back to SEG-3-FALLBACK which is open
    avail = [r for r in routes if r.is_available]
    assert len(avail) >= 1
    fallback = avail[0]
    assert fallback.segment_ids == ["SEG-3-FALLBACK"]
    assert fallback.total_distance_km == 25.0


def test_routing_engine_all_routes_blocked() -> None:
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Block both primary and fallback segments
    routes, _ = engine.compute_routes(
        zones,
        segments,
        shelters,
        blocked_segment_ids=["SEG-1-PRIMARY", "SEG-3-FALLBACK"],
    )
    assert len(routes) >= 1
    route = routes[0]
    assert route.is_available is False
    assert len(route.blocked_segments) >= 1


def test_routing_engine_physically_disconnected_graph() -> None:
    engine = DeterministicRoutingEngine()
    zones, segments, shelters = _make_sample_network()

    # Completely disconnected road segment list
    routes, _ = engine.compute_routes(zones, [], shelters, blocked_segment_ids=[])
    assert len(routes) == 1
    assert routes[0].is_available is False
    assert "NO_PHYSICAL_CONNECTIVITY" in routes[0].blocked_segments
