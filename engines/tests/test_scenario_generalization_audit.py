"""Scenario Generalization Audit (Isolated Acceptance Test).

Tests an unseen 5-zone, 25,000-resident, 30-road-segment, 6-shelter synthetic scenario
without modifying any computational engine algorithms or existing demo results.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from app.engine_adapters.adapter import EngineAdapter
from tts_contracts import (
    DataProvenance,
    GeoPoint,
    HazardFeedSnapshot,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    ScenarioDataset,
    ScenarioMetadata,
    ShelterFacility,
    ZoneEvacuationStatus,
    ZoneHazardSignal,
    ZoneTimeToSafetyResult,
)
from tts_engines import InfeasibilityReasonCode
from tts_engines.geospatial import load_geospatial_overlay_with_impacts

from .test_benchmarks import evaluate_allocation_plan


def build_unseen_25k_scenario() -> tuple[ScenarioDataset, HazardFeedSnapshot, list[str], dict[str, float]]:
    """Construct an independent 5-zone, 25k-pop, 30-road, 6-shelter unseen scenario."""
    zones = [
        PopulationZone(
            zone_id="ZONE-ALPHA",
            name="Alpha Delta Ward",
            centroid=GeoPoint(lat=25.10, lon=92.10),
            total_population=7000,
            vulnerable_population=1400,
            critical_facilities=["Alpha Clinic"],
            baseline_mobilization_minutes=18.0,
            baseline_clearance_minutes=22.0,
        ),
        PopulationZone(
            zone_id="ZONE-BRAVO",
            name="Bravo Ridge Sector",
            centroid=GeoPoint(lat=25.14, lon=92.14),
            total_population=5500,
            vulnerable_population=1100,
            critical_facilities=["Bravo School"],
            baseline_mobilization_minutes=22.0,
            baseline_clearance_minutes=28.0,
        ),
        PopulationZone(
            zone_id="ZONE-CHARLIE",
            name="Charlie Mill Town",
            centroid=GeoPoint(lat=25.18, lon=92.12),
            total_population=4800,
            vulnerable_population=900,
            critical_facilities=["Charlie Depot"],
            baseline_mobilization_minutes=15.0,
            baseline_clearance_minutes=25.0,
        ),
        PopulationZone(
            zone_id="ZONE-DELTA",
            name="Delta Plains",
            centroid=GeoPoint(lat=25.22, lon=92.18),
            total_population=5200,
            vulnerable_population=1300,
            critical_facilities=["Delta Hospital"],
            baseline_mobilization_minutes=24.0,
            baseline_clearance_minutes=26.0,
        ),
        PopulationZone(
            zone_id="ZONE-ECHO",
            name="Echo Cut-Off Island",
            centroid=GeoPoint(lat=25.08, lon=92.22),
            total_population=2500,
            vulnerable_population=750,
            critical_facilities=["Echo Ferry Point"],
            baseline_mobilization_minutes=28.0,
            baseline_clearance_minutes=32.0,
        ),
    ]

    shelters = [
        ShelterFacility(
            shelter_id="SHLT-01",
            name="Shelter 01 Bottleneck Hub",
            node_id="NODE-S1",
            location=GeoPoint(lat=25.25, lon=92.10),
            total_capacity=4000,
            occupied_capacity=500,
            available_capacity=3500,
            has_medical_support=True,
            has_backup_power=True,
        ),
        ShelterFacility(
            shelter_id="SHLT-02",
            name="Shelter 02 North Campus",
            node_id="NODE-S2",
            location=GeoPoint(lat=25.28, lon=92.14),
            total_capacity=5000,
            occupied_capacity=500,
            available_capacity=4500,
            has_medical_support=True,
            has_backup_power=False,
        ),
        ShelterFacility(
            shelter_id="SHLT-03",
            name="Shelter 03 Upland Complex",
            node_id="NODE-S3",
            location=GeoPoint(lat=25.30, lon=92.20),
            total_capacity=7000,
            occupied_capacity=1000,
            available_capacity=6000,
            has_medical_support=True,
            has_backup_power=True,
        ),
        ShelterFacility(
            shelter_id="SHLT-04",
            name="Shelter 04 East Hall",
            node_id="NODE-S4",
            location=GeoPoint(lat=25.26, lon=92.24),
            total_capacity=4500,
            occupied_capacity=500,
            available_capacity=4000,
            has_medical_support=False,
            has_backup_power=True,
        ),
        ShelterFacility(
            shelter_id="SHLT-05",
            name="Shelter 05 West Relief",
            node_id="NODE-S5",
            location=GeoPoint(lat=25.24, lon=92.06),
            total_capacity=3500,
            occupied_capacity=500,
            available_capacity=3000,
            has_medical_support=False,
            has_backup_power=False,
        ),
        ShelterFacility(
            shelter_id="SHLT-06",
            name="Shelter 06 Plateau Stadium",
            node_id="NODE-S6",
            location=GeoPoint(lat=25.32, lon=92.26),
            total_capacity=6000,
            occupied_capacity=500,
            available_capacity=5500,
            has_medical_support=True,
            has_backup_power=True,
        ),
    ]

    # Exactly 30 road segments across zones, junctions NODE-J1..NODE-J6, and shelters NODE-S1..NODE-S6
    raw_edges: list[tuple[str, str, str, float, float, int, RoadSegmentStatus]] = [
        ("SEG-01", "ZONE-ALPHA", "NODE-J1", 8.0, 12.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-02", "ZONE-ALPHA", "NODE-S1", 10.0, 14.0, 1500, RoadSegmentStatus.OPEN),  # Scheduled closure @ 65m
        ("SEG-03", "ZONE-ALPHA", "NODE-J5", 11.0, 15.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-04", "NODE-J1", "NODE-S1", 7.0, 11.0, 2000, RoadSegmentStatus.OPEN),
        ("SEG-05", "NODE-J1", "NODE-S2", 12.0, 16.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-06", "NODE-J1", "NODE-J2", 9.0, 13.0, 1700, RoadSegmentStatus.CONGESTED),
        ("SEG-07", "NODE-J5", "NODE-S5", 9.0, 14.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-08", "NODE-J5", "NODE-S2", 13.0, 18.0, 1500, RoadSegmentStatus.OPEN),
        ("SEG-09", "ZONE-BRAVO", "NODE-J2", 7.0, 11.0, 1500, RoadSegmentStatus.OPEN),  # Scheduled closure @ 70m
        ("SEG-10", "ZONE-BRAVO", "NODE-J1", 10.0, 15.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-11", "ZONE-BRAVO", "NODE-J3", 11.0, 16.0, 1700, RoadSegmentStatus.OPEN),
        ("SEG-12", "NODE-J2", "NODE-S2", 8.0, 12.0, 1900, RoadSegmentStatus.OPEN),
        ("SEG-13", "NODE-J2", "NODE-S3", 12.0, 17.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-14", "ZONE-CHARLIE", "NODE-J2", 9.0, 13.0, 1700, RoadSegmentStatus.OPEN),
        ("SEG-15", "ZONE-CHARLIE", "NODE-J3", 8.0, 12.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-16", "ZONE-CHARLIE", "NODE-S3", 14.0, 19.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-17", "NODE-J3", "NODE-S3", 9.0, 13.0, 2000, RoadSegmentStatus.OPEN),
        ("SEG-18", "NODE-J3", "NODE-S4", 11.0, 15.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-19", "NODE-J3", "NODE-J4", 10.0, 14.0, 1700, RoadSegmentStatus.CONGESTED),
        ("SEG-20", "ZONE-DELTA", "NODE-J4", 8.0, 12.0, 1900, RoadSegmentStatus.OPEN),
        ("SEG-21", "ZONE-DELTA", "NODE-S4", 12.0, 17.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-22", "ZONE-DELTA", "NODE-S6", 15.0, 20.0, 1800, RoadSegmentStatus.OPEN),
        ("SEG-23", "NODE-J4", "NODE-S4", 7.0, 11.0, 1900, RoadSegmentStatus.OPEN),
        ("SEG-24", "NODE-J4", "NODE-S6", 11.0, 15.0, 2000, RoadSegmentStatus.OPEN),
        ("SEG-25", "NODE-S1", "NODE-S2", 6.0, 9.0, 1500, RoadSegmentStatus.OPEN),
        ("SEG-26", "NODE-S2", "NODE-S3", 7.0, 10.0, 1600, RoadSegmentStatus.OPEN),
        ("SEG-27", "NODE-S3", "NODE-S4", 8.0, 12.0, 1500, RoadSegmentStatus.OPEN),
        ("SEG-28", "NODE-S4", "NODE-S6", 9.0, 13.0, 1700, RoadSegmentStatus.OPEN),
        ("SEG-29", "ZONE-ECHO", "NODE-J6", 6.0, 10.0, 900, RoadSegmentStatus.FLOODED),  # Immediate blockage
        ("SEG-30", "NODE-J6", "NODE-S6", 10.0, 15.0, 1400, RoadSegmentStatus.OPEN),
    ]
    road_segments = [
        RoadSegment(
            segment_id=seg_id,
            from_node=u,
            to_node=v,
            distance_km=dist,
            base_travel_minutes=btime,
            capacity_vehicles_per_hour=cap,
            status=status,
        )
        for seg_id, u, v, dist, btime, cap, status in raw_edges
    ]

    dataset = ScenarioDataset(
        metadata=ScenarioMetadata(
            scenario_id="unseen-river-delta-05",
            title="Unseen River Delta Multi-Zone Stress Audit",
            hazard_type="CYCLONE",
            region_name="Synthetic Unseen Delta (Audit)",
            provider_type=ProviderType.SYNTHETIC_SIMULATION,
            data_provenance=DataProvenance.SIMULATED,
            is_simulated=True,
            provenance_label="Isolated Unseen Generalization Audit",
            summary="5 zones, 25k residents, 30 roads, 6 shelters with closures and isolation.",
        ),
        zones=zones,
        road_segments=road_segments,
        shelters=shelters,
    )

    snapshot = HazardFeedSnapshot(
        snapshot_id="SNAP-UNSEEN-05",
        scenario_id=dataset.metadata.scenario_id,
        provider_id="audit-synthetic-provider",
        provider_type=ProviderType.SYNTHETIC_SIMULATION,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Unseen Audit Hazard Snapshot",
        generated_at=datetime.now(UTC),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-ALPHA",
                projected_arrival_minutes=175.0,
                raw_intensity_score=0.82,
                peak_metric_label="Surge Depth",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-BRAVO",
                projected_arrival_minutes=210.0,
                raw_intensity_score=0.70,
                peak_metric_label="Wind Gusts",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-CHARLIE",
                projected_arrival_minutes=165.0,
                raw_intensity_score=0.75,
                peak_metric_label="Flood Level",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-DELTA",
                projected_arrival_minutes=230.0,
                raw_intensity_score=0.60,
                peak_metric_label="Wind Gusts",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-ECHO",
                projected_arrival_minutes=140.0,
                raw_intensity_score=0.95,
                peak_metric_label="Surge Depth",
            ),
        ],
    )

    blocked_segments = ["SEG-29"]
    closure_schedule = {"SEG-02": 65.0, "SEG-09": 70.0}
    return dataset, snapshot, blocked_segments, closure_schedule


def test_unseen_25k_scenario_generalization_audit() -> None:
    """Verify full engine pipeline generalizes to unseen 5-zone / 25k-pop / 30-road / 6-shelter JSONs."""
    root_data = Path(__file__).resolve().parents[2] / "data"
    dataset = ScenarioDataset.model_validate(
        json.loads((root_data / "scenarios" / "unseen-river-delta-05.json").read_text(encoding="utf-8"))
    )
    snapshot = HazardFeedSnapshot.model_validate(
        json.loads((root_data / "scenarios" / "unseen-river-delta-05-hazard-feed.json").read_text(encoding="utf-8"))
    )
    blocked_segments = ["SEG-29"]
    closure_schedule = {"SEG-02": 65.0, "SEG-09": 70.0}

    assert len(dataset.zones) == 5
    assert sum(z.total_population for z in dataset.zones) == 25000
    assert len(dataset.road_segments) == 30
    assert len(dataset.shelters) == 6

    adapter = EngineAdapter()
    impacts, haz_rcpt = adapter.run_hazard_engine(dataset, snapshot)
    geo_overlay = load_geospatial_overlay_with_impacts(
        dataset, root_data / "geospatial" / "unseen-river-delta-05-geo.json", impacts
    )
    assert geo_overlay.is_synthetic is True
    assert len(geo_overlay.zone_polygons) == 5
    assert len(geo_overlay.segment_geometries) == 30

    geojson_fc = json.loads((root_data / "geospatial" / "unseen-river-delta-05.geojson").read_text(encoding="utf-8"))
    assert geojson_fc["type"] == "FeatureCollection"
    assert geojson_fc["properties"]["is_synthetic"] is True

    routes, rt_rcpt = adapter.run_routing_engine(
        dataset, blocked_segment_ids=blocked_segments, segment_closure_times=closure_schedule
    )
    allocs, al_rcpt = adapter.run_shelter_engine(dataset, routes, hazard_impacts=impacts)
    tts_results, tts_rcpt = adapter.run_tts_engine(dataset, impacts, routes, shelter_allocations=allocs)

    assert haz_rcpt.deterministic and rt_rcpt.deterministic and al_rcpt.deterministic and tts_rcpt.deterministic

    # Independent evaluator verification
    metrics = evaluate_allocation_plan(
        dataset.zones,
        dataset.road_segments,
        dataset.shelters,
        routes,
        allocs,
        snapshot,
        closure_schedule,
    )
    assert metrics["total_population"] == 25000
    assert metrics["feasible_assigned_population"] == 22500
    assert metrics["unresolved_population"] == 2500
    assert metrics["road_closure_violations"] == 0
    assert metrics["hazard_deadline_violations"] == 0
    assert metrics["shelter_capacity_violations"] == 0
    assert metrics["route_inconsistency_violations"] == 0
    assert metrics["population_conservation_violations"] == 0

    # Verify ZONE-ECHO is isolated & SHELTER_IN_PLACE_REQUIRED
    echo_alloc = [a for a in allocs if a.zone_id == "ZONE-ECHO"]
    assert sum(a.assigned_population for a in echo_alloc) == 0
    assert sum(a.unassigned_overflow for a in echo_alloc) == 2500
    echo_tts = next(t for t in tts_results if t.zone_id == "ZONE-ECHO")
    assert echo_tts.evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
    assert echo_tts.recommended_route_id is None
    if "evacuation_feasible" in ZoneTimeToSafetyResult.model_fields:
        assert echo_tts.evacuation_feasible is False  # type: ignore[attr-defined]
        assert echo_tts.transit_minutes is None
        assert echo_tts.time_to_safety_minutes is None
        assert echo_tts.safety_margin_minutes is None

    echo_exp = next(e for e in adapter.last_tts_explanations if getattr(e, "zone_id", "") == "ZONE-ECHO")
    assert InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD in echo_exp.reason_codes  # type: ignore[attr-defined]

    # Verify ZONE-ALPHA (7,000) split across multiple shelters due to SHLT-01 bottleneck (3,500)
    alpha_allocs = [a for a in allocs if a.zone_id == "ZONE-ALPHA" and a.assigned_population > 0]
    assert len(alpha_allocs) >= 2
    assert sum(a.assigned_population for a in alpha_allocs) == 7000
    # Verify scheduled closure SEG-02 was avoided
    alpha_routes = [r for r in routes if r.zone_id == "ZONE-ALPHA" and r.is_available]
    assert all("SEG-02" not in r.segment_ids for r in alpha_routes)

    if "evacuation_feasible" in ZoneTimeToSafetyResult.model_fields:
        audit_export = {
            "scenario_id": dataset.metadata.scenario_id,
            "data_provenance": "SIMULATED",
            "blocked_segments": blocked_segments,
            "closure_schedule": closure_schedule,
            "metrics": metrics,
            "receipts": {
                "hazard": haz_rcpt.engine_run_id,
                "routing": rt_rcpt.engine_run_id,
                "shelter": al_rcpt.engine_run_id,
                "tts": tts_rcpt.engine_run_id,
            },
            "allocations": [a.model_dump() for a in allocs],
            "tts": [t.model_dump() for t in tts_results],
        }
        (root_data / "unseen_river_delta_05_audit_results.json").write_text(
            json.dumps(audit_export, indent=2), encoding="utf-8"
        )
