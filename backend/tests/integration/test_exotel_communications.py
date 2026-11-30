"""Unit and integration tests for Exotel Voice & SMS communications subsystem."""

from __future__ import annotations

import json
from pathlib import Path

from app.core import AppSettings
from app.main import create_integrated_app
from app.services.exotel_service import mask_phone
from fastapi.testclient import TestClient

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


def _client(tmp_path: Path) -> TestClient:
    db_path = tmp_path / "exotel_test.db"
    settings = AppSettings(sqlite_db_path=db_path, official_tokens_json=TEST_TOKENS)
    return TestClient(create_integrated_app(settings=settings, db_path=db_path))


def test_mask_phone() -> None:
    assert mask_phone("08249587790") == "*******7790"
    assert mask_phone("1234") == "****"


def test_exotel_recipient_safety_gate_and_dtmf_callback(
    tmp_path: Path, monkeypatch
) -> None:
    client = _client(tmp_path)
    monkeypatch.setenv("EXOTEL_API_KEY", "test-key")
    monkeypatch.setenv("EXOTEL_API_TOKEN", "test-token")
    monkeypatch.setenv("EXOTEL_SID", "oslabs1")
    monkeypatch.setenv("EXOTEL_CALLER_ID", "08040270034")

    # 1. Unauthorized recipient creation rejected (401)
    unauth = client.post(
        "/api/v1/communications/recipients",
        json={
            "recipient_id": "REC-01",
            "phone_number": "08249587790",
            "scenario_id": "coastal-cyclone-hist-01",
            "zone_id": "ZONE-INLAND-02",
        },
    )
    assert unauth.status_code == 401

    # 2. Authorized recipient creation masks phone number
    rec = client.post(
        "/api/v1/communications/recipients",
        headers={"Authorization": "Bearer ic-live-token"},
        json={
            "recipient_id": "REC-01",
            "phone_number": "08249587790",
            "scenario_id": "coastal-cyclone-hist-01",
            "zone_id": "ZONE-INLAND-02",
            "preferred_language": "en",
            "voice_enabled": True,
            "consent_confirmed": True,
        },
    )
    assert rec.status_code == 200
    assert rec.json()["recipient"]["phone_masked"] == "*******7790"
    assert "08249587790" not in rec.text

    # 3. Run scenario -> unapproved plan dispatch MUST fail (409)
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
    plan = run_resp.json()

    blocked_disp = client.post(
        "/api/v1/communications/dispatch",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"plan_id": plan["plan_id"], "zone_id": "ZONE-INLAND-02"},
    )
    assert blocked_disp.status_code == 409
    assert "UNAPPROVED_PLAN" in blocked_disp.text

    # 4. Approve plan -> dispatch succeeds with mocked Exotel HTTP response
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
            "rationale": "Approve for voice dispatch test.",
            "acknowledges_simulation_prototype": True,
            "expected_world_state_version": plan["world_state_version"],
            "expected_plan_revision": 1,
        },
    )
    assert apr.status_code == 200

    class _FakeResp:
        status_code = 200

        @staticmethod
        def json() -> dict:
            return {"Call": {"Sid": "CALL-SID-MOCK-001", "Status": "queued"}}

    monkeypatch.setattr("httpx.Client.post", lambda self, *a, **kw: _FakeResp())

    disp = client.post(
        "/api/v1/communications/dispatch",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"plan_id": plan["plan_id"], "zone_id": "ZONE-INLAND-02"},
    )
    assert disp.status_code == 200
    assert disp.json()["total"] == 1
    assert disp.json()["dispatches"][0]["provider_sid"] == "CALL-SID-MOCK-001"
    assert disp.json()["dispatches"][0]["acknowledgement_status"] == "NONE"

    # 5. Callback with wrong AccountSid -> 403
    bad_cb = client.post(
        "/api/v1/communications/exotel/callback",
        params={"AccountSid": "wrong-sid", "CallSid": "CALL-SID-MOCK-001", "Status": "in-progress"},
    )
    assert bad_cb.status_code == 403

    # 6. ANSWERED callback does NOT mark ACKNOWLEDGED
    ans_cb = client.post(
        "/api/v1/communications/exotel/callback",
        params={"AccountSid": "oslabs1", "CallSid": "CALL-SID-MOCK-001", "Status": "in-progress"},
    )
    assert ans_cb.status_code == 200
    assert ans_cb.json()["dispatch"]["transport_status"] == "ANSWERED"
    assert ans_cb.json()["dispatch"]["acknowledgement_status"] == "NONE"

    # 7. Keypad 2 -> ASSISTANCE_REQUESTED + FieldReportRecord created
    dtmf2 = client.post(
        "/api/v1/communications/exotel/callback",
        params={"AccountSid": "oslabs1", "CallSid": "CALL-SID-MOCK-001", "Digits": "2"},
    )
    assert dtmf2.status_code == 200
    assert dtmf2.json()["dispatch"]["acknowledgement_status"] == "ASSISTANCE_REQUESTED"
    reports = client.get("/api/v1/field-reports").json()["reports"]
    assert any(r["report_type"] == "ASSISTANCE_REQUEST" and r["target_id"] == "ZONE-INLAND-02" for r in reports)
