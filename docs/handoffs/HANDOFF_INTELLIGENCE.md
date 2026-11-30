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
