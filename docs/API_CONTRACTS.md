# API CONTRACTS — Time-to-Safety V3.0

**Base Path**: `/api/v1`  
**Contract Format**: JSON (`application/json`), UTF-8, ISO-8601 UTC timestamps  
**Canonical Schema Source**: `contracts/python/tts_contracts/api.py` & `contracts/json_schema/*.schema.json`  
**Sample Fixtures**: `fixtures/api/*.sample.json`  
**Status**: Frozen Baseline (Phase 00)

---

## 1. Global API Guarantees & Headers

1. **Simulation & Provenance Envelope**: Every scenario and plan response includes top-level `is_simulated`, `data_provenance`, and `simulation_notice`.
2. **Response Headers**:
   - `X-TTS-Contract-Version`: `"3.0.0"`
   - `X-TTS-Simulation-Mode`: `"true"` (whenever `is_simulated == true`)
   - `X-Request-Id`: UUID v4 correlation identifier
3. **Prohibited Override Flags**: Endpoints MUST NOT accept any flag or parameter to skip deterministic engine execution or bypass `AGT-07` (`safety_verifier`).
4. **Error Envelope**: All `4xx` and `5xx` errors return `ErrorResponse` (`contracts/json_schema/error_response.schema.json`).

---

## 2. Endpoint Specifications

### 2.1 `GET /api/v1/health`
- **Purpose**: Service readiness, contract version, and prototype mode declaration.
- **Response (`200 OK`)**: `HealthResponse`
  - Fields: `status` (`"ok"` | `"degraded"`), `service`, `version`, `contract_version`, `prototype_mode` (`true`), `simulation_notice`, `timestamp`.
- **Fixture**: `fixtures/api/health_response.sample.json`

### 2.2 `GET /api/v1/scenarios`
- **Purpose**: Lists registered historical replay and synthetic scenarios available from `PredictionProvider` instances.
- **Query Parameters**:
  - `provider_type` (optional): `historical_replay` | `synthetic_simulation` | `external_adapter`
- **Response (`200 OK`)**: `ScenarioCatalogResponse`
  - Fields: `scenarios` (`list[ScenarioMetadata]`), `total`, `simulation_notice`.

### 2.3 `POST /api/v1/scenarios/run`
- **Purpose**: Triggers hierarchical **CHIEF** analysis, deterministic engine execution (`ENG-01`..`ENG-04`), and **Independent Safety Verification** (`AGT-07`).
- **Request Body**: `ScenarioRunRequest` (`contracts/json_schema/scenario_run_request.schema.json`)
  - `scenario_id` (`str`)
  - `provider_type` (`ProviderType`)
  - `requested_by` (`str`)
  - `severity_multiplier` (`float`, `0.5 <= x <= 2.5`, default `1.0`)
  - `blocked_road_segment_ids` (`list[str]`, optional override for sensitivity drills)
  - `safety_buffer_minutes` (`float`, `0.0 <= x <= 60.0`, default `10.0`)
- **Responses**:
  - `200 OK` (or `201 Created`): `EvacuationPlanResponse` (`contracts/json_schema/evacuation_plan_response.schema.json`)
    - Notice: Even when `AGT-07` blocks a plan, the API returns the complete `EvacuationPlanResponse` with `lifecycle_status = "SAFETY_CHECK_BLOCKED"` and `safety_verification.passed = false` so operators can inspect exact violations without enabling publication.
  - `404 Not Found`: `ErrorResponse` (`SCENARIO_NOT_FOUND`)
  - `422 Unprocessable Entity`: `ErrorResponse` (`VALIDATION_ERROR`)
- **Fixtures**:
  - `fixtures/api/scenario_run_request.sample.json`
  - `fixtures/api/evacuation_plan_response.sample.json`
  - `fixtures/api/safety_blocked_plan_response.sample.json`

### 2.4 `GET /api/v1/plans/{plan_id}`
- **Purpose**: Retrieves a persisted or cached evacuation plan, including current lifecycle status and official approval record if present.
- **Response (`200 OK`)**: `EvacuationPlanResponse`
- **Response (`404 Not Found`)**: `ErrorResponse` (`PLAN_NOT_FOUND`)

### 2.5 `GET /api/v1/plans/{plan_id}/safety`
- **Purpose**: Retrieves the standalone `SafetyVerificationReport` produced by `AGT-07` (`safety_verifier`).
- **Response (`200 OK`)**: `SafetyVerificationReport` (`contracts/json_schema/safety_verification_report.schema.json`)
- **Response (`404 Not Found`)**: `ErrorResponse` (`PLAN_NOT_FOUND`)

### 2.6 `POST /api/v1/plans/{plan_id}/approval`
- **Purpose**: Records mandatory authorized human official decision (`APPROVE` or `REJECT`).
- **Preconditions**:
  - Plan MUST be in `PENDING_OFFICIAL_APPROVAL`.
  - If plan is in `SAFETY_CHECK_BLOCKED`, endpoint MUST reject with HTTP `409 Conflict` (`SAFETY_GATE_BLOCKED`).
  - If plan is already finalized (`APPROVED_FOR_PUBLICATION` or `REJECTED_BY_OFFICIAL`), endpoint MUST reject with HTTP `409 Conflict` (`PLAN_ALREADY_FINALIZED`).
- **Request Body**: `OfficialApprovalRequest` (`contracts/json_schema/official_approval_request.schema.json`)
  - `official_id`, `official_name`, `official_role`, `decision` (`"APPROVE"` | `"REJECT"`), `rationale` (min 10 chars), `acknowledges_simulation_prototype` (`Literal[true]`).
- **Response (`200 OK`)**: `OfficialApprovalResponse` (`contracts/json_schema/official_approval_response.schema.json`)
- **Fixtures**:
  - `fixtures/api/official_approval_request.sample.json`
  - `fixtures/api/official_approval_response.sample.json`
  - `fixtures/api/error_response.sample.json`

### 2.7 `GET /api/v1/executions/{execution_id}/events` (SSE Stream, ADR-007)
- **Purpose**: Streams live deterministic Coordinator state transitions, division updates, tool invocations, and safety gate verdicts via Server-Sent Events (`text/event-stream`).
- **Event Types**: `execution.started`, `division.completed`, `tool.invoked`, `safety.verified`, `execution.completed`, `execution.failed`.

---

## 3. Contract Change Protocol

1. Any addition, removal, or field type change MUST first be proposed in `docs/DECISION_LOG.md` + `docs/handoffs/`.
2. Update canonical models in `contracts/python/tts_contracts/`, re-run `scripts/export_json_schemas.py`, update `fixtures/api/`, update `frontend/src/types/contracts.ts`, and verify `python scripts/validate_foundation.py` passes before opening a PR.
