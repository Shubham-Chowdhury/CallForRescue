"""Unit and benchmark tests for ENG-03 (Time-to-Safety Margin Engine)."""

from tts_contracts import (
    EngineId,
    GeoPoint,
    HazardImpactResult,
    PopulationZone,
    RouteAssessment,
    ShelterAllocation,
    ZoneEvacuationStatus,
)
from tts_engines import DeterministicTTSEngine, TimeToSafetyEngineProtocol


def _make_sample_tts_inputs(
    impact_min: float,
    transit_min: float,
    is_available: bool = True,
) -> tuple[list[PopulationZone], list[HazardImpactResult], list[RouteAssessment]]:
    zones = [
        PopulationZone(
            zone_id="ZONE-TEST-01",
            name="Test Zone",
            centroid=GeoPoint(lat=26.0, lon=91.0),
            total_population=1000,
            vulnerable_population=100,
            critical_facilities=[],
            baseline_mobilization_minutes=15.0,
            baseline_clearance_minutes=20.0,
        )
    ]

    impacts = [
        HazardImpactResult(
            zone_id="ZONE-TEST-01",
            time_to_impact_minutes=impact_min,
            hazard_severity_index=0.8,
            impact_level="HIGH",
            calculation_ref="eng-01-dummy-receipt",
        )
    ]

    routes = [
        RouteAssessment(
            route_id="RTE-TEST-01",
            zone_id="ZONE-TEST-01",
            destination_shelter_id="SHLT-01",
            segment_ids=["SEG-A", "SEG-B"],
            total_distance_km=10.0,
            estimated_transit_minutes=transit_min,
            congestion_factor=1.0,
            is_available=is_available,
            blocked_segments=[] if is_available else ["SEG-A"],
            calculation_ref="eng-02-dummy-receipt",
        )
    ]
    return zones, impacts, routes


def test_tts_engine_protocol_and_safe_margin() -> None:
    engine = DeterministicTTSEngine()
    assert isinstance(engine, TimeToSafetyEngineProtocol)

    # mobilization=15, clearance=20, transit=25, buffer=10 -> TTS = 70.0
    # impact=100.0 -> margin = +30.0 (>= 15.0 -> SAFE_MARGIN)
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=100.0, transit_min=25.0)
    results, receipt = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)

    assert len(results) == 1
    assert receipt.engine_id == EngineId.TTS_ENGINE
    res = results[0]
    assert res.time_to_safety_minutes == 70.0
    assert res.safety_margin_minutes == 30.0
    assert res.evacuation_status == ZoneEvacuationStatus.SAFE_MARGIN
    assert res.recommended_route_id == "RTE-TEST-01"


def test_tts_engine_tight_margin_classification() -> None:
    engine = DeterministicTTSEngine()
    # TTS = 15+20+25+10 = 70.0. Impact = 78.0 -> margin = +8.0 (0 <= margin < 15 -> TIGHT_MARGIN)
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=78.0, transit_min=25.0)
    results, _ = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)

    assert results[0].safety_margin_minutes == 8.0
    assert results[0].evacuation_status == ZoneEvacuationStatus.TIGHT_MARGIN


def test_tts_engine_critical_deficit_classification() -> None:
    engine = DeterministicTTSEngine()
    # TTS = 70.0. Impact = 62.0 -> margin = -8.0 (-15 <= margin < 0 -> CRITICAL_DEFICIT)
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=62.0, transit_min=25.0)
    results, _ = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)

    assert results[0].safety_margin_minutes == -8.0
    assert results[0].evacuation_status == ZoneEvacuationStatus.CRITICAL_DEFICIT


def test_tts_engine_shelter_in_place_due_to_severe_deficit() -> None:
    engine = DeterministicTTSEngine()
    # TTS = 70.0. Impact = 40.0 -> margin = -30.0 (< -15.0 -> SHELTER_IN_PLACE_REQUIRED)
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=40.0, transit_min=25.0)
    results, _ = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)

    assert results[0].safety_margin_minutes == -30.0
    assert results[0].evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED


def test_tts_engine_shelter_in_place_due_to_blocked_route() -> None:
    engine = DeterministicTTSEngine()
    # Route is not available
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=200.0, transit_min=25.0, is_available=False)
    results, _ = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)

    assert results[0].evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
    assert results[0].recommended_route_id is None


def test_tts_route_and_assigned_shelter_alignment() -> None:
    """Step 6: Recommended route MUST match destination shelter of actual assignment."""
    engine = DeterministicTTSEngine()

    zones = [
        PopulationZone(
            zone_id="ZONE-MULTI",
            name="Multi-route Zone",
            centroid=GeoPoint(lat=26.0, lon=91.0),
            total_population=500,
            vulnerable_population=50,
            baseline_mobilization_minutes=10.0,
            baseline_clearance_minutes=10.0,
        )
    ]

    impacts = [
        HazardImpactResult(
            zone_id="ZONE-MULTI",
            time_to_impact_minutes=100.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="eng-01-dummy",
        )
    ]

    # Two available routes: one to SHLT-A, one to SHLT-B
    routes = [
        RouteAssessment(
            route_id="RTE-TO-A",
            zone_id="ZONE-MULTI",
            destination_shelter_id="SHLT-A",
            segment_ids=["SEG-A"],
            total_distance_km=5.0,
            estimated_transit_minutes=10.0,
            congestion_factor=1.0,
            is_available=True,
            calculation_ref="eng-02-dummy",
        ),
        RouteAssessment(
            route_id="RTE-TO-B",
            zone_id="ZONE-MULTI",
            destination_shelter_id="SHLT-B",
            segment_ids=["SEG-B"],
            total_distance_km=8.0,
            estimated_transit_minutes=15.0,
            congestion_factor=1.0,
            is_available=True,
            calculation_ref="eng-02-dummy",
        ),
    ]

    # Suppose optimizer assigned ZONE-MULTI to SHLT-B (e.g. because A was full)
    allocations = [
        ShelterAllocation(
            shelter_id="SHLT-B",
            zone_id="ZONE-MULTI",
            assigned_population=500,
            shelter_available_capacity=1000,
            utilization_ratio=0.5,
            unassigned_overflow=0,
            calculation_ref="eng-04-dummy",
        )
    ]

    results, _ = engine.compute_tts_margins(
        zones, impacts, routes, safety_buffer_minutes=10.0, shelter_allocations=allocations
    )

    # Must align with SHLT-B!
    assert results[0].recommended_route_id == "RTE-TO-B"


def test_tts_engine_digest_sensitivity() -> None:
    """Changing safety buffer changes calculation digest."""
    engine = DeterministicTTSEngine()
    zones, impacts, routes = _make_sample_tts_inputs(impact_min=100.0, transit_min=25.0)

    _, r1 = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=10.0)
    _, r2 = engine.compute_tts_margins(zones, impacts, routes, safety_buffer_minutes=15.0)

    assert r1.input_digest != r2.input_digest
    assert r1.engine_run_id != r2.engine_run_id
