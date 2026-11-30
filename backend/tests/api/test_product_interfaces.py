"""Phase 00 smoke tests for Product API boundaries and health payload."""

from __future__ import annotations

from app.api import API_V1_ENDPOINTS
from app.main import build_phase00_health
from tts_contracts import CONTRACT_VERSION


def test_phase00_health_contract() -> None:
    health = build_phase00_health()
    assert health.status == "ok"
    assert health.contract_version == CONTRACT_VERSION
    assert health.prototype_mode is True


def test_api_endpoint_registry_complete() -> None:
    paths = {path for _, path in API_V1_ENDPOINTS}
    assert "/api/v1/health" in paths
    assert "/api/v1/scenarios" in paths
    assert "/api/v1/scenarios/run" in paths
    assert "/api/v1/plans/{plan_id}/approval" in paths
