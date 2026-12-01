"""Live-wired synthetic livestock demonstration regression."""

from __future__ import annotations

import json
from pathlib import Path

from app.core import AppSettings
from app.main import create_integrated_app
from fastapi.testclient import TestClient


def test_demo_livestock_is_bound_to_plan_with_human_priority_and_bridge_failure(
    tmp_path: Path,
) -> None:
    db = tmp_path / "livestock-demo.db"
    root = Path(__file__).resolve().parents[3] / "data" / "scenarios"
    scenario = "brahmaputra-flood-response-demo"
    dataset = json.loads((root / f"{scenario}.json").read_text(encoding="utf-8"))
    hazard = json.loads(
        (root / f"{scenario}-hazard-feed.json").read_text(encoding="utf-8")
    )
    request = {
        "scenario_id": scenario,
        "provider_type": "synthetic_simulation",
        "requested_by": "livestock-regression",
        "safety_buffer_minutes": 10,
    }
    with TestClient(
        create_integrated_app(AppSettings(sqlite_db_path=db), db_path=db)
    ) as app:
        result = app.post(
            "/api/v1/scenarios/ingest",
            json={"dataset": dataset, "hazard_snapshot": hazard},
        )
        assert result.status_code == 200
        for bridge_failed, human_assigned, animal_assigned in (
            (False, 52_300, 1_450),
            (True, 50_200, 1_130),
        ):
            closures = (
                {
                    "blocked_road_segment_ids": ["SEG-ISLAND-BRIDGE"],
                    "segment_closure_times": {"SEG-NORTH-CAUSEWAY": 80},
                }
                if bridge_failed
                else {}
            )
            response = app.post("/api/v1/scenarios/run", json={**request, **closures})
            assert response.status_code == 200
            plan = response.json()
            assert plan["safety_verification"]["passed"]
            assert (
                sum(a["assigned_population"] for a in plan["shelter_allocations"])
                == human_assigned
            )
            livestock = plan["livestock_plan"]
            groups = livestock["movements"]
            assert sum(g["head_count"] for g in groups) == 1_690
            assert (
                sum(g["head_count"] for g in groups if g["facility_id"])
                == animal_assigned
            )
            island = next(g for g in groups if g["group_id"] == "HERD-ISLAND")
            if bridge_failed:
                assert island["facility_id"] is None
                assert island["unresolved_reason"]
            else:
                assert island["segment_ids"] == ["SEG-ISLAND-BRIDGE"]
                human_clear = next(
                    z["time_to_safety_minutes"]
                    for z in plan["zone_tts_results"]
                    if z["zone_id"] == "ZONE-RIVER-ISLAND"
                )
                assert island["departure_minutes"] >= human_clear
            for site in livestock["holding_facilities"]:
                assert site["assigned_heads"] <= site["head_capacity"]
                assert site["fodder_used_kg"] <= site["fodder_capacity_kg"]
                assert site["water_used_l"] <= site["water_capacity_l"]
            assert any(
                r["engine_run_id"] == livestock["calculation_ref"]
                for r in plan["engine_receipts"]
            )
            saved = app.get(f"/api/v1/plans/{plan['plan_id']}").json()
            assert saved["livestock_plan"] == livestock
