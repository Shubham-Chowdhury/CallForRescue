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

- **Phase 00**: Minimal FastAPI shell, `ScenarioOrchestrationPort`, React + TypeScript + Vite shell, typed `apiClient.ts`, and `contracts.ts` initialized on `chore/phase-00-foundation` and merged to `main`.
- **Phase 01 Complete (`PRD-101`, `PRD-102`, `PRD-103`) + Code Review Hardening (Part 1)**:
  - `PRD-101`: FastAPI core (`AppSettings`, `ErrorResponse` handlers, contract middleware headers, `/api/v1/health`, `/api/v1/scenarios`).
  - `PRD-102`: `ScenarioOrchestrationService` with port injection + official approval state machine (`/api/v1/scenarios/run`, `/api/v1/plans/{plan_id}`, `/api/v1/plans/{plan_id}/safety`, `/api/v1/plans/{plan_id}/approval` enforcing `409 Conflict` on blocked/finalized plans).
  - **Code Review Hardening (Part 1)**: Added server-verified official auth & role guard (`backend/app/api/auth.py`), atomic transition locking + `SqlitePlanRepository` (`backend/app/services/plan_repository.py`), plan freshness (`plan_max_age_minutes`) & `If-Match` digest verification (`409 STALE_OR_EXPIRED_PLAN`), `X-TTS-Execution-Mode` (`fixture_backed` vs `chief_orchestrated`) header, and concurrency/security regression tests (`25/25` pytest passing). Logged `HO-PRD-002`, `HO-PRD-003`, `HO-PRD-004`.
  - `PRD-103`: Unified Product UI shell (`AppShell`), Design System (`docs/design/DESIGN_SYSTEM.md`, CSS tokens), persistent `SimulationDisclaimerBanner`, `FetchTimeToSafetyApiClient`, isolated `FixtureMockApiClient`, `ScenarioLauncher`, `PlanPreviewPanel`, and Phase 01 Household & Field Operations previews.
- **Active Next**: Fixture-backed **`PRD-301`** (District Command Centre + Interactive GeoJSON Map), **`PRD-302`** (CHIEF Intelligence Console + Safety Gate + Official Approval UI), Household/Field Operations, and Offline PWA. **`PRD-201`** remains blocked on `INT-202` (`dev/intelligence`) and `ENG-105` (`dev/engines`).

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `PRD-101` | Implement FastAPI core, health, and scenario catalog routes | `DONE` | 2026-11-30 | Committed `b448aa2`; contract & schema tests passing |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval endpoints | `DONE` | 2026-11-30 | Committed `aca518a`; 22/22 `pytest backend/tests` passing |
| `PRD-103` | Build Frontend shell, simulation banner, and fixture-backed launcher | `DONE` | 2026-11-30 | `typecheck`, `lint`, `vitest run` (4 files / 10 tests), and `vite build` passed |
| `PRD-201` | Wire FastAPI service to live `CHIEFCoordinator` + `SafetyVerifier` | `BLOCKED` | — | Waiting on `INT-103`, `INT-201`, `INT-202` (`dev/intelligence`) and `ENG-105` (`dev/engines`) |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, routes, shelters, `calculation_ref`) | `TODO` | — | Depends on `PRD-103` and `PRD-201` (or can prepare fixture-backed views) |
| `PRD-302` | Build Frontend Division Inspector, Safety Gate & Official Approval UI | `TODO` | — | Phase 03 |
| `PRD-401` | Full-stack integration & UI safety-block regression tests | `TODO` | — | Phase 04 |

---

## Session Updates

### 2026-11-30 — Phase 01: PRD-103 Frontend Shell, Design System & Scenario Launcher (Developer C)
- Authored UI/UX Design System specification in `docs/design/DESIGN_SYSTEM.md` and CSS custom properties in `frontend/src/styles/{tokens,global}.css`.
- Implemented `FetchTimeToSafetyApiClient` (`frontend/src/services/httpApiClient.ts`) and isolated `FixtureMockApiClient` (`frontend/src/services/mockApiClient.ts`) both implementing `TimeToSafetyApiClient`.
- Built `SimulationDisclaimerBanner` (persistent `role="alert"`), `LifecycleStatusBadge` / `ZoneStatusBadge` (icon + text, never color alone), `LoadingState` / `EmptyState` / `ErrorState`, `AppShell` (Command Centre + Household Preview + Field Ops Preview + Mock/Live switcher), `ScenarioLauncher`, and `PlanPreviewPanel`.
- Verified `npm run typecheck`, `npm run lint`, `npm test` (4 files, 10 tests passed), and `npm run build` cleanly.

### 2026-11-30 — Phase 01: PRD-102 ScenarioOrchestrationService & Approval Endpoints (Developer C)
- Implemented `ScenarioOrchestrationService` and approval state machine endpoints (`22/22` backend tests passing).

### 2026-11-30 — Phase 01: PRD-101 FastAPI Core, Health & Catalog Routes (Developer C)
- Implemented FastAPI core, `AppSettings`, error handlers, and health/catalog endpoints.

### 2026-11-30 — Phase 00 Initialization (Architect)
- Established FastAPI skeleton (`backend/app/main.py`), `ScenarioOrchestrationPort`, and typed frontend scaffold (`frontend/src/`).
