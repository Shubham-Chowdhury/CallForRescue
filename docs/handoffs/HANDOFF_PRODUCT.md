# HANDOFF REQUESTS — Product Track (`dev/product`)

> **How to use**: Log any request where **Product** needs a change or deliverable from **Intelligence**, **Engines**, or **Shared Contracts**, or inspect incoming requests targeted to Product. Never modify another track's files directly.

---

## Outgoing Requests (Product -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-PRD-001` | Intelligence (`dev/intelligence`) | Deliver Phase 02 `ScenarioOrchestrationPort` implementation (`CHIEFCoordinator` + `SafetyVerifier`) for live `POST /api/v1/scenarios/run` integration (`PRD-201`). | `backend/app/services/orchestration_port.py` | `P1-High` | `ACKNOWLEDGED` (Delivered on `origin/dev/intelligence` `97545fc`; awaiting merge to `main`) |
| `HO-PRD-002` | Shared Contracts / Project Lead | Approve adding `maplibre-gl`, `@playwright/test`, and `jsdom` to protected `frontend/package.json` (retaining existing `public/sw.js` per Prompt 04 Step 2) and record ADR-008 in `docs/DECISION_LOG.md`. | `frontend/package.json`, `frontend/package-lock.json`, `docs/DECISION_LOG.md` | `P0-Blocker` | `DONE` (`ADR-008` authorized & installed on `dev/product`) |
| `HO-PRD-003` | Shared Contracts & Intelligence (`dev/intelligence`) | Add explicit `world_state_version`, `expires_at`, `invalidated_at`, `plan_revision`, and `execution_id` fields/headers to `EvacuationPlanResponse` and `OfficialApprovalRequest`, plus approved communication artifact endpoint. | `contracts/python/tts_contracts/{api,safety}.py`, `frontend/src/types/contracts.ts`, `docs/API_CONTRACTS.md` | `P1-High` | `OPEN` |
| `HO-PRD-004` | Intelligence (`dev/intelligence`) | Coordinate single authoritative transactional approval & persistent storage (`SqlAlchemyPersistenceStore` / `TokenAuthenticator` per `ADR-007`) without duplicating backend persistence. | `backend/app/persistence/`, `backend/app/api/` | `P1-High` | `ACKNOWLEDGED` (`INT-106` delivered on `origin/dev/intelligence` `97545fc`) |
| `HO-PRD-005` | Intelligence (`dev/intelligence`) & Architect | Coordinate `GET /api/v1/auth/session` introspection endpoint, `GET /api/v1/executions/{execution_id}/events` FastAPI route streaming `CHIEFCoordinator.get_execution_events()`, and GeoJSON layer availability. | `docs/API_CONTRACTS.md`, `backend/app/api/routes.py` | `P1-High` | `OPEN` |
| `HO-PRD-006` | Integration Lead / Mainline | Merge `origin/dev/engines` (`46ff8ea`) and `origin/integrate/phase-a4` (`e8a1dd6`, including `ADR-007`) into `main` cleanly after header alignment so live full-stack runs share unified dependencies (`sqlalchemy`, `google-genai`). | `main`, `backend/app/`, `engines/`, `data/` | `P0-Blocker` | `OPEN` |
| `HO-PRD-007` | Intelligence / Integration (`rc/v3.0-integrated`) | Verified `418cc9e` added `X-TTS-Execution-Id` to CORS `expose_headers` and moved `world_state_version`, `plan_revision`, `execution_mode`, `expires_at`, `invalidated_at` into canonical `EvacuationPlanResponse` body. Optional minor improvement: emit `request.state.execution_id` on `GET /plans/{plan_id}` too (`body.execution_id` already handles this). | `backend/app/core/middleware.py`, `backend/app/api/routes.py` | `P2-Normal` | `RESOLVED` (Body metadata + CORS `X-TTS-Execution-Id` verified against `418cc9e`) |
| `HO-PRD-008` | Release Coordinator / Developer A (`rc/v3.0-integrated`) | Incorporate finalized `dev/product` frontend (Functional Stabilization `C1`–`C9`, `BUG-012` offline PWA `tts-v3-shell-v3`, WebGL MapLibre worker fix, `verifiedBenchmarks.ts`) and `origin/dev/engines` (`d1cca17`) into `rc/v3.0-integrated` for final release PR into `main`. | `rc/v3.0-integrated`, `frontend/**`, `engines/**`, `data/benchmark_results.json` | `P0-Blocker` | `READY_FOR_MERGE` (Verified against `origin/rc/v3.0-integrated` `f221c42`) |

---

## Incoming Requests (Other Tracks -> Product)

| Handoff ID | Source Track | Summary | Priority | Status |
|---|---|---|---|---|
| `HO-INT-003` | Intelligence (`97545fc`) | `CHIEFCoordinator` implements `ScenarioOrchestrationPort`, `get_execution_events`, `SqlAlchemyPersistenceStore`, and `TokenAuthenticator`. Inject once `dev/engines` + `dev/intelligence` merge. | `P1-High` | `ACKNOWLEDGED` (Frontend `ChiefSseSubscriber` aligned with `ExecutionEvent` & `/api/v1/executions/{execution_id}/events`; awaiting `HO-PRD-006` merge) |
| `HO-ENG-002` | Engines (`5814b1b`) | Phase B1-B4 corrected `EngineAdapter` and datasets (`coastal-cyclone-hist-01`, `flash-flood-sim-02`) ready. | `P1-High` | `ACKNOWLEDGED` |
