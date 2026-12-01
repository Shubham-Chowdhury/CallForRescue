"""Regression tests for the local simulation approval and real dispatch entry point."""

import json
from pathlib import Path

import httpx
from app.api.demo import DemoSessions
from app.core import AppSettings
from app.main import create_integrated_app
from fastapi.testclient import TestClient

ORIGIN = "http://127.0.0.1:5173"
BROWSER = {"Origin": ORIGIN}
OFFICIAL = {"Authorization": "Bearer test-operator"}
SCENARIO = "coastal-cyclone-demo-v3"


def test_demo_pairing_requires_official_and_explicit_review(
    tmp_path: Path, monkeypatch
) -> None:
    db = tmp_path / "demo.db"
    registry = json.dumps(
        {
            "test-operator": {
                "official_id": "OFF-IC-104",
                "official_name": "Capt. R. Nair",
                "official_role": "Incident Commander",
                "can_approve": True,
            }
        }
    )
    settings = AppSettings(
        demo_mode=True,
        demo_origin=ORIGIN,
        demo_recipient_id="REC-DEMO",
        official_tokens_json=registry,
        sqlite_db_path=db,
    )
    for key, value in {
        "EXOTEL_APP_ID": "1405263",
        "EXOTEL_API_KEY": "test-key",
        "EXOTEL_API_TOKEN": "test-token",
        "EXOTEL_SID": "test",
        "EXOTEL_CALLER_ID": "08000000000",
        "EXOTEL_WEBHOOK_TOKEN": "test-webhook",
        "EXOTEL_CALLBACK_BASE_URL": "https://example.invalid",
    }.items():
        monkeypatch.setenv(key, value)

    monkeypatch.setattr(DemoSessions, "callback_ready", lambda *_: True)
    submitted = []

    def provider_post(self, url, *, auth, data):
        assert url.endswith("/Calls/connect.json")
        assert data["Url"].endswith("/1405263")
        submitted.append(data["CustomField"])
        return httpx.Response(
            200, json={"Call": {"Sid": "provider-test-sid", "Status": "in-progress"}}
        )

    monkeypatch.setattr(httpx.Client, "post", provider_post)

    with TestClient(
        create_integrated_app(settings=settings, db_path=db),
        base_url="http://127.0.0.1:8000",
        client=("127.0.0.1", 50999),
    ) as client:
        base = "/api/v1"
        assert (
            client.post(
                f"{base}/demo/session", headers={"Origin": "http://evil.invalid"}
            ).status_code
            == 403
        )
        pairing = client.post(f"{base}/demo/session", headers=BROWSER)
        assert pairing.status_code == 200
        cookie = pairing.headers["Set-Cookie"]
        assert "HttpOnly" in cookie and "SameSite=strict" in cookie
        code = pairing.json()["pairing_code"]
        assert client.post(f"{base}/demo/pair/{code}").status_code == 401
        assert (
            client.post(f"{base}/demo/pair/{code}", headers=OFFICIAL).status_code == 204
        )
        assert (
            client.post(f"{base}/demo/pair/{code}", headers=OFFICIAL).status_code == 404
        )
        session = client.get(f"{base}/demo/session", headers=BROWSER).json()
        assert session["official"]["official_id"] == "OFF-IC-104"
        assert "test-operator" not in json.dumps(session)
        action = {**BROWSER, "X-Demo-CSRF": session["csrf"]}
        rec = client.post(
            f"{base}/communications/recipients",
            headers=OFFICIAL,
            json={
                "recipient_id": "REC-DEMO",
                "phone_number": "09000000001",
                "scenario_id": SCENARIO,
                "zone_id": "ZONE-INLAND-02",
                "preferred_language": "en",
                "consent_confirmed": True,
            },
        )
        assert rec.status_code == 200
        assert client.get(f"{base}/communications/recipients").status_code == 401

        run = client.post(
            f"{base}/scenarios/run",
            json={
                "scenario_id": SCENARIO,
                "provider_type": "synthetic_simulation",
                "requested_by": "demo-test",
                "severity_multiplier": 1,
                "safety_buffer_minutes": 10,
                "segment_closure_times": {"SEG-DIRECT-ESCAPE-4": 180},
                "blocked_road_segment_ids": ["SEG-ESTUARY-BRIDGE-5"],
            },
        )
        assert run.status_code == 200
        p = run.json()
        assert p["safety_verification"]["passed"]
        assert p["lifecycle_status"] == "PENDING_OFFICIAL_APPROVAL"
        assert sum(a["unassigned_overflow"] for a in p["shelter_allocations"]) == 1800
        assert any(
            "SEG-ESTUARY-BRIDGE-5" in r["blocked_segments"]
            for r in p["route_assessments"]
        )
        inland = next(
            z for z in p["zone_tts_results"] if z["zone_id"] == "ZONE-INLAND-02"
        )
        assert inland["time_to_safety_minutes"] == 229.4
        assert inland["safety_margin_minutes"] == 30.6
        detour = next(
            r
            for r in p["route_assessments"]
            if r["route_id"] == inland["recommended_route_id"]
        )
        assert "SEG-DIRECT-ESCAPE-4" not in detour["segment_ids"]
        demo_plan = f"{base}/demo/plans/{p['plan_id']}"
        review = {
            "plan_digest": run.headers["X-Plan-Digest"],
            "plan_revision": p["plan_revision"],
            "world_state_version": p["world_state_version"],
            "unresolved_population": 1800,
            "reviewed_simulation": True,
        }
        assert (
            client.get(f"{demo_plan}/voice", headers=BROWSER).json()["eligible"]
            is False
        )
        assert (
            client.post(
                f"{demo_plan}/approval", headers=BROWSER, json=review
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"{demo_plan}/approval",
                headers=action,
                json={**review, "unresolved_population": 0},
            ).status_code
            == 409
        )
        assert (
            client.post(
                f"{demo_plan}/approval",
                headers=action,
                json={**review, "plan_revision": 99},
            ).status_code
            == 409
        )
        assert (
            client.post(
                f"{demo_plan}/approval", headers=action, json=review
            ).status_code
            == 200
        )
        assert submitted == []

        voice = client.get(f"{demo_plan}/voice", headers=BROWSER).json()
        assert voice["eligible"]
        assert voice["recipient"]["phone_masked"].endswith("0001")
        assert "09000000001" not in json.dumps(voice)
        assert voice["message"].startswith(
            "This is a CallForRescue simulation exercise"
        )
        dispatch_review = {
            k: review[k] for k in ("plan_revision", "world_state_version")
        }
        dispatch_review["message_hash"] = voice["message_hash"]
        assert (
            client.post(
                f"{demo_plan}/voice", headers=BROWSER, json=dispatch_review
            ).status_code
            == 403
        )
        result = client.post(f"{demo_plan}/voice", headers=action, json=dispatch_review)
        assert result.status_code == 200
        dispatch = result.json()["dispatch"]
        assert dispatch["transport_status"] == "PROVIDER_ACCEPTED"
        assert dispatch["acknowledgement_status"] == "NONE"
        assert (
            client.post(
                f"{demo_plan}/voice", headers=action, json=dispatch_review
            ).status_code
            == 409
        )
        assert submitted == [dispatch["dispatch_id"]]
        ack = client.get(
            f"{base}/communications/exotel/passthru",
            params={
                "CallSid": dispatch["provider_sid"],
                "CustomField": dispatch["dispatch_id"],
                "digits": '"1"',
            },
            headers={"X-Exotel-Webhook-Token": "test-webhook"},
        )
        assert ack.status_code == 200
        assert (
            client.get(f"{demo_plan}/voice", headers=BROWSER).json()["dispatch"][
                "acknowledgement_status"
            ]
            == "ACKNOWLEDGED"
        )

        # A timing-only scenario change withdraws the previously reviewed plan.
        changed = client.post(
            f"{base}/scenarios/run",
            json={
                "scenario_id": SCENARIO,
                "provider_type": "synthetic_simulation",
                "requested_by": "demo-test",
                "severity_multiplier": 1,
                "safety_buffer_minutes": 10,
                "segment_closure_times": {"SEG-DIRECT-ESCAPE-4": 175},
                "blocked_road_segment_ids": ["SEG-ESTUARY-BRIDGE-5"],
            },
        )
        assert changed.status_code == 200
        assert changed.json()["world_state_version"] != p["world_state_version"]
        assert client.get(f"{demo_plan}/voice", headers=BROWSER).status_code == 409
        assert submitted == [dispatch["dispatch_id"]]


def test_demo_routes_disabled_by_default(tmp_path: Path) -> None:
    with TestClient(
        create_integrated_app(db_path=tmp_path / "disabled.db"),
        base_url="http://127.0.0.1:8000",
        client=("127.0.0.1", 50999),
    ) as client:
        assert client.get("/api/v1/demo/session", headers=BROWSER).json() == {
            "enabled": False
        }
        assert client.post("/api/v1/demo/session", headers=BROWSER).status_code == 404
