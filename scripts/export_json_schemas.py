"""Export canonical Draft 2020-12 JSON Schemas from tts_contracts Pydantic models."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS_PY = ROOT / "contracts" / "python"
JSON_SCHEMA_DIR = ROOT / "contracts" / "json_schema"

if str(CONTRACTS_PY) not in sys.path:
    sys.path.insert(0, str(CONTRACTS_PY))

from tts_contracts import (
    ErrorResponse,
    EvacuationPlanResponse,
    HealthResponse,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
    ZoneTimeToSafetyResult,
)

SCHEMA_TARGETS = {
    "health_response.schema.json": HealthResponse,
    "scenario_catalog_response.schema.json": ScenarioCatalogResponse,
    "scenario_run_request.schema.json": ScenarioRunRequest,
    "evacuation_plan_response.schema.json": EvacuationPlanResponse,
    "safety_verification_report.schema.json": SafetyVerificationReport,
    "official_approval_request.schema.json": OfficialApprovalRequest,
    "official_approval_response.schema.json": OfficialApprovalResponse,
    "engine_tts_result.schema.json": ZoneTimeToSafetyResult,
    "error_response.schema.json": ErrorResponse,
}


def build_schema_payload(model_cls: type) -> dict:
    """Return deterministic JSON Schema payload for a Pydantic contract model."""
    schema = model_cls.model_json_schema()
    schema.setdefault("$schema", "https://json-schema.org/draft/2020-12/schema")
    return schema


def main() -> int:
    JSON_SCHEMA_DIR.mkdir(parents=True, exist_ok=True)
    for filename, model_cls in SCHEMA_TARGETS.items():
        target = JSON_SCHEMA_DIR / filename
        payload = build_schema_payload(model_cls)
        rendered = json.dumps(payload, indent=2, sort_keys=True) + "\n"
        target.write_text(rendered, encoding="utf-8")
        print(f"Exported {target.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
