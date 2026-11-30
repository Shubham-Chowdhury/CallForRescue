"""Phase A4 End-to-End Integration Tests: Real EngineAdapter + CHIEF + FastAPI + SQLAlchemy + SSE."""

from __future__ import annotations

import json
from pathlib import Path

from app.core import AppSettings
from app.main import create_integrated_app
from app.providers import get_default_provider_registry
from app.safety import SafetyVerifier
from fastapi.testclient import TestClient
from tts_contracts import (
    EvacuationPlanResponse,
    PlanLifecycleStatus,
    ProviderType,
)

TEST_TOKENS = json.dumps(
    {
        "ic-live-token": {
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "can_approve": True,
        }
    }
)


def _integrated_client(db_path: Path) -> TestClient:
    settings = AppSettings(
        sqlite_db_path=db_path,
        official_tokens_json=TEST_TOKENS,
    )
    app = create_integrated_app(settings=settings, db_path=db_path)
    return TestClient(app)


def test_scenario_1_feasible_evacuation_with_real_engines_and_persistence(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "integrated_s1.db"
    client = _integrated_client(db_file)

    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": ProviderType.HISTORICAL_REPLAY.value,
            "requested_by": "eoc-lead-01",
            "severity_multiplier": 0.7,
            "blocked_road_segment_ids": [],
            "safety_buffer_minutes": 10.0,
        },
    )
    assert run_resp.status_code == 200
    assert run_resp.headers["X-TTS-Execution-Mode"] == "chief_deterministic_fallback"
    assert run_resp.headers["X-TTS-Simulation-Mode"] == "true"
    exec_id = run_resp.headers["X-TTS-Execution-Id"]
    digest = run_resp.headers["X-Plan-Digest"]

    plan = EvacuationPlanResponse.model_validate(run_resp.json())
    assert plan.is_simulated is True
    assert plan.execution_id == exec_id
    assert plan.world_state_version >= 1
    assert plan.expires_at is not None
    assert plan.execution_mode == "chief_deterministic_fallback"
    assert len(plan.division_assessments) == 5

    # Unauthenticated session introspection
    anon_session = client.get("/api/v1/auth/session")
    assert anon_session.status_code == 200
    assert anon_session.json()["authenticated"] is False

    # Authenticated session introspection
    auth_session = client.get(
        "/api/v1/auth/session", headers={"Authorization": "Bearer ic-live-token"}
    )
    assert auth_session.status_code == 200
    assert auth_session.json()["authenticated"] is True
    assert auth_session.json()["official_id"] == "OFF-IC-104"

    # Briefing before approval must not claim approved_for_publication
    pre_briefing = client.get(f"/api/v1/plans/{plan.plan_id}/briefing")
    assert pre_briefing.status_code == 200
    assert pre_briefing.json()["approved_for_publication"] is False
    assert {r.engine_id.value for r in plan.engine_receipts} == {
        "ENG-01",
        "ENG-02",
        "ENG-03",
        "ENG-04",
    }
    assert plan.safety_verification.passed is True
    assert plan.lifecycle_status == PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL

    # Approve via authenticated official and verify persistence across restart
    apr_resp = client.post(
        f"/api/v1/plans/{plan.plan_id}/approval",
        headers={"Authorization": "Bearer ic-live-token", "If-Match": digest},
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Real engine calculations and safety gate verified.",
            "acknowledges_simulation_prototype": True,
            "expected_world_state_version": plan.world_state_version,
            "expected_plan_revision": plan.plan_revision,
        },
    )
    assert apr_resp.status_code == 200
    assert apr_resp.json()["lifecycle_status"] == "APPROVED_FOR_PUBLICATION"

    # Briefing is now approved_for_publication=True
    live_briefing = client.get(f"/api/v1/plans/{plan.plan_id}/briefing")
    assert live_briefing.status_code == 200
    assert live_briefing.json()["approved_for_publication"] is True

    # Restart app against same SQLite file and verify plan survives
    client2 = _integrated_client(db_file)
    reloaded = client2.get(f"/api/v1/plans/{plan.plan_id}")
    assert reloaded.status_code == 200
    assert reloaded.json()["lifecycle_status"] == "APPROVED_FOR_PUBLICATION"

    # Advancing world state invalidates even a previously APPROVED plan for publication
    # while preserving historical official_approval audit record!
    ws_adv = client2.post(
        "/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"newly_blocked_segments": ["SEG-POST-APPROVAL-CLOSURE"]},
    )
    assert ws_adv.status_code == 200
    post_ws_briefing = client2.get(f"/api/v1/plans/{plan.plan_id}/briefing")
    assert post_ws_briefing.status_code == 200
    assert post_ws_briefing.json()["approved_for_publication"] is False
    assert post_ws_briefing.json()["briefing_label"] == "DRAFT_UNAPPROVED_DO_NOT_PUBLISH"
    reloaded_after = client2.get(f"/api/v1/plans/{plan.plan_id}").json()
    assert reloaded_after["official_approval"] is not None
    assert reloaded_after["invalidated_at"] is not None

    # Verify execution status endpoint
    exec_status = client.get(f"/api/v1/executions/{exec_id}")
    assert exec_status.status_code == 200
    assert exec_status.json()["state"] == "COMPLETED"


def test_scenario_2_road_closure_and_sse_telemetry_replay(tmp_path: Path) -> None:
    db_file = tmp_path / "integrated_s2.db"
    client = _integrated_client(db_file)

    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "flash-flood-sim-02",
            "provider_type": ProviderType.SYNTHETIC_SIMULATION.value,
            "requested_by": "eoc-lead-02",
            "severity_multiplier": 1.5,
            "blocked_road_segment_ids": ["SEG-ISLAND-BRIDGE-2"],
            "safety_buffer_minutes": 10.0,
        },
    )
    assert run_resp.status_code == 200
    exec_id = run_resp.headers["X-TTS-Execution-Id"]
    plan = EvacuationPlanResponse.model_validate(run_resp.json())
    assert plan.is_simulated is True
    assert len(plan.zone_tts_results) >= 1

    # Stream full SSE events
    sse_full = client.get(f"/api/v1/executions/{exec_id}/events")
    assert sse_full.status_code == 200
    assert sse_full.headers["content-type"].startswith("text/event-stream")
    assert "id: 1\n" in sse_full.text
    assert "event: execution.started\n" in sse_full.text
    assert "event: safety.verified\n" in sse_full.text

    # Reconnect replay after sequence 2
    sse_replay = client.get(
        f"/api/v1/executions/{exec_id}/events",
        headers={"Last-Event-ID": "2"},
    )
    assert sse_replay.status_code == 200
    assert "id: 1\n" not in sse_replay.text
    assert "id: 2\n" not in sse_replay.text
    assert "id: 3\n" in sse_replay.text


def test_scenario_3_inconsistent_route_to_shelter_rejected_by_safety_gate(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "integrated_s3.db"
    client = _integrated_client(db_file)

    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": ProviderType.HISTORICAL_REPLAY.value,
            "requested_by": "eoc-lead-03",
            "severity_multiplier": 1.0,
            "blocked_road_segment_ids": [],
            "safety_buffer_minutes": 10.0,
        },
    )
    assert run_resp.status_code == 200
    raw = run_resp.json()
    # Tamper: mark all routes unavailable while keeping non-zero shelter allocation
    for r in raw["route_assessments"]:
        r["is_available"] = False
    if raw["shelter_allocations"]:
        raw["shelter_allocations"][0]["assigned_population"] = max(
            1, raw["shelter_allocations"][0]["assigned_population"]
        )
    tampered = EvacuationPlanResponse.model_validate(raw)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = SafetyVerifier().verify_plan(tampered, dataset)
    assert report.passed is False
    safe_05 = next(r for r in report.invariant_results if r.rule_id == "SAFE-05")
    assert safe_05.passed is False


def test_world_state_advancement_invalidates_prior_plan_for_approval_and_briefing(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "integrated_ws_inv.db"
    client = _integrated_client(db_file)

    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": ProviderType.HISTORICAL_REPLAY.value,
            "requested_by": "eoc-lead-01",
            "severity_multiplier": 0.7,
            "blocked_road_segment_ids": [],
            "safety_buffer_minutes": 10.0,
        },
    )
    assert run_resp.status_code == 200
    prior_plan = EvacuationPlanResponse.model_validate(run_resp.json())
    prior_digest = run_resp.headers["X-Plan-Digest"]
    assert prior_plan.world_state_version == 1

    # Advance world state with a newly blocked road segment
    ws_resp = client.post(
        "/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"newly_blocked_segments": ["SEG-COAST-BRIDGE-1"]},
    )
    assert ws_resp.status_code == 200
    assert ws_resp.json()["world_state_version"] == 2
    assert ws_resp.json()["prior_plans_invalidated"] is True

    # Attempting to approve the invalidated plan MUST fail with 409 Conflict
    apr_resp = client.post(
        f"/api/v1/plans/{prior_plan.plan_id}/approval",
        headers={"Authorization": "Bearer ic-live-token", "If-Match": prior_digest},
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Attempting to approve stale invalidated plan.",
            "acknowledges_simulation_prototype": True,
        },
    )
    assert apr_resp.status_code == 409

    # Briefing for invalidated plan MUST stay draft/unapproved
    brief_resp = client.get(f"/api/v1/plans/{prior_plan.plan_id}/briefing")
    assert brief_resp.status_code == 200
    assert brief_resp.json()["approved_for_publication"] is False
    assert brief_resp.json()["briefing_label"] == "DRAFT_UNAPPROVED_DO_NOT_PUBLISH"
    assert brief_resp.json()["executive_briefing"].startswith("[DRAFT - UNAPPROVED]")
