"""Contract and state-machine tests for PRD-102 (orchestration and official approval)."""

from __future__ import annotations

import json
from pathlib import Path

import jsonschema
import pytest
from app.main import create_app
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


def _load_schema(name: str) -> dict:
    return json.loads((SCHEMA_DIR / name).read_text(encoding="utf-8"))


def _load_fixture(name: str) -> dict:
    return json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app())


def test_run_scenario_returns_pending_plan_and_persists_it(client: TestClient) -> None:
    run_req = _load_fixture("scenario_run_request.sample.json")
    response = client.post("/api/v1/scenarios/run", json=run_req)
    assert response.status_code == 200
    assert response.headers["X-TTS-Contract-Version"] == CONTRACT_VERSION
    assert response.headers["X-TTS-Simulation-Mode"] == "true"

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
    for path in ("/api/v1/plans/PLAN-MISSING-999", "/api/v1/plans/PLAN-MISSING-999/safety"):
        resp = client.get(path)
        assert resp.status_code == 404
        err = ErrorResponse.model_validate(resp.json())
        assert err.error.code == "PLAN_NOT_FOUND"


def test_safety_blocked_plan_cannot_be_approved_409_conflict(client: TestClient) -> None:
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
    blocked_plan = EvacuationPlanResponse.model_validate(run_resp.json())
    assert blocked_plan.lifecycle_status == PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
    assert blocked_plan.safety_verification.passed is False

    approval_req = _load_fixture("official_approval_request.sample.json")
    approval_resp = client.post(
        f"/api/v1/plans/{blocked_plan.plan_id}/approval", json=approval_req
    )
    assert approval_resp.status_code == 409
    err = ErrorResponse.model_validate(approval_resp.json())
    jsonschema.validate(
        instance=approval_resp.json(),
        schema=_load_schema("error_response.schema.json"),
    )
    assert err.error.code == "SAFETY_GATE_BLOCKED"
    assert "SAFE-04" in err.error.details["failed_rules"]


def test_approve_and_reject_lifecycle_and_finalization_guard(client: TestClient) -> None:
    run_req = _load_fixture("scenario_run_request.sample.json")
    plan_id = client.post("/api/v1/scenarios/run", json=run_req).json()["plan_id"]

    approval_req = _load_fixture("official_approval_request.sample.json")
    approve_resp = client.post(f"/api/v1/plans/{plan_id}/approval", json=approval_req)
    assert approve_resp.status_code == 200
    parsed = OfficialApprovalResponse.model_validate(approve_resp.json())
    jsonschema.validate(
        instance=approve_resp.json(),
        schema=_load_schema("official_approval_response.schema.json"),
    )
    assert parsed.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    assert parsed.approval_record.plan_id == plan_id

    refetched = EvacuationPlanResponse.model_validate(
        client.get(f"/api/v1/plans/{plan_id}").json()
    )
    assert refetched.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    assert refetched.official_approval is not None

    second_attempt = client.post(f"/api/v1/plans/{plan_id}/approval", json=approval_req)
    assert second_attempt.status_code == 409
    err = ErrorResponse.model_validate(second_attempt.json())
    assert err.error.code == "PLAN_ALREADY_FINALIZED"

    # Also test REJECT path on a fresh run
    plan_id_2 = client.post("/api/v1/scenarios/run", json=run_req).json()["plan_id"]
    reject_req = {
        **approval_req,
        "decision": "REJECT",
        "rationale": "Hold publication pending verification of shelter generator fuel levels.",
    }
    reject_resp = client.post(f"/api/v1/plans/{plan_id_2}/approval", json=reject_req)
    assert reject_resp.status_code == 200
    assert reject_resp.json()["lifecycle_status"] == "REJECTED_BY_OFFICIAL"


def test_approval_validation_and_prohibited_override_params(client: TestClient) -> None:
    run_req = _load_fixture("scenario_run_request.sample.json")
    plan_id = client.post("/api/v1/scenarios/run", json=run_req).json()["plan_id"]
    approval_req = _load_fixture("official_approval_request.sample.json")

    bad_ack = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        json={**approval_req, "acknowledges_simulation_prototype": False},
    )
    assert bad_ack.status_code == 422
    assert bad_ack.json()["error"]["code"] == "VALIDATION_ERROR"

    override_attempt = client.post(
        f"/api/v1/plans/{plan_id}/approval",
        params={"skip_safety": "true"},
        json=approval_req,
    )
    assert override_attempt.status_code == 422
    assert override_attempt.json()["error"]["code"] == "PROHIBITED_OVERRIDE_FLAG"


def test_port_injection_delegates_execution_while_enforcing_safety_gate() -> None:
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
    client = TestClient(create_app(orchestration_port=stub))
    run_req = _load_fixture("scenario_run_request.sample.json")
    run_resp = client.post("/api/v1/scenarios/run", json=run_req)
    assert run_resp.status_code == 200
    assert stub.run_called is True

    approval_req = _load_fixture("official_approval_request.sample.json")
    approve_resp = client.post(
        f"/api/v1/plans/{blocked_fixture.plan_id}/approval", json=approval_req
    )
    assert approve_resp.status_code == 409
    assert approve_resp.json()["error"]["code"] == "SAFETY_GATE_BLOCKED"
    assert stub.approval_called is False
