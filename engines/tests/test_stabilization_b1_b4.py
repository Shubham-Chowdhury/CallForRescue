"""Functional Stabilization Regression Tests (Developer B — B1, B2, B3, B4)."""

from __future__ import annotations

import json
from pathlib import Path

from tts_contracts import (
    GeoPoint,
    HazardImpactResult,
    PopulationZone,
    RoadSegment,
    RoadSegmentStatus,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    ShelterFacility,
    ZoneEvacuationStatus,
)
from tts_engines import (
    DeterministicRoutingEngine,
    DeterministicShelterEngine,
    DeterministicTTSEngine,
    InfeasibilityReasonCode,
)
from tts_engines.geospatial import load_and_validate_geospatial_overlay


def _make_zone(zone_id: str = "Z1", mob: float = 25.0, clr: float = 35.0, pop: int = 1000) -> PopulationZone:
    return PopulationZone(
        zone_id=zone_id,
        name=f"Zone {zone_id}",
        centroid=GeoPoint(lat=27.48, lon=94.90),
        total_population=pop,
        vulnerable_population=min(100, pop),
        baseline_mobilization_minutes=mob,
        baseline_clearance_minutes=clr,
    )


def _make_shelter(shelter_id: str = "S1", node_id: str = "N_S1", cap: int = 2000) -> ShelterFacility:
    return ShelterFacility(
        shelter_id=shelter_id,
        name=f"Shelter {shelter_id}",
        node_id=node_id,
        location=GeoPoint(lat=27.60, lon=95.02),
        total_capacity=cap,
        occupied_capacity=0,
        available_capacity=cap,
    )


def test_b1_unavailable_route_does_not_treat_missing_transit_as_zero() -> None:
    """B1: When no feasible route exists, transit/TTS/margin must be None, preserving preparation time."""
    zone = _make_zone("Z_COAST", mob=25.0, clr=35.0)
    impact = HazardImpactResult(
        zone_id="Z_COAST",
        time_to_impact_minutes=150.0,
        hazard_severity_index=0.8,
        impact_level="HIGH",
        calculation_ref="eng-01-test01",
    )
    blocked_route = RouteAssessment(
        route_id="RTE-Z_COAST-S1",
        zone_id="Z_COAST",
        destination_shelter_id="S1",
        segment_ids=["SEG-1"],
        total_distance_km=10.0,
        estimated_transit_minutes=30.0,
        congestion_factor=1.0,
        is_available=False,
        blocked_segments=["SEG-1"],
        calculation_ref="eng-02-test01",
    )
    alloc = ShelterAllocation(
        shelter_id="S1",
        zone_id="Z_COAST",
        assigned_population=0,
        shelter_available_capacity=2000,
        utilization_ratio=0.0,
        unassigned_overflow=1000,
        calculation_ref="eng-04-test01",
    )

    tts_engine = DeterministicTTSEngine()
    honest, receipt = tts_engine.compute_tts_honest(
        zones=[zone],
        hazard_impacts=[impact],
        routes=[blocked_route],
        safety_buffer_minutes=5.0,
        shelter_allocations=[alloc],
    )
    assert len(honest) == 1
    res = honest[0]
    assert res.mobilization_minutes == 25.0
    assert res.clearance_minutes == 35.0
    assert res.preparation_minutes == 60.0
    assert res.transit_minutes is None
    assert res.time_to_safety_minutes is None
    assert res.safety_margin_minutes is None
    assert res.evacuation_timing_available is False
    assert res.evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
    assert InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD in res.infeasibility_reasons
    assert res.calculation_ref == receipt.engine_run_id


def test_b1_missing_hazard_marks_margin_unavailable() -> None:
    """B1: Missing or UNKNOWN_HAZARD signal marks impact and margin as None."""
    zone = _make_zone("Z_MISS", mob=20.0, clr=30.0)
    open_route = RouteAssessment(
        route_id="RTE-Z_MISS-S1",
        zone_id="Z_MISS",
        destination_shelter_id="S1",
        segment_ids=["SEG-1"],
        total_distance_km=10.0,
        estimated_transit_minutes=20.0,
        congestion_factor=1.0,
        is_available=True,
        blocked_segments=[],
        calculation_ref="eng-02-test02",
    )
    tts_engine = DeterministicTTSEngine()
    honest, _ = tts_engine.compute_tts_honest(
        zones=[zone],
        hazard_impacts=[],
        routes=[open_route],
        safety_buffer_minutes=5.0,
    )
    res = honest[0]
    assert res.preparation_minutes == 50.0
    assert res.time_to_impact_minutes is None
    assert res.safety_margin_minutes is None
    assert res.evacuation_timing_available is False
    assert InfeasibilityReasonCode.MISSING_REQUIRED_DATA in res.infeasibility_reasons


def test_b1_disconnected_zone_and_insufficient_capacity_honest_outputs() -> None:
    """B1 & B2: Disconnected zone and capacity-exhausted zone report None timings and exact reasons."""
    z_disc = _make_zone("Z_DISC", mob=35.0, clr=40.0, pop=500)
    z_cap = _make_zone("Z_CAP", mob=10.0, clr=10.0, pop=500)
    shelter = _make_shelter("S1", "N_S1", cap=0)

    impacts = [
        HazardImpactResult(
            zone_id="Z_DISC",
            time_to_impact_minutes=180.0,
            hazard_severity_index=0.8,
            impact_level="HIGH",
            calculation_ref="eng-01-test03",
        ),
        HazardImpactResult(
            zone_id="Z_CAP",
            time_to_impact_minutes=180.0,
            hazard_severity_index=0.5,
            impact_level="MODERATE",
            calculation_ref="eng-01-test03",
        ),
    ]
    roads = [
        RoadSegment(
            segment_id="SEG-CAP",
            from_node="Z_CAP",
            to_node="N_S1",
            distance_km=5.0,
            base_travel_minutes=10.0,
            capacity_vehicles_per_hour=2000,
            status=RoadSegmentStatus.OPEN,
        )
    ]

    routing = DeterministicRoutingEngine()
    routes, route_receipt = routing.compute_routes([z_disc, z_cap], roads, [shelter], [])
    disc_route_exp = next(e for e in routing.last_explanations if e.zone_id == "Z_DISC")
    assert not disc_route_exp.is_feasible
    assert InfeasibilityReasonCode.PHYSICAL_DISCONNECTION in disc_route_exp.reason_codes
    assert disc_route_exp.calculation_ref == route_receipt.engine_run_id

    shlt_engine = DeterministicShelterEngine()
    allocs, shlt_receipt = shlt_engine.allocate_shelters([z_disc, z_cap], [shelter], routes, hazard_impacts=impacts)
    cap_exp = next(e for e in shlt_engine.last_explanations if e.zone_id == "Z_CAP")
    assert not cap_exp.is_feasible
    assert InfeasibilityReasonCode.SHELTER_CAPACITY_EXHAUSTED in cap_exp.reason_codes
    assert cap_exp.calculation_ref == shlt_receipt.engine_run_id

    tts_engine = DeterministicTTSEngine()
    honest, _ = tts_engine.compute_tts_honest([z_disc, z_cap], impacts, routes, 10.0, allocs)
    res_disc = next(h for h in honest if h.zone_id == "Z_DISC")
    res_cap = next(h for h in honest if h.zone_id == "Z_CAP")
    assert res_disc.transit_minutes is None and res_disc.safety_margin_minutes is None
    assert InfeasibilityReasonCode.PHYSICAL_DISCONNECTION in res_disc.infeasibility_reasons
    assert res_cap.transit_minutes is None and res_cap.safety_margin_minutes is None
    assert InfeasibilityReasonCode.SHELTER_CAPACITY_EXHAUSTED in res_cap.infeasibility_reasons


def test_b2_closure_deadline_and_hazard_deadline_explanations() -> None:
    """B2: Distinguish road closure deadline from hazard arrival deadline."""
    zone = _make_zone("Z1", mob=30.0, clr=45.0, pop=6200)
    shelter = _make_shelter("S1", "N_S1", cap=10000)
    roads = [
        RoadSegment(
            segment_id="SEG-FAST",
            from_node="Z1",
            to_node="N_S1",
            distance_km=20.0,
            base_travel_minutes=20.0,
            capacity_vehicles_per_hour=1000,
            status=RoadSegmentStatus.OPEN,
        )
    ]

    routing = DeterministicRoutingEngine()
    _routes_closed, _ = routing.compute_routes([zone], roads, [shelter], [], segment_closure_times={"SEG-FAST": 80.0})
    route_exp = routing.last_explanations[0]
    assert not route_exp.is_feasible
    assert InfeasibilityReasonCode.ROAD_CLOSURE_DEADLINE in route_exp.reason_codes

    # Now open road, but hazard arrives before evacuation completes
    routes_open, _ = routing.compute_routes([zone], roads, [shelter], [])
    tight_impact = [
        HazardImpactResult(
            zone_id="Z1",
            time_to_impact_minutes=100.0,
            hazard_severity_index=0.9,
            impact_level="CRITICAL",
            calculation_ref="eng-01-tight",
        )
    ]
    shlt_engine = DeterministicShelterEngine()
    allocs, _ = shlt_engine.allocate_shelters([zone], [shelter], routes_open, hazard_impacts=tight_impact)
    shlt_exp = shlt_engine.last_explanations[0]
    assert not shlt_exp.is_feasible
    assert InfeasibilityReasonCode.HAZARD_ARRIVAL_DEADLINE in shlt_exp.reason_codes
    assert InfeasibilityReasonCode.EXCESSIVE_TRAVEL_TIME in shlt_exp.reason_codes
    assert allocs[0].assigned_population == 0


def test_b3_b4_synthetic_geospatial_overlays_consistent_and_labeled() -> None:
    """B3 & B4: Validate synthetic node coordinates (incl. junctions), segment LineStrings, and hazard horizons."""
    root_data = Path(__file__).resolve().parents[2] / "data"

    cyclone_ds = ScenarioDataset.model_validate(
        json.loads((root_data / "historical" / "coastal-cyclone-hist-01.json").read_text(encoding="utf-8"))
    )
    cyclone_geo = load_and_validate_geospatial_overlay(
        cyclone_ds, root_data / "geospatial" / "coastal-cyclone-hist-01-geo.json"
    )
    assert cyclone_geo.is_synthetic is True
    assert any(n.node_id == "NODE-JCT-1" for n in cyclone_geo.nodes)
    assert all(not h.validated_inundation_model for h in cyclone_geo.hazard_timeline)

    flood_ds = ScenarioDataset.model_validate(
        json.loads((root_data / "scenarios" / "flash-flood-sim-02.json").read_text(encoding="utf-8"))
    )
    flood_geo = load_and_validate_geospatial_overlay(
        flood_ds, root_data / "geospatial" / "flash-flood-sim-02-geo.json"
    )
    assert flood_geo.is_synthetic is True
    assert any(n.node_id == "NODE-JCT-CENTRAL" for n in flood_geo.nodes)
    assert all(not h.validated_inundation_model for h in flood_geo.hazard_timeline)
