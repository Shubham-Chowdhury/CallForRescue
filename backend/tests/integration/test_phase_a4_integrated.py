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


def test_llm_fact_validator_rejects_ungrounded_numbers_and_falls_back(tmp_path: Path) -> None:
    """A2/A7: Independent post-schema validation rejects ungrounded LLM numbers and falls back."""
    from app.divisions.pipeline import (
        BriefingSummaryDraft,
        CommunicationAndAccessibilityDivision,
    )
    from app.providers import get_default_provider_registry
    from tts_contracts import EvacuationWave

    class _UngroundedLLM:
        provider_name = "mock-bad-llm"
        is_live_provider = True

        def generate_structured(self, prompt: str, response_model):  # type: ignore[no-untyped-def]
            return BriefingSummaryDraft(
                english_summary="Wave 1 ZONE-INLAND-02 has fabricated margin 999.9m.",
                assamese_summary="Assamese summary",
            )

    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")
    waves = [
        EvacuationWave(
            wave_number=1,
            zone_ids=["ZONE-INLAND-02"],
            staging_start_offset_minutes=0.0,
            target_shelter_ids=["SHLT-HIGH-GROUND-01"],
            instruction_summary=(
                "Wave 1: ZONE-INLAND-02 status=SAFE_MARGIN, "
                "T_safety=189.4m vs T_impact=220.0m (margin=30.6m)."
            ),
            calculation_refs=["eng-03-run-test-001"],
        )
    ]
    div4 = CommunicationAndAccessibilityDivision(llm_provider=_UngroundedLLM())  # type: ignore[arg-type]
    briefing, assessment, mode = div4.run(dataset, waves, ["eng-03-run-test-001"])
    assert mode == "chief_deterministic_fallback"
    assert "999.9" not in briefing
    assert any("Ungrounded numeric values" in w for w in assessment.warnings)


def test_unexpired_approved_plan_invalidated_and_recalculated_on_road_closure(
    tmp_path: Path,
) -> None:
    """A3: Unexpired approved plan is invalidated on world-state advance, preserves audit, and affects next run."""
    client = _integrated_client(tmp_path / "a3_invalidation.db")

    # 1. Run feasible cyclone scenario & approve
    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": "historical_replay",
            "requested_by": "eoc-lead",
            "severity_multiplier": 0.5,
            "safety_buffer_minutes": 5.0,
        },
    )
    assert run_resp.status_code == 200
    plan_id = run_resp.json()["plan_id"]
    digest = run_resp.headers["X-Plan-Digest"]
    ws_v1 = run_resp.json()["world_state_version"]

    apr_resp = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={"Authorization": "Bearer ic-live-token", "If-Match": digest},
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Initial approval prior to road closure.",
            "acknowledges_simulation_prototype": True,
            "expected_world_state_version": ws_v1,
            "expected_plan_revision": 1,
        },
    )
    assert apr_resp.status_code == 200
    assert client.get(f"/api/v1/plans/{plan_id}/briefing").json()["approved_for_publication"] is True

    # 2. Advance world state with verified road closure SEG-DIRECT-ESCAPE-4
    ws_resp = client.post(
        "/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"newly_blocked_segments": ["SEG-DIRECT-ESCAPE-4"]},
    )
    assert ws_resp.status_code == 200
    assert ws_resp.json()["world_state_version"] == 2

    # 3. Prior approved plan & briefing are now withdrawn/ineligible, but historical approval preserved
    brief_after = client.get(f"/api/v1/plans/{plan_id}/briefing").json()
    assert brief_after["approved_for_publication"] is False
    assert brief_after["briefing_label"] == "DRAFT_UNAPPROVED_DO_NOT_PUBLISH"

    plan_after = client.get(f"/api/v1/plans/{plan_id}").json()
    assert plan_after["invalidated_at"] is not None
    assert plan_after["official_approval"] is not None
    assert plan_after["official_approval"]["official_id"] == "OFF-IC-104"

    reapprove = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={"Authorization": "Bearer ic-live-token", "If-Match": digest},
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Retry stale approval.",
            "acknowledges_simulation_prototype": True,
        },
    )
    assert reapprove.status_code == 409
    assert "invalidated" in reapprove.text.lower()

    # 4. Subsequent run incorporates verified road closure SEG-DIRECT-ESCAPE-4 & requires fresh approval
    rerun_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": "historical_replay",
            "requested_by": "eoc-lead",
            "severity_multiplier": 0.5,
            "safety_buffer_minutes": 5.0,
        },
    )
    assert rerun_resp.status_code == 200
    rerun = rerun_resp.json()
    assert rerun["world_state_version"] >= 2
    assert rerun["lifecycle_status"] == "PENDING_OFFICIAL_APPROVAL"
    seg_direct_routes = [
        r for r in rerun["route_assessments"] if "SEG-DIRECT-ESCAPE-4" in r["segment_ids"]
    ]
    assert all(not r["is_available"] for r in seg_direct_routes)


def test_field_reports_idempotency_verification_and_operational_event_replay(
    tmp_path: Path,
) -> None:
    """A5/A6: Idempotent field reports, unverified isolation, official verification, and event replay."""
    client = _integrated_client(tmp_path / "a5_a6_field_events.db")

    # 1. Submit ROAD_CLOSURE idempotently
    sub1 = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-road-001",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ROAD_CLOSURE",
            "target_id": "SEG-DIRECT-ESCAPE-4",
            "summary": "Bridge approach flooded at KM 4",
            "submitted_by": "vol-team-alpha",
        },
    )
    assert sub1.status_code == 200
    assert sub1.json()["created"] is True
    report_id = sub1.json()["report"]["report_id"]

    sub2 = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-road-001",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ROAD_CLOSURE",
            "target_id": "SEG-DIRECT-ESCAPE-4",
            "summary": "Bridge approach flooded at KM 4",
            "submitted_by": "vol-team-alpha",
        },
    )
    assert sub2.status_code == 200
    assert sub2.json()["created"] is False
    assert sub2.json()["report"]["report_id"] == report_id

    # 2. Submit ASSISTANCE_REQUEST and SHELTER_CHECKIN
    assist = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-assist-001",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ASSISTANCE_REQUEST",
            "target_id": "HH-042",
            "summary": "Elderly resident needs wheelchair transport",
            "submitted_by": "hh-portal",
        },
    )
    assert assist.status_code == 200

    # 3. Unverified report MUST NOT alter world state; run scenario & verify ws=1
    run1 = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": "historical_replay",
            "requested_by": "eoc-lead",
            "severity_multiplier": 0.5,
            "safety_buffer_minutes": 5.0,
        },
    )
    assert run1.status_code == 200
    assert run1.json()["world_state_version"] == 1

    # 4. Official verifies ROAD_CLOSURE -> advances world state to v2
    unauth = client.post(
        f"/api/v1/field-reports/{report_id}/verify",
        json={"decision": "VERIFIED", "notes": "Unauthorized attempt"},
    )
    assert unauth.status_code == 401

    verify = client.post(
        f"/api/v1/field-reports/{report_id}/verify",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"decision": "VERIFIED", "notes": "Confirmed by district engineer"},
    )
    assert verify.status_code == 200
    assert verify.json()["report"]["verification_status"] == "VERIFIED"
    assert verify.json()["report"]["world_state_version"] == 2

    # 5. Operational event stream lists persisted events & supports SSE replay
    evts = client.get("/api/v1/events", params={"scenario_id": "coastal-cyclone-hist-01"})
    assert evts.status_code == 200
    evt_types = [e["event_type"] for e in evts.json()["events"]]
    assert "field_report.submitted" in evt_types
    assert "field_report.verified" in evt_types
    assert "world_state.advanced" in evt_types
    assert "plan.invalidated" in evt_types
    assert evts.json()["stream_mode"] == "persisted_replay"

    first_seq = evts.json()["events"][0]["seq"]
    sse = client.get(
        "/api/v1/events/stream",
        params={"scenario_id": "coastal-cyclone-hist-01"},
        headers={"Last-Event-ID": str(first_seq)},
    )
    assert sse.status_code == 200
    assert sse.headers["x-tts-stream-kind"] == "persisted_replay"
    assert f"id: {first_seq}" not in sse.text


def test_cumulative_road_closures_and_field_report_security_redaction(
    tmp_path: Path,
) -> None:
    """TASK 2/3: Cumulative world-state closures, rejected report isolation, 409 repeat verify, and PII redaction."""
    client = _integrated_client(tmp_path / "task2_3_cumulative_security.db")

    # 1. Submit ASSISTANCE_REQUEST with private household ID -> event log must redact PII
    assist = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-pii-001",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ASSISTANCE_REQUEST",
            "target_id": "HH-PRIVATE-999",
            "summary": "Private medical oxygen request at House 999",
            "submitted_by": "hh-user-999",
        },
    )
    assert assist.status_code == 200
    evts = client.get("/api/v1/events", params={"scenario_id": "coastal-cyclone-hist-01"}).json()["events"]
    assist_evt = next(e for e in evts if e["event_type"] == "field_report.submitted")
    assert assist_evt["actor_id"] == "redacted-household"
    assert assist_evt["payload"].get("redacted") is True
    assert "HH-PRIVATE-999" not in json.dumps(assist_evt)

    # 2. Submit ROAD_CLOSURE and REJECT it -> must NOT advance world state; repeat verify -> 409
    bad_road = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-bad-road-001",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ROAD_CLOSURE",
            "target_id": "SEG-DIRECT-ESCAPE-4",
            "summary": "Unconfirmed rumor",
            "submitted_by": "anon-01",
        },
    )
    bad_id = bad_road.json()["report"]["report_id"]
    rej = client.post(
        f"/api/v1/field-reports/{bad_id}/verify",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"decision": "REJECTED", "notes": "Road confirmed open"},
    )
    assert rej.status_code == 200
    assert "world_state_version" not in rej.json()["report"]

    repeat = client.post(
        f"/api/v1/field-reports/{bad_id}/verify",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"decision": "VERIFIED", "notes": "Duplicate attempt"},
    )
    assert repeat.status_code == 409

    # 3. Cumulative world-state updates: block SEG-DIRECT-ESCAPE-4, then verify SEG-COASTAL-LINK-1
    ws1 = client.post(
        "/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"newly_blocked_segments": ["SEG-DIRECT-ESCAPE-4"]},
    )
    assert ws1.status_code == 200

    good_road = client.post(
        "/api/v1/field-reports",
        json={
            "client_submission_id": "sub-good-road-002",
            "scenario_id": "coastal-cyclone-hist-01",
            "report_type": "ROAD_CLOSURE",
            "target_id": "SEG-COASTAL-LINK-1",
            "summary": "Confirmed washout",
            "submitted_by": "eng-field-02",
        },
    )
    good_id = good_road.json()["report"]["report_id"]
    ver = client.post(
        f"/api/v1/field-reports/{good_id}/verify",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"decision": "VERIFIED", "notes": "Confirmed"},
    )
    assert ver.status_code == 200
    assert ver.json()["report"]["world_state_version"] >= 2

    # Subsequent run must have BOTH segments blocked
    run = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-hist-01",
            "provider_type": "historical_replay",
            "requested_by": "eoc-lead",
            "severity_multiplier": 0.5,
            "safety_buffer_minutes": 5.0,
        },
    )
    assert run.status_code == 200
    routes = run.json()["route_assessments"]
    for seg in ("SEG-DIRECT-ESCAPE-4", "SEG-COASTAL-LINK-1"):
        matching = [r for r in routes if seg in r["segment_ids"]]
        assert all(not r["is_available"] for r in matching)


def test_hackathon_demo_v3_scheduled_and_immediate_closures_e2e(tmp_path: Path) -> None:
    """P0 Demo: coastal-cyclone-demo-v3 before/after with scheduled T+180m & immediate bridge closure."""
    client = _integrated_client(tmp_path / "demo_v3_e2e.db")

    # 1. Before: all 12,500 feasible, 0 unresolved
    before = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-demo-v3",
            "provider_type": "synthetic_simulation",
            "requested_by": "demo-lead",
            "severity_multiplier": 1.0,
            "safety_buffer_minutes": 10.0,
            "blocked_road_segment_ids": [],
            "segment_closure_times": {},
        },
    )
    assert before.status_code == 200
    b_json = before.json()
    assert sum(a["assigned_population"] for a in b_json["shelter_allocations"]) == 12500
    assert sum(a["unassigned_overflow"] for a in b_json["shelter_allocations"]) == 0

    # Approve initial plan
    apr = client.post(
        f"/api/v1/plans/{b_json['plan_id']}/approval",
        headers={
            "Authorization": "Bearer ic-live-token",
            "If-Match": before.headers["X-Plan-Digest"],
        },
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Approve initial coastal-cyclone-demo-v3 plan.",
            "acknowledges_simulation_prototype": True,
            "expected_world_state_version": b_json["world_state_version"],
            "expected_plan_revision": 1,
        },
    )
    assert apr.status_code == 200

    # 2. Advance world state with immediate bridge closure + scheduled T+180m corridor closure
    ws = client.post(
        "/api/v1/scenarios/coastal-cyclone-demo-v3/world-state",
        headers={"Authorization": "Bearer ic-live-token"},
        json={
            "newly_blocked_segments": ["SEG-ESTUARY-BRIDGE-5"],
            "segment_closure_times": {"SEG-DIRECT-ESCAPE-4": 180.0},
        },
    )
    assert ws.status_code == 200
    assert client.get(f"/api/v1/plans/{b_json['plan_id']}/briefing").json()["approved_for_publication"] is False

    # 3. After: 10,700 feasible, 1,800 unresolved, inland rerouted to SEG-LOWER-CAUSEWAY-3 -> SEG-MAIN-HIGHWAY-2
    after = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-demo-v3",
            "provider_type": "synthetic_simulation",
            "requested_by": "demo-lead",
            "severity_multiplier": 1.0,
            "safety_buffer_minutes": 10.0,
        },
    )
    assert after.status_code == 200
    a_json = after.json()
    assert sum(a["assigned_population"] for a in a_json["shelter_allocations"]) == 10700
    assert sum(a["unassigned_overflow"] for a in a_json["shelter_allocations"]) == 1800

    inland = next(z for z in a_json["zone_tts_results"] if z["zone_id"] == "ZONE-INLAND-02")
    assert inland["transit_minutes"] == 144.4
    assert inland["time_to_safety_minutes"] == 229.4
    assert inland["safety_margin_minutes"] == 30.6
    rec_route = next(r for r in a_json["route_assessments"] if r["route_id"] == inland["recommended_route_id"])
    assert rec_route["segment_ids"] == ["SEG-LOWER-CAUSEWAY-3", "SEG-MAIN-HIGHWAY-2"]

    estuary = next(z for z in a_json["zone_tts_results"] if z["zone_id"] == "ZONE-ESTUARY-03")
    assert estuary["transit_minutes"] is None
    assert estuary["time_to_safety_minutes"] is None
    assert estuary["safety_margin_minutes"] is None


def test_custom_unseen_scenario_ingestion_and_execution(tmp_path: Path) -> None:
    """Scenario-Independent Architecture: ingest unseen scenario, reject incomplete, run CHIEF, approve."""
    client = _integrated_client(tmp_path / "unseen_scenario.db")
    dataset = {
        "metadata": {
            "scenario_id": "alpine-landslide-unseen-99",
            "title": "Unseen Alpine Landslide Drill 99",
            "hazard_type": "landslide",
            "region_name": "Alpine Valley Sector 99 (Synthetic)",
            "provider_type": "synthetic_simulation",
            "data_provenance": "simulated",
            "is_simulated": True,
            "provenance_label": "Synthetic Unseen Scenario",
            "summary": "Unseen synthetic scenario for scenario-independent verification.",
        },
        "zones": [
            {
                "zone_id": "Z-ALP-01",
                "name": "Upper Ridge",
                "centroid": {"lat": 27.1, "lon": 92.1},
                "total_population": 1200,
                "vulnerable_population": 200,
                "baseline_mobilization_minutes": 15.0,
                "baseline_clearance_minutes": 20.0,
            },
            {
                "zone_id": "Z-ALP-02",
                "name": "Lower Valley",
                "centroid": {"lat": 27.2, "lon": 92.2},
                "total_population": 800,
                "vulnerable_population": 100,
                "baseline_mobilization_minutes": 10.0,
                "baseline_clearance_minutes": 15.0,
            },
        ],
        "shelters": [
            {
                "shelter_id": "SHLT-ALP-01",
                "name": "Alpine Safe Hub",
                "node_id": "N-S1",
                "location": {"lat": 27.3, "lon": 92.3},
                "total_capacity": 3000,
                "occupied_capacity": 0,
                "available_capacity": 3000,
                "has_medical_support": True,
                "has_backup_power": True,
            }
        ],
        "road_segments": [
            {
                "segment_id": "SEG-ALP-1",
                "from_node": "Z-ALP-01",
                "to_node": "N-S1",
                "distance_km": 12.0,
                "base_travel_minutes": 20.0,
                "capacity_vehicles_per_hour": 600,
                "status": "OPEN",
            },
            {
                "segment_id": "SEG-ALP-2",
                "from_node": "Z-ALP-02",
                "to_node": "N-S1",
                "distance_km": 8.0,
                "base_travel_minutes": 15.0,
                "capacity_vehicles_per_hour": 600,
                "status": "OPEN",
            },
        ],
    }
    incomplete_snapshot = {
        "snapshot_id": "SNAP-ALP-99",
        "scenario_id": "alpine-landslide-unseen-99",
        "provider_id": "synthetic-simulation-provider",
        "provider_type": "synthetic_simulation",
        "data_provenance": "simulated",
        "is_simulated": True,
        "provenance_label": "Synthetic Unseen Snapshot",
        "generated_at": "2026-12-01T00:00:00Z",
        "zone_signals": [
            {
                "zone_id": "Z-ALP-01",
                "projected_arrival_minutes": 120.0,
                "raw_intensity_score": 0.7,
                "peak_metric_label": "Slope Displacement",
            }
        ],
        "blocked_segment_ids": [],
    }

    # 1. Incomplete hazard signal must be rejected (422)
    bad_resp = client.post(
        "/api/v1/scenarios/ingest",
        json={"dataset": dataset, "hazard_snapshot": incomplete_snapshot},
    )
    assert bad_resp.status_code == 422

    # 2. Complete snapshot succeeds & registers dynamically
    complete_snapshot = {
        **incomplete_snapshot,
        "zone_signals": [
            *incomplete_snapshot["zone_signals"],
            {
                "zone_id": "Z-ALP-02",
                "projected_arrival_minutes": 140.0,
                "raw_intensity_score": 0.5,
                "peak_metric_label": "Slope Displacement",
            },
        ],
    }
    ok_resp = client.post(
        "/api/v1/scenarios/ingest",
        json={"dataset": dataset, "hazard_snapshot": complete_snapshot},
    )
    assert ok_resp.status_code == 200, ok_resp.text
    assert ok_resp.json()["registered"] is True

    catalog_ids = [s["scenario_id"] for s in client.get("/api/v1/scenarios").json()["scenarios"]]
    assert "alpine-landslide-unseen-99" in catalog_ids

    # 3. Execute unseen scenario through CHIEF + 4 engines + SafetyVerifier + approval
    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "alpine-landslide-unseen-99",
            "provider_type": "synthetic_simulation",
            "requested_by": "eoc-lead",
            "severity_multiplier": 1.0,
            "safety_buffer_minutes": 10.0,
        },
    )
    assert run_resp.status_code == 200
    plan = run_resp.json()
    assert plan["scenario_id"] == "alpine-landslide-unseen-99"
    assert plan["safety_verification"]["passed"] is True
    assert sum(a["assigned_population"] for a in plan["shelter_allocations"]) == 2000

    apr = client.post(
        f"/api/v1/plans/{plan['plan_id']}/approval",
        headers={
            "Authorization": "Bearer ic-live-token",
            "If-Match": run_resp.headers["X-Plan-Digest"],
        },
        json={
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair",
            "official_role": "Incident Commander",
            "decision": "APPROVE",
            "rationale": "Approve unseen alpine scenario.",
            "acknowledges_simulation_prototype": True,
            "expected_world_state_version": plan["world_state_version"],
            "expected_plan_revision": 1,
        },
    )
    assert apr.status_code == 200
    assert client.get(f"/api/v1/plans/{plan['plan_id']}/briefing").json()["approved_for_publication"] is True
