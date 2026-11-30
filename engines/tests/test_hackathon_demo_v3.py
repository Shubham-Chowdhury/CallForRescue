"""Hackathon Live Demonstration Verification (coastal-cyclone-demo-v3)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from app.engine_adapters.adapter import EngineAdapter
from tts_contracts import (
    DataProvenance,
    HazardFeedSnapshot,
    ProviderType,
    RoadSegmentStatus,
    ScenarioDataset,
    ZoneEvacuationStatus,
    ZoneHazardSignal,
    ZoneTimeToSafetyResult,
)
from tts_engines import InfeasibilityReasonCode
from tts_engines.geospatial import load_geospatial_overlay_with_impacts

from .test_benchmarks import evaluate_allocation_plan, run_conventional_baseline


def test_hackathon_demo_coastal_cyclone_v3_before_and_after() -> None:
    """Validate coastal-cyclone-demo-v3 initial feasible state, sudden closure recalculation, and baseline comparison."""
    root_data = Path(__file__).resolve().parents[2] / "data"
    ds = ScenarioDataset.model_validate(
        json.loads((root_data / "scenarios" / "coastal-cyclone-demo-v3.json").read_text(encoding="utf-8"))
    )

    snapshot = HazardFeedSnapshot(
        snapshot_id="SNAP-DEMO-V3-01",
        scenario_id=ds.metadata.scenario_id,
        provider_id="synthetic-demo-provider",
        provider_type=ProviderType.SYNTHETIC_SIMULATION,
        data_provenance=DataProvenance.SIMULATED,
        is_simulated=True,
        provenance_label="Synthetic Hackathon Demonstration Snapshot",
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
            ZoneHazardSignal(
                zone_id="ZONE-ESTUARY-03",
                projected_arrival_minutes=150.0,
                raw_intensity_score=0.80,
                peak_metric_label="Storm Surge",
            ),
        ],
    )

    adapter = EngineAdapter()
    impacts, haz_receipt = adapter.run_hazard_engine(ds, snapshot)

    # Validate synthetic geospatial overlay + live impact timeline sync (HO-PRD-011)
    geo_overlay = load_geospatial_overlay_with_impacts(
        ds, root_data / "geospatial" / "coastal-cyclone-demo-v3-geo.json", impacts
    )
    assert geo_overlay.is_synthetic is True
    assert len(geo_overlay.zone_polygons) == 3
    assert len(geo_overlay.segment_geometries) == 6
    assert all(len(g.coordinates_lon_lat) >= 10 for g in geo_overlay.segment_geometries)
    assert len(geo_overlay.context_features) == 12
    assert all(not cf.routable and cf.is_synthetic for cf in geo_overlay.context_features)
    assert all(not h.validated_inundation_model for h in geo_overlay.hazard_timeline)

    geojson_fc = json.loads((root_data / "geospatial" / "coastal-cyclone-demo-v3.geojson").read_text(encoding="utf-8"))
    assert geojson_fc["type"] == "FeatureCollection"
    assert geojson_fc["properties"]["is_synthetic"] is True
    routable_ids = {
        f["properties"]["segment_id"]
        for f in geojson_fc["features"]
        if f["properties"].get("routable") is True
    }
    assert routable_ids == {s.segment_id for s in ds.road_segments}

    # --- PHASE 1: BEFORE SUDDEN CLOSURE ---
    r_before, r_before_rcpt = adapter.run_routing_engine(ds, blocked_segment_ids=[], segment_closure_times={})
    a_before, a_before_rcpt = adapter.run_shelter_engine(ds, r_before, hazard_impacts=impacts)
    t_before, t_before_rcpt = adapter.run_tts_engine(ds, impacts, r_before, shelter_allocations=a_before)

    eval_before = evaluate_allocation_plan(
        ds.zones, ds.road_segments, ds.shelters, r_before, a_before, snapshot, {}
    )
    assert eval_before["total_population"] == 12500
    assert eval_before["feasible_assigned_population"] == 12500
    assert eval_before["unresolved_population"] == 0
    assert eval_before["road_closure_violations"] == 0
    assert eval_before["hazard_deadline_violations"] == 0
    assert eval_before["shelter_capacity_violations"] == 0
    assert eval_before["population_conservation_violations"] == 0

    inland_route_before = next(
        r for r in r_before if r.zone_id == "ZONE-INLAND-02" and r.destination_shelter_id == "SHLT-HIGH-GROUND-01" and r.is_available
    )
    assert inland_route_before.segment_ids == ["SEG-DIRECT-ESCAPE-4"]

    # --- PHASE 2: AFTER SUDDEN CLOSURE (SEG-DIRECT-ESCAPE-4 @ 180m + SEG-ESTUARY-BRIDGE-5 blocked) ---
    closure_schedule = {"SEG-DIRECT-ESCAPE-4": 180.0}
    blocked_segments = ["SEG-ESTUARY-BRIDGE-5"]

    r_after, r_after_rcpt = adapter.run_routing_engine(
        ds, blocked_segment_ids=blocked_segments, segment_closure_times=closure_schedule
    )
    a_after, a_after_rcpt = adapter.run_shelter_engine(ds, r_after, hazard_impacts=impacts)
    t_after, t_after_rcpt = adapter.run_tts_engine(ds, impacts, r_after, shelter_allocations=a_after)

    eval_v3_after = evaluate_allocation_plan(
        ds.zones, ds.road_segments, ds.shelters, r_after, a_after, snapshot, closure_schedule
    )
    assert eval_v3_after["total_population"] == 12500
    assert eval_v3_after["feasible_assigned_population"] == 10700
    assert eval_v3_after["unresolved_population"] == 1800
    assert eval_v3_after["road_closure_violations"] == 0
    assert eval_v3_after["hazard_deadline_violations"] == 0
    assert eval_v3_after["shelter_capacity_violations"] == 0
    assert eval_v3_after["population_conservation_violations"] == 0

    # Verify meaningful strategy change for ZONE-INLAND-02
    inland_route_after = next(
        r for r in r_after if r.zone_id == "ZONE-INLAND-02" and r.destination_shelter_id == "SHLT-HIGH-GROUND-01" and r.is_available
    )
    assert inland_route_after.segment_ids == ["SEG-LOWER-CAUSEWAY-3", "SEG-MAIN-HIGHWAY-2"]

    # Verify ZONE-ESTUARY-03 explicitly preserved as unresolved & SHELTER_IN_PLACE_REQUIRED
    estuary_alloc = next(a for a in a_after if a.zone_id == "ZONE-ESTUARY-03")
    assert estuary_alloc.assigned_population == 0
    assert estuary_alloc.unassigned_overflow == 1800

    estuary_tts = next(t for t in t_after if t.zone_id == "ZONE-ESTUARY-03")
    assert estuary_tts.evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
    assert estuary_tts.recommended_route_id is None
    if "evacuation_feasible" in ZoneTimeToSafetyResult.model_fields:
        assert estuary_tts.evacuation_feasible is False  # type: ignore[attr-defined]
        assert estuary_tts.transit_minutes is None
        assert estuary_tts.time_to_safety_minutes is None
        assert estuary_tts.safety_margin_minutes is None
        assert estuary_tts.preparation_estimate_minutes == 55.0  # type: ignore[attr-defined]

    estuary_exp = next(e for e in adapter.last_tts_explanations if getattr(e, "zone_id", "") == "ZONE-ESTUARY-03")
    assert InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD in estuary_exp.reason_codes  # type: ignore[attr-defined]

    # --- BASELINE COMPARISON UNDER IDENTICAL AFTER-CLOSURE CONDITIONS ---
    roads_after = [
        s.model_copy(update={"status": s.status})
        if s.segment_id not in blocked_segments
        else s.model_copy(update={"status": RoadSegmentStatus.FLOODED})
        for s in ds.road_segments
    ]
    b_routes, b_allocs, b_lat = run_conventional_baseline(
        ds.zones, roads_after, ds.shelters, snapshot, closure_schedule
    )
    eval_baseline = evaluate_allocation_plan(
        ds.zones, roads_after, ds.shelters, b_routes, b_allocs, snapshot, closure_schedule
    )
    assert eval_baseline["feasible_assigned_population"] == 4500
    assert eval_baseline["road_closure_violations"] == 6200
    assert eval_baseline["unresolved_population"] == 8000

    # Export reproducible demonstration summary JSON
    export = {
        "scenario_id": ds.metadata.scenario_id,
        "data_provenance": "SIMULATED",
        "before_closure": {
            "metrics": eval_before,
            "receipts": {
                "hazard": haz_receipt.engine_run_id,
                "routing": r_before_rcpt.engine_run_id,
                "shelter": a_before_rcpt.engine_run_id,
                "tts": t_before_rcpt.engine_run_id,
            },
            "allocations": [a.model_dump() for a in a_before],
            "tts": [t.model_dump() for t in t_before],
        },
        "after_sudden_closure": {
            "closure_schedule": closure_schedule,
            "blocked_segments": blocked_segments,
            "time_to_safety_v3": {
                "metrics": eval_v3_after,
                "receipts": {
                    "hazard": haz_receipt.engine_run_id,
                    "routing": r_after_rcpt.engine_run_id,
                    "shelter": a_after_rcpt.engine_run_id,
                    "tts": t_after_rcpt.engine_run_id,
                },
                "allocations": [a.model_dump() for a in a_after],
                "tts": [t.model_dump() for t in t_after],
            },
            "conventional_baseline": {
                "metrics": eval_baseline,
                "calculation_latency_ms": round(b_lat, 3),
            },
        },
    }
    if "evacuation_feasible" in ZoneTimeToSafetyResult.model_fields:
        (root_data / "hackathon_demo_results.json").write_text(
            json.dumps(export, indent=2), encoding="utf-8"
        )
