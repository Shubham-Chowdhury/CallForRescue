"""Phase 00 foundation validator: structure, docs, schema sync, fixtures, and safety checks."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS_PY = ROOT / "contracts" / "python"
JSON_SCHEMA_DIR = ROOT / "contracts" / "json_schema"
FIXTURES_DIR = ROOT / "fixtures" / "api"

if str(CONTRACTS_PY) not in sys.path:
    sys.path.insert(0, str(CONTRACTS_PY))
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from export_json_schemas import SCHEMA_TARGETS, build_schema_payload
from tts_contracts import (
    ErrorResponse,
    EvacuationPlanResponse,
    HealthResponse,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    PlanLifecycleStatus,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)

REQUIRED_FILES = [
    "AGENTS.md",
    "README.md",
    ".gitignore",
    ".env.example",
    ".github/CODEOWNERS",
    ".github/pull_request_template.md",
    ".github/workflows/ci.yml",
    "docs/MASTER_PLAN.md",
    "docs/ARCHITECTURE.md",
    "docs/PRD.md",
    "docs/ROADMAP.md",
    "docs/TASK_REGISTRY.md",
    "docs/API_CONTRACTS.md",
    "docs/DATA_CONTRACTS.md",
    "docs/SAFETY_POLICY.md",
    "docs/DECISION_LOG.md",
    "docs/INTEGRATION_STATUS.md",
    "docs/progress/PROGRESS_INTELLIGENCE.md",
    "docs/progress/PROGRESS_ENGINES.md",
    "docs/progress/PROGRESS_PRODUCT.md",
    "docs/handoffs/HANDOFF_INTELLIGENCE.md",
    "docs/handoffs/HANDOFF_ENGINES.md",
    "docs/handoffs/HANDOFF_PRODUCT.md",
    "docs/ai_logs/AI_LOG_INTELLIGENCE.md",
    "docs/ai_logs/AI_LOG_ENGINES.md",
    "docs/ai_logs/AI_LOG_PRODUCT.md",
    "contracts/python/pyproject.toml",
    "engines/pyproject.toml",
    "backend/pyproject.toml",
    "frontend/package.json",
    "frontend/tsconfig.json",
    "frontend/src/types/contracts.ts",
    "frontend/src/services/apiClient.ts",
]

FIXTURE_MODEL_MAP = {
    "health_response.sample.json": (HealthResponse, "health_response.schema.json"),
    "scenario_catalog_response.sample.json": (
        ScenarioCatalogResponse,
        "scenario_catalog_response.schema.json",
    ),
    "scenario_run_request.sample.json": (
        ScenarioRunRequest,
        "scenario_run_request.schema.json",
    ),
    "evacuation_plan_response.sample.json": (
        EvacuationPlanResponse,
        "evacuation_plan_response.schema.json",
    ),
    "safety_blocked_plan_response.sample.json": (
        EvacuationPlanResponse,
        "evacuation_plan_response.schema.json",
    ),
    "official_approval_request.sample.json": (
        OfficialApprovalRequest,
        "official_approval_request.schema.json",
    ),
    "official_approval_response.sample.json": (
        OfficialApprovalResponse,
        "official_approval_response.schema.json",
    ),
    "error_response.sample.json": (ErrorResponse, "error_response.schema.json"),
}


def validate_required_files() -> list[str]:
    errors: list[str] = []
    for rel_path in REQUIRED_FILES:
        if not (ROOT / rel_path).is_file():
            errors.append(f"Missing required foundation file: {rel_path}")
    return errors


def validate_schema_sync() -> list[str]:
    errors: list[str] = []
    for filename, model_cls in SCHEMA_TARGETS.items():
        schema_path = JSON_SCHEMA_DIR / filename
        if not schema_path.is_file():
            errors.append(f"Missing exported JSON schema: {schema_path.relative_to(ROOT)}")
            continue
        expected = json.dumps(build_schema_payload(model_cls), indent=2, sort_keys=True) + "\n"
        actual = schema_path.read_text(encoding="utf-8")
        if actual != expected:
            errors.append(
                f"JSON schema drift detected in {schema_path.relative_to(ROOT)}. "
                "Run `python scripts/export_json_schemas.py`."
            )
    return errors


def validate_fixtures() -> list[str]:
    errors: list[str] = []
    try:
        import jsonschema
    except ImportError:
        jsonschema = None

    for fixture_name, (model_cls, schema_name) in FIXTURE_MODEL_MAP.items():
        fixture_path = FIXTURES_DIR / fixture_name
        if not fixture_path.is_file():
            errors.append(f"Missing API fixture: {fixture_path.relative_to(ROOT)}")
            continue

        raw = json.loads(fixture_path.read_text(encoding="utf-8"))
        instance = model_cls.model_validate(raw)

        if jsonschema is not None:
            schema_obj = json.loads((JSON_SCHEMA_DIR / schema_name).read_text(encoding="utf-8"))
            jsonschema.validate(instance=raw, schema=schema_obj)

        if isinstance(instance, EvacuationPlanResponse):
            receipt_ids = {r.engine_run_id for r in instance.engine_receipts}
            for item in (
                *instance.hazard_impacts,
                *instance.route_assessments,
                *instance.zone_tts_results,
                *instance.shelter_allocations,
            ):
                if item.calculation_ref not in receipt_ids:
                    errors.append(
                        f"{fixture_name}: dangling calculation_ref '{item.calculation_ref}'"
                    )
            if not instance.is_simulated:
                errors.append(f"{fixture_name}: prototype fixtures must set is_simulated=true")
            if (
                fixture_name == "safety_blocked_plan_response.sample.json"
                and (
                    instance.lifecycle_status != PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
                    or instance.safety_verification.passed
                )
            ):
                errors.append(
                    f"{fixture_name}: blocked fixture must have SAFETY_CHECK_BLOCKED and passed=false"
                )
            if (
                fixture_name == "evacuation_plan_response.sample.json"
                and (
                    instance.lifecycle_status != PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL
                    or not instance.safety_verification.passed
                )
            ):
                errors.append(
                    f"{fixture_name}: verified fixture must be PENDING_OFFICIAL_APPROVAL with passed=true"
                )
    return errors


def main() -> int:
    all_errors = [
        *validate_required_files(),
        *validate_schema_sync(),
        *validate_fixtures(),
    ]
    if all_errors:
        print("Foundation validation FAILED:", file=sys.stderr)
        for err in all_errors:
            print(f" - {err}", file=sys.stderr)
        return 1

    print(
        f"Foundation validation PASSED: "
        f"{len(REQUIRED_FILES)} files, {len(SCHEMA_TARGETS)} JSON schemas, "
        f"{len(FIXTURE_MODEL_MAP)} API fixtures verified."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
