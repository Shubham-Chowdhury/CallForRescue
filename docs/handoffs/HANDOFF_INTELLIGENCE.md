# HANDOFF REQUESTS — Intelligence Track (`dev/intelligence` / `integrate/phase-a4`)

> **How to use**: Log any request where **Intelligence** needs a change or deliverable from **Engines**, **Product**, or **Shared Contracts**, or inspect incoming requests targeted to Intelligence. Never modify another track's files directly.

---

## Outgoing Handoffs & Integration Guide

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-INT-001` | Engines (`dev/engines`) | `EngineAdapter` (`5814b1b`) integrated into `CHIEFCoordinator` on `integrate/phase-a4` with 2-pass `ENG-03` timing verification (`shelter_allocations`). | `backend/app/engine_adapters/port.py` | `P1-High` | `INTEGRATED_ON_BRANCH` |
| `HO-INT-002` | Engines (`dev/engines`) | Provide deterministic livestock routing, shelter, and fodder/resource tool hooks when ready for `Livestock Agent` (`AGT-06`, `DIV-03`). | `backend/app/engine_adapters/port.py` | `P2-Normal` | `OPEN` |
| `HO-INT-003` | Product (`dev/product`) | Live integrated backend (`create_integrated_app`) ready with `CHIEFCoordinator`, `EngineAdapter`, `SqlAlchemyPlanRepository`, `TokenAuthenticator`, and SSE `/api/v1/executions/{execution_id}/events`. | `docs/API_CONTRACTS.md`, `backend/app/main.py` | `P1-High` | `READY_FOR_INTEGRATION` |

---

## Developer C Integration Guide (`HO-INT-003`)

### 1. Backend Startup Command
```powershell
# From repo root with .venv active (install editable packages first):
uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

### 2. Required Environment Variables (`backend/.env`)
```env
TTS_PROTOTYPE_MODE=true
TTS_ALLOW_LIVE_FORECAST_PUBLISH=false
TTS_SQLITE_DB_PATH=backend/data/tts_runtime.db
TTS_OFFICIAL_TOKENS_JSON={"dev-ic-token":{"official_id":"OFF-IC-104","official_name":"Capt. R. Nair","official_role":"Incident Commander","can_approve":true}}
# Optional live Gemini orchestration (falls back cleanly to chief_deterministic_fallback if unset):
# GEMINI_API_KEY=
```

### 3. Working HTTP & SSE Endpoints (`/api/v1`)
- `GET /api/v1/health` — Returns `HealthResponse` + `X-TTS-Execution-Mode` (`chief_deterministic_fallback`, `chief_llm:...`, or `fixture_backed`).
- `GET /api/v1/scenarios` — Lists synthetic benchmark scenarios (`is_simulated: true`, `data_provenance: "simulated"`).
- `POST /api/v1/scenarios/run` — Executes `CHIEFCoordinator` + `EngineAdapter` + `SafetyVerifier`, persists plan & world-state version, and emits `X-TTS-Execution-Id` and `X-Plan-Digest`.
- `GET /api/v1/plans/{plan_id}` & `GET /api/v1/plans/{plan_id}/safety` — Retrieves persisted plan and standalone `SafetyVerificationReport`.
- `POST /api/v1/plans/{plan_id}/approval` — Requires `Authorization: Bearer <token>` (or `X-Official-Token`), optional `If-Match: <digest>`, and enforces safety gate, expiry (`plan_max_age_minutes`), and atomic transitions.
- `GET /api/v1/executions/{execution_id}` — Execution status (`state`, `execution_mode`, `event_count`).
- `GET /api/v1/executions/{execution_id}/events` — SSE `text/event-stream` with monotonic `id: <seq>` and `Last-Event-ID` / `after_sequence` replay support.

### 4. Known Integration Limitations
- `DIV-03` (`LivestockAndResourcesDivision`) returns an explicit `LIVESTOCK_DATA_UNAVAILABLE` warning until `HO-INT-002` is delivered by Engines.
- `GEMINI_API_KEY` is optional; when unset or unavailable, `CHIEFCoordinator` runs in `chief_deterministic_fallback` mode and exposes this in `X-TTS-Execution-Mode`.

---

## Functional Stabilization Handoffs (A5 / A6 / A2 / A8)

| Handoff ID | Target Track | Summary | Contract / Endpoint | Priority | Status |
|---|---|---|---|---|---|
| `HO-INT-004` | Product (`dev/product`) | New persisted Field Operations & Operational Event Replay APIs ready for UI integration: `POST /api/v1/field-reports` (idempotent via `client_submission_id`), `GET /api/v1/field-reports`, `POST /api/v1/field-reports/{report_id}/verify` (`VERIFIED`/`REJECTED`), `GET /api/v1/events`, `GET /api/v1/events/stream` (SSE with `Last-Event-ID`). | `backend/app/api/routes.py` | `P1-High` | `READY_FOR_INTEGRATION` |
| `HO-INT-005` | Engines (`dev/engines`) & Product | `ZoneTimeToSafetyResult` updated (`transit_minutes`, `time_to_safety_minutes`, `safety_margin_minutes` are now `float \| None`; added `evacuation_feasible: bool` and `preparation_estimate_minutes: float \| None`). Infeasible zones never emit `0.0` transit or positive evacuation margin. | `contracts/python/tts_contracts/engines.py`, `engines/tts_engines/tts_engine.py`, `frontend/src/types/contracts.ts` | `P0-Blocker` | `IMPLEMENTED_ON_RC` |
| `HO-INT-006` | Engines (`dev/engines`) | Scope request (A8): Household-level routing/assistance allocation contracts and deterministic livestock routing/shelter/fodder tool hooks (`DIV-03`, `AGT-06`). Awaiting project-lead scope approval before implementation. | `contracts/python/tts_contracts/`, `backend/app/engine_adapters/port.py` | `P2-Normal` | `PROPOSED_AWAITING_APPROVAL` |

---

## A11 — Complete Backend API Handoffs for Product (`dev/product`)

### 1. CHIEF Execution Reasoning (`GET /api/v1/executions/{execution_id}`)
```json
{
  "execution_id": "exec-831d32ad6720",
  "state": "COMPLETED",
  "execution_mode": "chief_llm:gemini:gemini-3.5-flash-lite",
  "event_count": 10,
  "chief_reasoning": {
    "plan_mode": "llm_bounded_plan",
    "provider_identity": "gemini:gemini-3.5-flash-lite",
    "accepted": true,
    "fallback_reason": null,
    "risk_assessment": "High coastal storm surge risk.",
    "prioritized_divisions": ["DIV-01", "DIV-02", "DIV-04", "DIV-05"],
    "selected_tools": ["engine.hazard.assess", "engine.routing.evaluate", "engine.shelter.allocate", "engine.tts.evaluate"],
    "rationale": "Prioritize hazard, routing, and shelter allocation before safety gate."
  }
}
```

### 2. Structured Infeasibility & Nullable Timing (`POST /api/v1/scenarios/run` -> `zone_tts_results[]`)
```json
{
  "zone_id": "ZONE-COASTAL-01",
  "mobilization_minutes": 25.0,
  "clearance_minutes": 35.0,
  "transit_minutes": null,
  "safety_buffer_minutes": 5.0,
  "time_to_safety_minutes": null,
  "time_to_impact_minutes": 150.0,
  "safety_margin_minutes": null,
  "evacuation_feasible": false,
  "preparation_estimate_minutes": 65.0,
  "evacuation_status": "SHELTER_IN_PLACE_REQUIRED",
  "recommended_route_id": null,
  "calculation_ref": "eng-03-run-..."
}
```

### 3. Field Report Submission & Household Assistance (`POST /api/v1/field-reports`)
- **Request**: `{"client_submission_id":"sub-001","scenario_id":"coastal-cyclone-hist-01","report_type":"ROAD_CLOSURE|ASSISTANCE_REQUEST|SHELTER_CHECKIN","target_id":"SEG-DIRECT-ESCAPE-4","summary":"Bridge flooded","submitted_by":"vol-01"}`
- **Response**: `{"report":{"report_id":"RPT-...","verification_status":"PENDING_VERIFICATION",...},"created":true,"is_simulated":true}`
- **Official Verification (`POST /api/v1/field-reports/{report_id}/verify`, `Authorization: Bearer <token>`)**: `{"decision":"VERIFIED|REJECTED","notes":"..."}` → `409 Conflict` if already finalized; verified `ROAD_CLOSURE` advances `world_state_version`.

### 4. Operational Events & Replay (`GET /api/v1/events`, `GET /api/v1/events/stream`)
- **JSON (`GET /api/v1/events?scenario_id=...&after_seq=0`)**: `{"events":[{"seq":1,"event_id":"EVT-...","event_type":"chief.plan_proposed|scenario.executed|safety.verdict|plan.approved|plan.invalidated|world_state.advanced|field_report.*","stream_mode":"persisted_replay","payload":{...}}],"stream_mode":"persisted_replay"}`
- **SSE (`GET /api/v1/events/stream`)**: Emits `id: <seq>`, `event: <event_type>`, `data: <json>`, `X-TTS-Stream-Kind: persisted_replay`; `ASSISTANCE_REQUEST` PII is redacted (`actor_id: "redacted-household"`, `redacted: true`).

### 5. World-State Invalidation & Multilingual Briefing
- **World-State Advance**: `POST /api/v1/scenarios/{scenario_id}/world-state` (`Authorization: Bearer <token>`, `{"newly_blocked_segments":["SEG-DIRECT-ESCAPE-4"]}`) → invalidates prior approved plans (`invalidated_at` set, `ApprovalAuditRecord` preserved).
- **Briefing (`GET /api/v1/plans/{plan_id}/briefing`)**: Returns `approved_for_publication: false` and `[DRAFT - UNAPPROVED]` if expired, invalidated, or world-state stale.
