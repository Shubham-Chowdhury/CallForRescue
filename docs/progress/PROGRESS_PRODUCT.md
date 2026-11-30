# PROGRESS — Product Track (`dev/product`)

**Track Owner**: Product Developer (Developer C; see `.github/CODEOWNERS`)  
**Assigned Branch**: `dev/product`  
**Authorized Directories**:
- `backend/app/main.py`
- `backend/app/core/**`
- `backend/app/api/**`
- `backend/app/services/**`
- `backend/tests/api/**`
- `frontend/**`
- `docs/design/**`
- `docs/progress/PROGRESS_PRODUCT.md`
- `docs/handoffs/HANDOFF_PRODUCT.md`
- `docs/ai_logs/AI_LOG_PRODUCT.md`

---

## Current Status Summary

- **Phase 00**: Merged into `origin/main` (`d0ca795`).
- **Phase 01 (`PRD-101`, `PRD-102`, `PRD-103`)**: Complete and verified.
- **Prompt 04 & Prompt 05 Integration Readiness (Tasks 1, 3, 4, 5, 6)**:
  - **Task 1 (Sync & Contract Inspection)**: Fetched `origin/dev/intelligence` (`97545fc`, `ADR-007`), `origin/dev/engines` (`46ff8ea`), and `origin/integrate/phase-a4` (`e8a1dd6`). Audited `integrate/phase-a4:backend/app/{core/middleware.py,api/routes.py,api/auth.py}` and `test_phase_a4_integrated.py`.
  - **Task 3 (API Contract Alignment)**: Updated `httpApiClient.ts` & `SimulationDisclaimerBanner.tsx` to read `X-TTS-Execution-Id ?? X-Execution-Id`, support `chief_deterministic_fallback`, `chief_llm:<model>`, `chief_orchestrated`, and `fixture_backed`, and clear stale plan metadata on fresh `runScenario`/`getPlan` calls.
  - **Task 4 (SSE Hardening & Lifecycle)**: Updated `sseClient.ts` (`validateChiefExecutionEvent`, `ChiefEventStreamProcessor`, `ChiefSseSubscriber`) to accept `MessageEvent.lastEventId` when JSON `sequence` is absent, reconnect with `?after_sequence=<seq>`, close cleanly on `execution.completed`/`execution.failed`, and distinguish `LIVE_STREAM` vs `REPLAY_OF_COMPLETED_EXECUTION`. Fixed `App.tsx` SSE `useEffect` to depend on `activeExecutionId` + `activePlanIdRef` instead of the `activePlan` object and deduplicate events by `event_id`; updated `ChiefConsole.tsx` replay badge & `#seq` rendering.
  - **Task 5 (Scenario-Consistent Geographic Topology)**: Created `frontend/src/fixtures/scenarioTopologies.ts` grounded in exact node coordinates from `origin/dev/engines:data/{historical/coastal-cyclone-hist-01,scenarios/flash-flood-sim-02}.json` while explicitly marking unmapped intermediate junctions (`NODE-JCT-1`, `NODE-JCT-CENTRAL`) as schematic/unmapped without inventing coordinates. Updated `OperationalMap.tsx` to render zones, human shelters, exact-geometry roads, blocked segments, primary/alternative routes, and hazard impact rings for matched integrated scenarios while preserving zero synthetic contamination for unmapped plans.
  - **Task 6 (Household Split-Zone Safety & Audio)**: Updated `evaluateHouseholdGuidanceEligibility` (`indexedDbStore.ts`) and `HouseholdPortal.tsx` so multi-shelter split zones (`zoneShelters.length > 1`) compute `splitShelterRoutes` per shelter, set `individualAssignmentRequired: true` and `assignedRoute: null`, withhold individual guidance where no verified route exists, and never present a single route for all residents. Added `<audio controls>` playback support when an approved version-bound artifact provides `audio_url`.
- **Remaining Blockers**:
  - **Task 2 (`ADR-008` / `frontend/package.json`)**: `maplibre-gl`, `@playwright/test`, and `jsdom` still await Project-Lead / cross-track approval (`HO-PRD-002`) before editing protected `frontend/package.json`, `frontend/package-lock.json`, and `docs/DECISION_LOG.md`.
  - **Integrate Branch Headers (`HO-PRD-007`)**: `origin/integrate/phase-a4:backend/app/core/middleware.py` CORS `expose_headers` omits `X-TTS-Execution-Id`, `X-World-State-Version`, and `X-Plan-Expires-At`, and `routes.py` does not yet emit `X-World-State-Version` / `X-Plan-Expires-At` (or `X-TTS-Execution-Id` on `GET /plans/{plan_id}`).
  - **Live Runtime Integration (`PRD-201` / `PRD-401`)**: Merging `integrate/phase-a4` (after `ADR-007`) into `main` + installing `sqlalchemy` / `google-genai` in the test runtime, plus `HO-PRD-002` for MapLibre GL JS & Playwright E2E screenshots.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `PRD-101` | Implement FastAPI core, health, and scenario catalog routes | `DONE` | 2026-11-30 | Committed `b448aa2` |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval endpoints | `DONE` | 2026-11-30 | Hardened in `5cd66f9` & `d390e17` (`26/26` pytest) |
| `PRD-103` | Build Frontend shell, simulation banner, and fixture-backed launcher | `DONE` | 2026-11-30 | Committed `5e4aa4d` |
| `PRD-201` | Wire FastAPI service to live `CHIEFCoordinator` + `SafetyVerifier` | `BLOCKED` | — | Frontend SSE/headers ready; awaits `dev/engines` + `dev/intelligence` merge to `main` (`HO-PRD-006`) |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, routes, shelters, map, `calculation_ref`) | `IN_REVIEW` | 2026-11-30 | Zero fixture contamination in live mode; MapLibre GL JS awaits `HO-PRD-002` |
| `PRD-302` | Build Frontend Division Inspector, Safety Gate & Official Approval UI | `IN_REVIEW` | 2026-11-30 | Aligned with Developer A `ExecutionEvent` SSE & server headers |
| `PRD-401` | Full-stack integration & UI safety-block regression tests | `BLOCKED` | — | Awaits `PRD-201` merge + `HO-PRD-002` (`@playwright/test`) |

---

## Session Updates

### 2026-11-30 — Prompt 05 Integrated Verification & Contract Alignment (Developer C)
- Inspected `origin/integrate/phase-a4` (`e8a1dd6`) and `origin/dev/engines` (`46ff8ea`), aligning execution IDs (`X-TTS-Execution-Id`), execution modes (`chief_deterministic_fallback`, `chief_llm:*`), SSE replay (`Last-Event-ID` / `after_sequence`), scenario-consistent topologies (`coastal-cyclone-hist-01`, `flash-flood-sim-02`), and split-zone household per-shelter routing.
- Verified locally: `validate_foundation.py`, `26/26` backend pytest, `ruff check`, `tsc --noEmit`, `eslint`, `22/22` Vitest tests, and `vite build` (`dist/assets/index-Brkqmun4.js`).
- Requested `HO-PRD-007` for missing CORS `expose_headers` / response headers on `integrate/phase-a4` and `HO-PRD-002` Project-Lead authorization before editing protected `frontend/package.json` / `docs/DECISION_LOG.md` for `ADR-008`.

### 2026-11-30 — Prompt 04 Integrated Release Hardening (Developer C)
- Synchronized with `origin/dev/intelligence` (`97545fc`, `ADR-007`) and `origin/dev/engines` (`5814b1b`).
- Fixed all Step 3 Household eligibility defects, Step 4 communication artifact gating, Step 6 `ExecutionEvent` SSE alignment + lifecycle wiring, and Step 8 elimination of `SYNTHETIC_DISTRICT_MAP_FIXTURE` contamination in integrated mode.
