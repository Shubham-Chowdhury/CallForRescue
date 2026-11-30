"""Contract and API tests for PRD-101 (FastAPI core, error envelopes, health, catalog)."""

from __future__ import annotations

import json
from pathlib import Path
from uuid import UUID

import jsonschema
import pytest
from app.core import AppSettings
from app.main import create_app
from fastapi.testclient import TestClient
from pydantic import ValidationError
from tts_contracts import (
    CONTRACT_VERSION,
    ErrorResponse,
    HealthResponse,
    ScenarioCatalogResponse,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_DIR = REPO_ROOT / "contracts" / "json_schema"


def _load_schema(name: str) -> dict:
    return json.loads((SCHEMA_DIR / name).read_text(encoding="utf-8"))


@pytest.fixture()
def client() -> TestClient:
    app = create_app()
    return TestClient(app)


def test_health_endpoint_matches_contract_and_headers(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.headers["X-TTS-Contract-Version"] == CONTRACT_VERSION
    assert response.headers["X-TTS-Simulation-Mode"] == "true"
    UUID(response.headers["X-Request-Id"])

    payload = response.json()
    parsed = HealthResponse.model_validate(payload)
    jsonschema.validate(instance=payload, schema=_load_schema("health_response.schema.json"))
    assert parsed.status == "ok"
    assert parsed.prototype_mode is True


def test_request_id_header_echoed_when_valid(client: TestClient) -> None:
    custom_id = "req-trace-12345"
    response = client.get("/api/v1/health", headers={"X-Request-Id": custom_id})
    assert response.status_code == 200
    assert response.headers["X-Request-Id"] == custom_id


def test_scenarios_catalog_endpoint_and_filters(client: TestClient) -> None:
    response = client.get("/api/v1/scenarios")
    assert response.status_code == 200
    assert response.headers["X-TTS-Contract-Version"] == CONTRACT_VERSION
    assert response.headers["X-TTS-Simulation-Mode"] == "true"

    payload = response.json()
    catalog = ScenarioCatalogResponse.model_validate(payload)
    jsonschema.validate(
        instance=payload, schema=_load_schema("scenario_catalog_response.schema.json")
    )
    assert catalog.total == len(catalog.scenarios) == 2

    hist_resp = client.get("/api/v1/scenarios", params={"provider_type": "historical_replay"})
    assert hist_resp.status_code == 200
    hist_catalog = ScenarioCatalogResponse.model_validate(hist_resp.json())
    assert hist_catalog.total == 1
    assert hist_catalog.scenarios[0].provider_type.value == "historical_replay"

    ext_resp = client.get("/api/v1/scenarios", params={"provider_type": "external_adapter"})
    assert ext_resp.status_code == 200
    ext_catalog = ScenarioCatalogResponse.model_validate(ext_resp.json())
    assert ext_catalog.total == 0
    assert ext_catalog.scenarios == []


def test_invalid_provider_type_returns_canonical_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/scenarios", params={"provider_type": "live_unverified"})
    assert response.status_code == 422
    payload = response.json()
    err = ErrorResponse.model_validate(payload)
    jsonschema.validate(instance=payload, schema=_load_schema("error_response.schema.json"))
    assert err.error.code == "VALIDATION_ERROR"


@pytest.mark.parametrize("param", ["force", "skip_safety", "bypass_safety", "auto_publish"])
def test_prohibited_override_query_params_are_rejected(
    client: TestClient, param: str
) -> None:
    response = client.get("/api/v1/scenarios", params={param: "true"})
    assert response.status_code == 422
    payload = response.json()
    err = ErrorResponse.model_validate(payload)
    jsonschema.validate(instance=payload, schema=_load_schema("error_response.schema.json"))
    assert err.error.code == "PROHIBITED_OVERRIDE_FLAG"


def test_unknown_route_returns_error_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")
    assert response.status_code == 404
    payload = response.json()
    err = ErrorResponse.model_validate(payload)
    jsonschema.validate(instance=payload, schema=_load_schema("error_response.schema.json"))
    assert err.error.code == "NOT_FOUND"


def test_settings_cors_parsing_and_publish_guard() -> None:
    cfg = AppSettings(cors_origins="http://localhost:5173, http://127.0.0.1:4173")
    assert cfg.cors_origins == ["http://localhost:5173", "http://127.0.0.1:4173"]

    with pytest.raises(ValidationError):
        AppSettings(allow_live_forecast_publish=True)
