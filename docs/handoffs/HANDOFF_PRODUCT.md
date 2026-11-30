# HANDOFF REQUESTS — Product Track (`dev/product`)

> **How to use**: Log any request where **Product** needs a change or deliverable from **Intelligence**, **Engines**, or **Shared Contracts**, or inspect incoming requests targeted to Product. Never modify another track's files directly.

---

## Outgoing Requests (Product -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-PRD-001` | Intelligence (`dev/intelligence`) | Deliver Phase 02 `ScenarioOrchestrationPort` implementation (`CHIEFCoordinator` + `SafetyVerifier`) for live `POST /api/v1/scenarios/run` integration (`PRD-201`). Product `ScenarioOrchestrationService` (`PRD-102`) already accepts an injected `delegate: ScenarioOrchestrationPort` and distinguishes live CHIEF runs via `X-TTS-Execution-Mode: chief_orchestrated`. | `backend/app/services/orchestration_port.py` | `P1-High` | `OPEN` |
| `HO-PRD-002` | Shared Contracts / Architect | Request cross-track approval to add `maplibre-gl`, `jsdom`, `@playwright/test`, and `vite-plugin-pwa` to `frontend/package.json` for MapLibre GL rendering (`PRD-301`), DOM interaction tests, and automated browser/PWA E2E verification (`PRD-401`). | `frontend/package.json` (`docs/DECISION_LOG.md`) | `P1-High` | `OPEN` |
| `HO-PRD-003` | Shared Contracts & Intelligence (`dev/intelligence`) | Add explicit `world_state_version` (`str`) and `expires_at` (`datetime`) fields to `EvacuationPlanResponse` and `expected_world_state_version` to `OfficialApprovalRequest` so plan freshness is contractually bound across CHIEF, backend, and offline PWA cache. | `contracts/python/tts_contracts/{api,safety}.py`, `frontend/src/types/contracts.ts`, `docs/API_CONTRACTS.md` | `P1-High` | `OPEN` |
| `HO-PRD-004` | Intelligence (`dev/intelligence`) | Coordinate shared persistent plan and official-approval storage via `PlanRepositoryPort` (`backend/app/services/plan_repository.py`, currently supporting atomic `InMemoryPlanRepository` and WAL-mode `SqlitePlanRepository`) and align official authentication/role verification with `require_authorized_official`. | `backend/app/services/plan_repository.py`, `backend/app/api/auth.py` | `P1-High` | `OPEN` |

---

## Incoming Requests (Other Tracks -> Product)

- *None pending.*

---

## Details for Active Handoffs

### HO-PRD-002: Approve Frontend Geospatial, Testing & PWA Dependencies
- **From**: Product (`dev/product`)
- **To**: Architect / Shared Contracts (`main`)
- **Priority**: `P1-High`
- **Reason**: Phase 00 `frontend/package.json` excludes `maplibre-gl`, `jsdom`, `@playwright/test`, and Vite PWA tooling. Per `AGENTS.md` §3, Product does not modify `frontend/package.json` unilaterally.
- **Contract / Interface Impact**: `frontend/package.json` (plus ADR update in `docs/DECISION_LOG.md` if needed).
- **Acceptance Criteria**: Cross-track approval recorded; packages installed; `MapViewport` adapter upgraded to MapLibre GL JS and Playwright E2E executed against running app.
- **Status**: `OPEN`

### HO-PRD-003: Contractual `world_state_version` & `expires_at` on EvacuationPlanResponse
- **From**: Product (`dev/product`)
- **To**: Shared Contracts & Intelligence (`dev/intelligence`)
- **Priority**: `P1-High`
- **Reason**: Independent code review Finding 3 requires plan freshness, world-state version, and expiry verification before official approval and offline PWA rendering. Currently Product enforces `plan_max_age_minutes` against `created_at` and optional `If-Match` `plan_digest` without altering frozen `StrictContractModel` schemas.
- **Contract / Interface Impact**: `EvacuationPlanResponse`, `OfficialApprovalRequest`, JSON schemas, and `frontend/src/types/contracts.ts`.
- **Acceptance Criteria**: Contract fields added via ADR + `export_json_schemas.py` + `validate_foundation.py` green.
- **Status**: `OPEN`

### HO-PRD-004: Coordinate Persistent Storage & Auth Between Product and Intelligence
- **From**: Product (`dev/product`)
- **To**: Intelligence (`dev/intelligence`)
- **Priority**: `P1-High`
- **Reason**: Independent code review Findings 1, 2, and 5 require server-verified official credentials, atomic transition locking, and shared persistent storage for plans and approvals.
- **Contract / Interface Impact**: `backend/app/services/plan_repository.py` (`PlanRepositoryPort` / `SqlitePlanRepository`) and `backend/app/api/auth.py`.
- **Acceptance Criteria**: Intelligence `CHIEFCoordinator` (`INT-202`) persists generated plans and reads/writes through `PlanRepositoryPort` without bypassing `ScenarioOrchestrationService` approval/auth/freshness guards.
- **Status**: `OPEN`
