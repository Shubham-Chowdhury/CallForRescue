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
- **Phase 01 (`PRD-101`)**: Completed FastAPI application factory (`backend/app/main.py`), `AppSettings` (`pydantic-settings`), canonical `ErrorResponse` exception handlers, contract/correlation middleware headers, `FixtureCatalogRepository`, and `GET /api/v1/health` + `GET /api/v1/scenarios` routes.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `PRD-101` | Implement FastAPI core, health, and scenario catalog routes | `DONE` | 2026-11-30 | 15/15 `pytest backend/tests`, `ruff check`, and `validate_foundation.py` passed |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval endpoints | `TODO` | — | Next backend unit: enforce `409 Conflict` on blocked plans & port injection |
| `PRD-103` | Build Frontend shell, simulation banner, and fixture-backed launcher | `TODO` | — | Unblocked; prototype disclaimer must be persistent |
| `PRD-201` | Wire FastAPI service to live `CHIEFCoordinator` + `SafetyVerifier` | `TODO` | — | Depends on `INT-202` |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, routes, shelters, `calculation_ref`) | `TODO` | — | Phase 03 |
| `PRD-302` | Build Frontend Division Inspector, Safety Gate & Official Approval UI | `TODO` | — | Phase 03 |
| `PRD-401` | Full-stack integration & UI safety-block regression tests | `TODO` | — | Phase 04 |

---

## Session Updates

### 2026-11-30 — Phase 01: PRD-101 FastAPI Core, Health & Catalog Routes (Developer C)
- Implemented `AppSettings` (`pydantic-settings` with `TTS_` prefix and prototype publish guard), `TTSApplicationError` hierarchy + `ErrorResponse` handlers, and contract header middleware (`X-TTS-Contract-Version`, `X-TTS-Simulation-Mode`, `X-Request-Id`) in `backend/app/core/`.
- Implemented `FixtureCatalogRepository` (`backend/app/services/fixture_catalog.py`) and `GET /api/v1/health`, `GET /api/v1/scenarios` (`backend/app/api/routes.py`) with `prohibited_override_params` guard.
- Added contract and JSON Schema validation tests in `backend/tests/api/test_health_and_catalog.py`.
- Next recommended task: **`PRD-102`** (`ScenarioOrchestrationService` & official approval endpoints) and **`PRD-103`** (Frontend shell & launcher).

### 2026-11-30 — Phase 00 Initialization (Architect)
- Established FastAPI skeleton (`backend/app/main.py`), `ScenarioOrchestrationPort`, and typed frontend scaffold (`frontend/src/`).
