"""Unit and integration tests for Exotel Voice & SMS communications subsystem."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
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
    assert mask_phone("9876543210") == "******3210"
    assert mask_phone("1234") == "****"


def test_exotel_recipient_safety_gate_and_dtmf_callback(
    tmp_path: Path, monkeypatch
) -> None:
    client = _client(tmp_path)
    monkeypatch.setenv("EXOTEL_API_KEY", "test-key")
    monkeypatch.setenv("EXOTEL_API_TOKEN", "test-token")
    monkeypatch.setenv("EXOTEL_SID", "oslabs1")
    monkeypatch.setenv("EXOTEL_CALLER_ID", "08040270034")

    monkeypatch.setenv("EXOTEL_APP_ID", "1405263")
    monkeypatch.setenv("EXOTEL_CALLBACK_BASE_URL", "https://example.invalid")
    monkeypatch.setenv("EXOTEL_WEBHOOK_TOKEN", "test-webhook-token")
    webhook = {"X-Exotel-Webhook-Token": "test-webhook-token"}

    # 1. Unauthorized recipient creation rejected (401)
    unauth = client.post(
        "/api/v1/communications/recipients",
        json={
            "recipient_id": "REC-01",
            "phone_number": "9876543210",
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
            "phone_number": "9876543210",
            "scenario_id": "coastal-cyclone-hist-01",
            "zone_id": "ZONE-INLAND-02",
            "preferred_language": "en",
            "voice_enabled": True,
            "consent_confirmed": True,
        },
    )
    assert rec.status_code == 200
    assert rec.json()["recipient"]["phone_masked"] == "******3210"
    assert "9876543210" not in rec.text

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

    calls: list[dict[str, str]] = []

    def _exotel_handler(request: httpx.Request) -> httpx.Response:
        from urllib.parse import parse_qs

        assert str(request.url).endswith("/Calls/connect.json")
        assert "Authorization" in request.headers
        parsed = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        assert parsed["Url"].endswith("/exoml/start_voice/1405263")
        assert parsed["StatusCallbackContentType"] == "application/json"
        calls.append(parsed)
        return httpx.Response(
            200, json={"Call": {"Sid": "CALL-SID-MOCK-001", "Status": "queued"}}
        )

    monkeypatch.setattr(
        "app.services.exotel_service._create_exotel_http_client",
        lambda timeout=15.0: httpx.Client(
            transport=httpx.MockTransport(_exotel_handler), timeout=timeout
        ),
    )

    disp = client.post(
        "/api/v1/communications/dispatch",
        headers={"Authorization": "Bearer ic-live-token"},
        json={"plan_id": plan["plan_id"], "zone_id": "ZONE-INLAND-02"},
    )
    assert disp.status_code == 200
    assert disp.json()["total"] == 1
    assert disp.json()["dispatches"][0]["provider_sid"] == "CALL-SID-MOCK-001"
    assert disp.json()["dispatches"][0]["acknowledgement_status"] == "NONE"

    dispatch_id = disp.json()["dispatches"][0]["dispatch_id"]
    assert calls[0]["CustomField"] == dispatch_id
    approved = {
        "plan_id": plan["plan_id"],
        "zone_id": "ZONE-INLAND-02",
        "recipient_id": "REC-01",
        "expected_plan_revision": plan["plan_revision"],
    }
    official = {"Authorization": "Bearer ic-live-token"}
    assert (
        client.post(
            "/api/v1/communications/dispatch", headers=official, json=approved
        ).status_code
        == 200
    )
    assert len(calls) == 1

    provider = "/api/v1/communications/exotel"
    identifiers = {"CallSid": "CALL-SID-MOCK-001", "CustomField": dispatch_id}
    assert (
        client.post(
            f"{provider}/callback", json={**identifiers, "Status": "in-progress"}
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"{provider}/callback",
            headers=webhook,
            json={**identifiers, "Status": "in-progress", "AccountSid": "wrong-sid"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"{provider}/callback",
            headers=webhook,
            json={**identifiers, "Status": "in-progress"},
        ).status_code
        == 200
    )

    assert client.get(f"{provider}/gather", params=identifiers).status_code == 403
    assert (
        client.get(
            f"{provider}/gather",
            headers=webhook,
            params={**identifiers, "CallSid": "mismatch"},
        ).status_code
        == 404
    )
    gather = client.get(f"{provider}/gather", headers=webhook, params=identifiers)
    assert gather.status_code == 200
    assert gather.headers["cache-control"] == "no-store"
    prompt = gather.json()
    assert prompt["max_input_digits"] == 1
    assert prompt["repeat_menu"] == 0
    assert prompt["gather_prompt"]["text"].startswith(
        "This is a CallForRescue simulation exercise, not a real emergency."
    )
    assert "ZONE-INLAND-02" in prompt["gather_prompt"]["text"]
    assert "Press 3" not in prompt["gather_prompt"]["text"]
    preview = client.post(
        "/api/v1/communications/preview", headers=official, json=approved
    )
    assert preview.json()["text"] == prompt["gather_prompt"]["text"]

    assert (
        client.get(
            f"{provider}/passthru",
            headers=webhook,
            params={**identifiers, "digits": '"3"'},
        ).status_code
        == 409
    )
    assert (
        client.get(
            f"{provider}/passthru", headers=webhook, params=identifiers
        ).status_code
        == 409
    )

    def dispatch_state():
        return client.get("/api/v1/communications/dispatches", headers=official).json()[
            "dispatches"
        ][0]

    class AfterExpiry(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromisoformat(plan["expires_at"]).astimezone(
                tz or UTC
            ) + timedelta(minutes=1)

    with monkeypatch.context() as clock:
        clock.setattr("app.services.exotel_service.datetime", AfterExpiry)
        expired = client.get(f"{provider}/gather", headers=webhook, params=identifiers)
        assert expired.status_code == 409
        assert "EXPIRED_PLAN" in expired.text

    assert dispatch_state()["acknowledgement_status"] == "NONE"
    assert dispatch_state()["transport_status"] == "ANSWERED"
    for digit in ['"1"', '"1"', '"2"', '"2"']:
        assert (
            client.get(
                f"{provider}/passthru",
                headers=webhook,
                params={**identifiers, "digits": digit},
            ).status_code
            == 200
        )
        expected = "ACKNOWLEDGED" if digit == '"1"' else "ASSISTANCE_REQUESTED"
        assert dispatch_state()["acknowledgement_status"] == expected
    reports = client.get("/api/v1/field-reports").json()["reports"]
    assert (
        sum(
            r["report_type"] == "ASSISTANCE_REQUEST"
            and r["target_id"] == "ZONE-INLAND-02"
            for r in reports
        )
        == 1
    )

    assert (
        client.post(
            f"{provider}/callback",
            headers=webhook,
            data={**identifiers, "Status": "completed"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"{provider}/callback",
            headers=webhook,
            json={**identifiers, "Status": "in-progress"},
        ).status_code
        == 200
    )
    assert dispatch_state()["transport_status"] == "COMPLETED"

    assert (
        client.post(
            "/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
            headers=official,
            json={"reason": "Withdraw approved guidance"},
        ).status_code
        == 200
    )
    assert (
        client.get(
            f"{provider}/gather", headers=webhook, params=identifiers
        ).status_code
        == 409
    )
    assert (
        client.get(
            f"{provider}/passthru",
            headers=webhook,
            params={**identifiers, "digits": "1"},
        ).status_code
        == 409
    )
