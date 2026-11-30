"""Contract, security, concurrency, and state-machine regression tests (PRD-102 + Prompt 03 fixes)."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import jsonschema
import pytest
from app.core import AppSettings
from app.main import create_app
from app.services import SqlitePlanRepository
from fastapi.testclient import TestClient
from tts_contracts import (
    CONTRACT_VERSION,
    ErrorResponse,
    EvacuationPlanResponse,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    PlanLifecycleStatus,
    ProviderType,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_DIR = REPO_ROOT / "contracts" / "json_schema"
FIXTURES_DIR = REPO_ROOT / "fixtures" / "api"

TEST_TOKEN_REGISTRY = json.dumps(
    {
        "test-official-token-ic-104": {
            "official_id": "OFF-IC-104",
            "official_name": "Capt. R. Nair (Auth Principal)",
            "official_role": "Incident Commander",
            "can_approve": True,
        },
        "test-analyst-token-01": {
            "official_id": "eoc-analyst-01",
            "official_name": "EOC Simulation Analyst",
            "official_role": "EOC Simulation Analyst",
            "can_approve": False,
        },
    }
)

OFFICIAL_HEADERS = {"Authorization": "Bearer test-official-token-ic-104"}
ANALYST_HEADERS = {"X-Official-Token": "test-analyst-token-01"}


def _load_schema(name: str) -> dict:
    return json.loads((SCHEMA_DIR / name).read_text(encoding="utf-8"))


def _load_fixture(name: str) -> dict:
    return json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))


def _test_settings(**overrides: object) -> AppSettings:
    return AppSettings(official_tokens_json=TEST_TOKEN_REGISTRY, **overrides)


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app(settings=_test_settings()))


def _run_plan(client: TestClient, **overrides: object) -> tuple[str, str]:
    run_req = {**_load_fixture("scenario_run_request.sample.json"), **overrides}
    resp = client.post("/api/v1/scenarios/run", json=run_req)
    assert resp.status_code == 200
    return resp.json()["plan_id"], resp.headers["X-Plan-Digest"]


def test_default_app_fails_closed_without_configured_official_tokens() -> None:
    unconfigured_client = TestClient(create_app())
    plan_id, digest = _run_plan(unconfigured_client)
    approval_req = _load_fixture("official_approval_request.sample.json")
    resp = unconfigured_client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json=approval_req,
    )
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "UNAUTHORIZED_OFFICIAL"


def test_run_scenario_returns_pending_plan_and_execution_headers(
    client: TestClient,
) -> None:
    run_req = _load_fixture("scenario_run_request.sample.json")
    response = client.post("/api/v1/scenarios/run", json=run_req)
    assert response.status_code == 200
    assert response.headers["X-TTS-Contract-Version"] == CONTRACT_VERSION
    assert response.headers["X-TTS-Simulation-Mode"] == "true"
    assert response.headers["X-TTS-Execution-Mode"] == "fixture_backed"
    assert len(response.headers["X-Plan-Digest"]) >= 16

    payload = response.json()
    plan = EvacuationPlanResponse.model_validate(payload)
    jsonschema.validate(
        instance=payload, schema=_load_schema("evacuation_plan_response.schema.json")
    )
    assert plan.lifecycle_status == PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL
    assert plan.safety_verification.passed is True
    assert plan.official_approval is None

    fetched = client.get(f"/api/v1/plans/{plan.plan_id}")
    assert fetched.status_code == 200
    assert fetched.json()["plan_id"] == plan.plan_id
    assert fetched.headers["X-Plan-Digest"] == response.headers["X-Plan-Digest"]

    safety_resp = client.get(f"/api/v1/plans/{plan.plan_id}/safety")
    assert safety_resp.status_code == 200
    report = SafetyVerificationReport.model_validate(safety_resp.json())
    jsonschema.validate(
        instance=safety_resp.json(),
        schema=_load_schema("safety_verification_report.schema.json"),
    )
    assert report.plan_id == plan.plan_id
    assert report.override_permitted is False


def test_run_unknown_scenario_returns_404_error_envelope(client: TestClient) -> None:
    response = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "nonexistent-scenario-99",
            "provider_type": "synthetic_simulation",
            "requested_by": "eoc-analyst-01",
        },
    )
    assert response.status_code == 404
    err = ErrorResponse.model_validate(response.json())
    jsonschema.validate(
        instance=response.json(), schema=_load_schema("error_response.schema.json")
    )
    assert err.error.code == "SCENARIO_NOT_FOUND"


def test_missing_plan_returns_404_error_envelope(client: TestClient) -> None:
    for path in (
        "/api/v1/plans/PLAN-MISSING-999",
        "/api/v1/plans/PLAN-MISSING-999/safety",
    ):
        resp = client.get(path)
        assert resp.status_code == 404
        err = ErrorResponse.model_validate(resp.json())
        assert err.error.code == "PLAN_NOT_FOUND"


def test_unauthorized_forbidden_and_spoofed_approval_rejected(
    client: TestClient,
) -> None:
    plan_id, digest = _run_plan(client)
    approval_req = _load_fixture("official_approval_request.sample.json")

    no_auth = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={"If-Match": digest},
        json=approval_req,
    )
    assert no_auth.status_code == 401
    assert no_auth.json()["error"]["code"] == "UNAUTHORIZED_OFFICIAL"

    bad_auth = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={"Authorization": "Bearer wrong-token", "If-Match": digest},
        json=approval_req,
    )
    assert bad_auth.status_code == 401
    assert bad_auth.json()["error"]["code"] == "UNAUTHORIZED_OFFICIAL"

    forbidden_role = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**ANALYST_HEADERS, "If-Match": digest},
        json={
            **approval_req,
            "official_id": "eoc-analyst-01",
            "official_role": "EOC Simulation Analyst",
        },
    )
    assert forbidden_role.status_code == 403
    assert forbidden_role.json()["error"]["code"] == "FORBIDDEN_OFFICIAL_ROLE"

    spoofed_id = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json={**approval_req, "official_id": "OFF-SPOOF-999"},
    )
    assert spoofed_id.status_code == 403
    assert spoofed_id.json()["error"]["code"] == "OFFICIAL_IDENTITY_MISMATCH"


def test_safety_blocked_plan_cannot_be_approved_409_conflict(
    client: TestClient,
) -> None:
    run_resp = client.post(
        "/api/v1/scenarios/run",
        json={
            "scenario_id": "coastal-cyclone-sim-01",
            "provider_type": "synthetic_simulation",
            "requested_by": "eoc-analyst-01",
            "severity_multiplier": 2.0,
        },
    )
    assert run_resp.status_code == 200
    digest = run_resp.headers["X-Plan-Digest"]
    blocked_plan = EvacuationPlanResponse.model_validate(run_resp.json())
    assert blocked_plan.lifecycle_status == PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
    assert blocked_plan.safety_verification.passed is False

    approval_req = _load_fixture("official_approval_request.sample.json")
    approval_resp = client.post(
        f"/api/v1/plans/{blocked_plan.plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json=approval_req,
    )
    assert approval_resp.status_code == 409
    err = ErrorResponse.model_validate(approval_resp.json())
    jsonschema.validate(
        instance=approval_resp.json(),
        schema=_load_schema("error_response.schema.json"),
    )
    assert err.error.code == "SAFETY_GATE_BLOCKED"
    assert "SAFE-04" in err.error.details["failed_rules"]


def test_missing_digest_mismatch_and_expired_plans_rejected_409(
    tmp_path: Path,
) -> None:
    app = create_app(
        settings=_test_settings(
            plan_max_age_minutes=15.0,
            sqlite_db_path=tmp_path / "plans.sqlite3",
        )
    )
    client = TestClient(app)
    plan_id, digest = _run_plan(client)
    plan = EvacuationPlanResponse.model_validate(
        client.get(f"/api/v1/plans/{plan_id}").json()
    )
    approval_req = _load_fixture("official_approval_request.sample.json")

    # Missing mandatory If-Match digest -> 409 STALE_OR_EXPIRED_PLAN
    missing_digest_resp = client.post(
        f"/api/v1/plans/{plan.plan_id}/approval",
        headers=OFFICIAL_HEADERS,
        json=approval_req,
    )
    assert missing_digest_resp.status_code == 409
    assert missing_digest_resp.json()["error"]["code"] == "STALE_OR_EXPIRED_PLAN"

    # Digest mismatch -> 409 STALE_OR_EXPIRED_PLAN
    mismatch_resp = client.post(
        f"/api/v1/plans/{plan.plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": "stale-digest-0000"},
        json=approval_req,
    )
    assert mismatch_resp.status_code == 409
    assert mismatch_resp.json()["error"]["code"] == "STALE_OR_EXPIRED_PLAN"

    # Expired plan created 60 minutes ago -> 409 STALE_OR_EXPIRED_PLAN
    expired_plan = plan.model_copy(
        update={
            "plan_id": "PLAN-EXPIRED-001",
            "created_at": datetime.now(UTC) - timedelta(minutes=60),
        }
    )
    app.state.orchestration_service.save_plan_for_testing(expired_plan)
    expired_digest = client.get("/api/v1/plans/PLAN-EXPIRED-001").headers[
        "X-Plan-Digest"
    ]
    expired_resp = client.post(
        "/api/v1/plans/PLAN-EXPIRED-001/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": expired_digest},
        json=approval_req,
    )
    assert expired_resp.status_code == 409
    assert expired_resp.json()["error"]["code"] == "STALE_OR_EXPIRED_PLAN"
    assert digest != "stale-digest-0000"


def test_concurrent_approval_race_allows_exactly_one_transition(
    tmp_path: Path,
) -> None:
    repo = SqlitePlanRepository(tmp_path / "concurrent.sqlite3")
    app = create_app(settings=_test_settings(), plan_repository=repo)
    client = TestClient(app)

    plan_id, digest = _run_plan(client)
    approval_req = _load_fixture("official_approval_request.sample.json")

    def _attempt(_: int) -> tuple[int, str | None]:
        resp = client.post(
            f"/api/v1/plans/{plan_id}/approval",
            headers={**OFFICIAL_HEADERS, "If-Match": digest},
            json=approval_req,
        )
        code = None if resp.status_code == 200 else resp.json()["error"]["code"]
        return resp.status_code, code

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(_attempt, range(6)))

    statuses = [status for status, _ in results]
    assert statuses.count(200) == 1
    assert statuses.count(409) == 5
    for status_code, err_code in results:
        if status_code == 409:
            assert err_code == "PLAN_ALREADY_FINALIZED"


def test_approve_derives_name_from_authenticated_principal_and_guards_finalization(
    client: TestClient,
) -> None:
    plan_id, digest = _run_plan(client)

    # Even if request passes a different official_name, record uses authenticated principal's name
    approval_req = {
        **_load_fixture("official_approval_request.sample.json"),
        "official_name": "Attempted Payload Name",
    }
    approve_resp = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json=approval_req,
    )
    assert approve_resp.status_code == 200
    parsed = OfficialApprovalResponse.model_validate(approve_resp.json())
    jsonschema.validate(
        instance=approve_resp.json(),
        schema=_load_schema("official_approval_response.schema.json"),
    )
    assert parsed.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    assert parsed.approval_record.official_name == "Capt. R. Nair (Auth Principal)"

    second_attempt = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json=approval_req,
    )
    assert second_attempt.status_code == 409
    assert second_attempt.json()["error"]["code"] == "PLAN_ALREADY_FINALIZED"

    plan_id_2, digest_2 = _run_plan(client)
    reject_req = {
        **_load_fixture("official_approval_request.sample.json"),
        "decision": "REJECT",
        "rationale": "Hold publication pending verification of shelter generator fuel levels.",
    }
    reject_resp = client.post(
        f"/api/v1/plans/{plan_id_2}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest_2},
        json=reject_req,
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["lifecycle_status"] == "REJECTED_BY_OFFICIAL"


def test_approval_validation_and_prohibited_override_params(
    client: TestClient,
) -> None:
    plan_id, digest = _run_plan(client)
    approval_req = _load_fixture("official_approval_request.sample.json")

    bad_ack = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json={**approval_req, "acknowledges_simulation_prototype": False},
    )
    assert bad_ack.status_code == 422
    assert bad_ack.json()["error"]["code"] == "VALIDATION_ERROR"

    override_attempt = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        params={"skip_safety": "true"},
        json=approval_req,
    )
    assert override_attempt.status_code == 422
    assert override_attempt.json()["error"]["code"] == "PROHIBITED_OVERRIDE_FLAG"


def test_port_injection_delegates_execution_and_reports_chief_mode() -> None:
    blocked_fixture = EvacuationPlanResponse.model_validate(
        _load_fixture("safety_blocked_plan_response.sample.json")
    )
    catalog_fixture = ScenarioCatalogResponse.model_validate(
        _load_fixture("scenario_catalog_response.sample.json")
    )

    class _StubPort:
        def __init__(self) -> None:
            self.run_called = False
            self.approval_called = False

        def list_scenarios(
            self, provider_type: ProviderType | None = None
        ) -> ScenarioCatalogResponse:
            return catalog_fixture

        def run_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
            self.run_called = True
            return blocked_fixture

        def get_plan(self, plan_id: str) -> EvacuationPlanResponse:
            if plan_id != blocked_fixture.plan_id:
                raise KeyError(plan_id)
            return blocked_fixture

        def get_safety_report(self, plan_id: str) -> SafetyVerificationReport:
            return blocked_fixture.safety_verification

        def submit_official_approval(
            self, plan_id: str, approval: OfficialApprovalRequest
        ) -> OfficialApprovalResponse:
            self.approval_called = True
            raise AssertionError("Should never reach delegate approval for blocked plan")

    stub = _StubPort()
    client = TestClient(create_app(settings=_test_settings(), orchestration_port=stub))
    run_req = _load_fixture("scenario_run_request.sample.json")
    run_resp = client.post("/api/v1/scenarios/run", json=run_req)
    assert run_resp.status_code == 200
    assert run_resp.headers["X-TTS-Execution-Mode"] == "chief_orchestrated"
    assert stub.run_called is True

    digest = run_resp.headers["X-Plan-Digest"]
    approval_req = _load_fixture("official_approval_request.sample.json")
    approve_resp = client.post(
        f"/api/v1/plans/{blocked_fixture.plan_id}/approval",
        headers={**OFFICIAL_HEADERS, "If-Match": digest},
        json=approval_req,
    )
    assert approve_resp.status_code == 409
    assert approve_resp.json()["error"]["code"] == "SAFETY_GATE_BLOCKED"
    assert stub.approval_called is False
