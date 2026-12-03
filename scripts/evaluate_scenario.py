"""Emit reproducible pass/fail evidence from the integrated planning API."""

from __future__ import annotations

import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from fastapi.testclient import TestClient

SCENARIO = "coastal-cyclone-demo-v3"
CAUSEWAY = "SEG-DIRECT-ESCAPE-4"
BRIDGE = "SEG-ESTUARY-BRIDGE-5"


def population(plan: dict[str, Any]) -> tuple[int, int]:
    assigned = 0
    unresolved: dict[str, int] = {}
    for allocation in plan["shelter_allocations"]:
        assigned += allocation["assigned_population"]
        zone = allocation["zone_id"]
        unresolved[zone] = max(unresolved.get(zone, 0), allocation["unassigned_overflow"])
    return assigned, sum(unresolved.values())


def route(plan: dict[str, Any], zone_id: str) -> tuple[list[str], dict[str, Any]]:
    zone = next(row for row in plan["zone_tts_results"] if row["zone_id"] == zone_id)
    selected = next(
        (
            row["segment_ids"]
            for row in plan["route_assessments"]
            if row["is_available"] and row["route_id"] == zone["recommended_route_id"]
        ),
        [],
    )
    return selected, zone


def evaluate(client: TestClient) -> dict[str, Any]:
    payload = {
        "scenario_id": SCENARIO,
        "provider_type": "synthetic_simulation",
        "requested_by": "automated-evaluator",
        "severity_multiplier": 1.0,
        "safety_buffer_minutes": 10,
    }
    baseline = client.post("/api/v1/scenarios/run", json=payload).raise_for_status().json()
    disrupted = (
        client.post(
            "/api/v1/scenarios/run",
            json={
                **payload,
                "blocked_road_segment_ids": [BRIDGE],
                "segment_closure_times": {CAUSEWAY: 180},
            },
        )
        .raise_for_status()
        .json()
    )
    before, _ = route(baseline, "ZONE-INLAND-02")
    after, inland = route(disrupted, "ZONE-INLAND-02")
    _, estuary = route(disrupted, "ZONE-ESTUARY-03")
    plan_url = f"/api/v1/plans/{disrupted['plan_id']}"
    unauthorized = client.post(
        f"{plan_url}/approval",
        json={
            "official_id": "OFF-EVALUATOR",
            "official_name": "Automated Evaluator",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Negative authorization test in an isolated evaluation database.",
            "acknowledges_simulation_prototype": True,
        },
    )
    briefing = client.get(f"{plan_url}/briefing").raise_for_status().json()
    previous = client.get(f"/api/v1/plans/{baseline['plan_id']}").raise_for_status().json()
    checks = {
        "baseline_full_assignment": population(baseline) == (12_500, 0),
        "disrupted_population_conservation": population(disrupted) == (10_700, 1_800),
        "inland_detours_before_closure": CAUSEWAY in before and bool(after)
        and CAUSEWAY not in after and inland["safety_margin_minutes"] == 30.6,
        "blocked_bridge_isolates_estuary": estuary["evacuation_status"] == "SHELTER_IN_PLACE_REQUIRED"
        and estuary["time_to_safety_minutes"] is None,
        "all_four_deterministic_engines_recorded": {
            row["engine_id"] for row in disrupted["engine_receipts"] if row["deterministic"]
        } == {"ENG-01", "ENG-02", "ENG-03", "ENG-04"},
        "independent_safety_checks_passed": all(
            plan["safety_verification"]["passed"]
            and len(plan["safety_verification"]["invariant_results"]) == 6
            and all(row["passed"] for row in plan["safety_verification"]["invariant_results"])
            for plan in (baseline, disrupted)
        ),
        "new_world_state_withdraws_previous_plan": bool(previous["invalidated_at"])
        and baseline["world_state_version"] != disrupted["world_state_version"],
        "official_approval_required": unauthorized.status_code == 401
        and not briefing["approved_for_publication"]
        and disrupted["lifecycle_status"] == "PENDING_OFFICIAL_APPROVAL",
    }
    return {
        "scenario": SCENARIO,
        "execution_mode": disrupted["execution_mode"],
        "baseline": {"assigned": population(baseline)[0], "unresolved": population(baseline)[1]},
        "disrupted": {"assigned": population(disrupted)[0], "unresolved": population(disrupted)[1]},
        "inland_margin_minutes": inland["safety_margin_minutes"],
        "checks": checks,
        "passed": all(checks.values()),
    }


def main() -> int:
    with TemporaryDirectory() as directory:
        db = Path(directory) / "evaluation.db"
        # Set the isolated database before importing the application entry point.
        os.environ.update(
            TTS_SQLITE_DB_PATH=str(db),
            TTS_PROTOTYPE_MODE="true",
            TTS_ALLOW_LIVE_FORECAST_PUBLISH="false",
            TTS_DEMO_MODE="false",
            TTS_OFFICIAL_TOKENS_JSON="",
            GEMINI_API_KEY="",
        )
        from app.main import app

        try:
            with TestClient(app) as client:
                report = evaluate(client)
        finally:
            app.state.plan_repository.store._factory.kw["bind"].dispose()
    print(json.dumps(report, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
