# HANDOFF REQUESTS — Product Track (`dev/product`)

> **How to use**: Log any request where **Product** needs a change or deliverable from **Intelligence**, **Engines**, or **Shared Contracts**, or inspect incoming requests targeted to Product. Never modify another track's files directly.

---

## Outgoing Requests (Product -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-PRD-001` | Intelligence (`dev/intelligence`) | Deliver Phase 02 `ScenarioOrchestrationPort` implementation (`CHIEFCoordinator` + `SafetyVerifier`) for live `POST /api/v1/scenarios/run` integration (`PRD-201`). | `backend/app/services/orchestration_port.py` | `P1-High` | `OPEN` |
| `HO-PRD-002` | Shared Contracts / Architect | Approve adding `maplibre-gl`, `jsdom`, `@playwright/test`, and `vite-plugin-pwa` to `frontend/package.json` for MapLibre GL JS rendering (Step 4), DOM interaction tests, and Playwright E2E browser verification (Step 9). | `frontend/package.json` (`docs/DECISION_LOG.md`) | `P1-High` | `OPEN` |
| `HO-PRD-003` | Shared Contracts & Intelligence (`dev/intelligence`) | Add explicit `world_state_version`, `expires_at`, `invalidated_at`, and `plan_version` fields to `EvacuationPlanResponse`, plus `expected_world_state_version` / `plan_digest` on `OfficialApprovalRequest`. | `contracts/python/tts_contracts/{api,safety}.py`, `frontend/src/types/contracts.ts`, `docs/API_CONTRACTS.md` | `P1-High` | `OPEN` |
| `HO-PRD-004` | Intelligence (`dev/intelligence`) | Coordinate single authoritative transactional approval & persistent storage (`PlanRepositoryPort` / `SqlitePlanRepository`) so finalized approval records persist across restarts and cannot be overwritten. | `backend/app/services/plan_repository.py`, `backend/app/services/orchestration_service.py` | `P1-High` | `OPEN` |
| `HO-PRD-005` | Intelligence (`dev/intelligence`) & Architect | Coordinate Prompt 03 Step 2 & Step 5 backend review fixes: remove any hardcoded credentials in integrated backend, expose authenticated official introspection endpoint (`GET /api/v1/auth/session`), publish SSE event schema (`execution_id`, `sequence`, `event_id`, `plan_invalidated`), and expose GeoJSON layer endpoint or fields for live MapLibre rendering. | `backend/app/api/auth.py`, `docs/API_CONTRACTS.md`, SSE stream endpoint | `P1-High` | `OPEN` |

---

## Incoming Requests (Other Tracks -> Product)

- *None pending.*

---

## Details for Prompt 03 Coordination (`HO-PRD-005`)

### Authoritative Backend & Auth Corrections Needed Across Product + Intelligence
1. **No Hardcoded Integrated Credentials**: Product removed `DEFAULT_PROTOTYPE_OFFICIAL_TOKENS` from `backend/app/core/config.py`; integrated servers now fail closed (`401 UNAUTHORIZED_OFFICIAL`) unless `TTS_OFFICIAL_TOKENS_JSON` or an external auth provider is configured. Demo credentials exist strictly inside isolated `frontend/src/services/mockApiClient.ts`.
2. **Authenticated Official Principal Derivation**: `POST /api/v1/plans/{plan_id}/approval` derives `official_id`, `official_name`, and `official_role` from the authenticated server principal (`OfficialPrincipal`) and rejects payload mismatches (`403 OFFICIAL_IDENTITY_MISMATCH`). Recommend adding `GET /api/v1/auth/session` to `API_CONTRACTS.md` so the frontend displays the server-authenticated official identity instead of requiring manual ID/role form entry.
3. **Mandatory Exact Digest & World-State Freshness**: `POST /api/v1/plans/{plan_id}/approval` now requires `If-Match` matching `X-Plan-Digest` (`409 STALE_OR_EXPIRED_PLAN` if missing or stale). Request Developer A + Shared Contracts to add `world_state_version` and `expires_at` (`HO-PRD-003`).
4. **Single Authoritative Transactional Approval & Persistence**: Product provides `SqlitePlanRepository` (`BEGIN IMMEDIATE` WAL-mode atomic updates). Developer A's `INT-202` `ScenarioOrchestrationPort` must delegate persistence/approval transitions through one authoritative transactional store without overwriting finalized records.
5. **CHIEF SSE Event & GeoJSON Contracts**: Request Developer A to confirm SSE endpoint (`/api/v1/executions/{execution_id}/events`) payload matching `ChiefSseEvent` (`event_id`, `execution_id`, `sequence`, `type`, `plan_id`, `agent_id`, `division_id`, `calculation_ref`, `timestamp`) including `plan_invalidated` events, and confirm whether live backend will return GeoJSON geometry or only zone/route/shelter IDs.
