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
- **Phase 01 (`PRD-101`, `PRD-102`, `PRD-103`)**: Complete and verified.
- **Prompt 03 Corrections & Hardening Complete (Steps 2–8, 11)**:
  - **Backend Safety (`Step 2`)**: Removed hardcoded `DEFAULT_PROTOTYPE_OFFICIAL_TOKENS` from `AppSettings` (fails closed `401` unless `TTS_OFFICIAL_TOKENS_JSON` is configured); made `If-Match` exact `plan_digest` validation mandatory (`409 STALE_OR_EXPIRED_PLAN`); derived `OfficialApprovalRecord` identity from authenticated `OfficialPrincipal`; exposed `X-Plan-Digest` + `X-TTS-Execution-Mode` headers; logged `HO-PRD-005` in `HANDOFF_PRODUCT.md`.
  - **Household Guidance Safety (`Step 3`)**: Implemented 7-point `evaluateHouseholdGuidanceEligibility` (`APPROVED_FOR_PUBLICATION`, `safety_verification.passed`, matching `OfficialApprovalRecord`, non-expired, non-invalidated/non-superseded, verified zone assignment, exact `recommended_route_id` + `is_available`); removed `zone_id` route fallback; labeled outputs `ZONE-LEVEL ASSIGNMENT`; gated multilingual guidance strictly on approved version-bound plans.
  - **Operational Mapping (`Step 4`)**: Upgraded 12 layers (including `Critical Infrastructure` & distinct `Primary` vs `Fallback` routes), keyboard accessibility, and strict isolation (withholds synthetic coordinates when `isMockMode === false` until backend GeoJSON is provided). MapLibre GL JS upgrade awaits `HO-PRD-002` `frontend/package.json` approval.
  - **CHIEF Console & SSE Hardening (`Step 5`)**: Added runtime payload validation, `execution_id` isolation, conflicting sequence detection, bounded buffering (`200`), `plan_invalidated` handling, and explicit `streamIntegrity` banners.
  - **Official Approval UI (`Step 6`)**: Removed pre-populated privileged credentials from integrated mode, required explicit `X-Official-Token` + `If-Match` digest, added `world_state_version`, and refreshed authoritative state after every approval attempt.
  - **Offline PWA (`Step 7`)**: Added Vite build-time `precache-manifest.json` generator, versioned `sw.js` (`tts-v3-shell-v2`) excluding `/api/` and auth headers, integrity checksum verification, `invalidated_plans` store, PII assertion on village packs, and honest `QUEUED` state on offline field reports when no submission endpoint is connected.
  - **Live Separation & Demo Presets (`Steps 8 & 11`)**: Separated `FRONTEND FIXTURE MOCK`, `HTTP FIXTURE-BACKED BACKEND`, and `LIVE CHIEF ORCHESTRATION` (`X-TTS-Execution-Mode`) and added 3 curated Hackathon demonstration presets.
- **Blocked / Waiting on Upstream**:
  - `PRD-201` (Step 10 actual backend integration) waits on `INT-202` (`dev/intelligence`) and `ENG-105` (`dev/engines`).
  - `MapLibre GL JS` swap (Step 4) and `Playwright` browser E2E tests (Step 9 / `PRD-401`) wait on `HO-PRD-002` manifest approval for `frontend/package.json`.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `PRD-101` | Implement FastAPI core, health, and scenario catalog routes | `DONE` | 2026-11-30 | Committed `b448aa2` |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval endpoints | `DONE` | 2026-11-30 | Hardened in `5cd66f9` & Prompt 03 (`26/26` pytest) |
| `PRD-103` | Build Frontend shell, simulation banner, and fixture-backed launcher | `DONE` | 2026-11-30 | Committed `5e4aa4d` |
| `PRD-201` | Wire FastAPI service to live `CHIEFCoordinator` + `SafetyVerifier` | `BLOCKED` | — | Waiting on `INT-202` (`dev/intelligence`) and `ENG-105` (`dev/engines`) |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, routes, shelters, map, `calculation_ref`) | `IN_REVIEW` | 2026-11-30 | 12-layer schematic map & live isolation verified; MapLibre awaits `HO-PRD-002` |
| `PRD-302` | Build Frontend Division Inspector, Safety Gate & Official Approval UI | `IN_REVIEW` | 2026-11-30 | Hardened SSE + zero-default-credential approval UI verified |
| `PRD-401` | Full-stack integration & UI safety-block regression tests | `TODO` | — | Awaits `PRD-201` + `HO-PRD-002` Playwright approval |

---

## Session Updates

### 2026-11-30 — Prompt 03 Architect Review Corrections (Developer C)
- Applied Step 2–8 & Step 11 corrections across backend auth/digest enforcement, `HouseholdPortal` strict eligibility, 12-layer `OperationalMap` live/synthetic isolation, hardened `ChiefSseSubscriber`, zero-credential `SafetyAndApprovalCentre`, build-time `precache-manifest.json` + `sw.js` v2 + integrity/invalidation checks, and 3 demo presets.
