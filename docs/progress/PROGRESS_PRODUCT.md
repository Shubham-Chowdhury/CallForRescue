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
- **Completed Prompt 06 Final Product Acceptance & Unmocked Verification against `rc/v3.0-integrated` (`418cc9e`)**:
  - **GitHub Sync & Release Candidate Sync (Tasks 1 & 2)**: Pushed `ebb98a0` and `eca18e8` cleanly to `origin/dev/product`; fetched `origin/rc/v3.0-integrated` (`418cc9e`) and `origin/dev/engines` (`8d4b4d8`); ran isolated `../CallForRescue-rc` full-stack verification (`101/101` backend + engine tests passing).
  - **API & Contract Alignment (Task 4)**: Mirrored `rc/v3.0-integrated` canonical fields (`execution_id`, `execution_mode`, `plan_revision`, `world_state_version`, `expires_at`, `invalidated_at`, `expected_world_state_version`, `expected_plan_revision`), `GET /api/v1/plans/{plan_id}/briefing` (`ApprovedBriefingResponse`), and `GET /api/v1/auth/session` in `contracts.ts`, `apiClient.ts`, `httpApiClient.ts`, `indexedDbStore.ts`, and `App.tsx`. Fixed post-approval `plan_digest` consistency when reading `GET /plans/{id}` on `418cc9e`.
  - **SSE Event Alignment & Agent Console (Task 4 & Task 7)**: Added real `rc/v3.0-integrated` SSE event listeners (`task.completed`, `safety.started`, `execution.cancelled`, etc.) to `sseClient.ts` so `ChiefSseSubscriber` replays all 8 monotonic sequence events without gaps (`COMPLETED EXECUTION REPLAY (SSE)`), and mapped `AGT-02`/`AGT-04` runtime/engine receipts in `ChiefConsole.tsx`.
  - **Verified Synthetic Benchmarks (Task 8)**: Replaced ungrounded benchmark fixture guesses in `districtMapFixture.ts` & `EventsCommsAnalyticsView.tsx` with actual measured outputs from Developer B's B6 evaluator and integrated `418cc9e` runs (`verifiedBenchmarks.ts`), explicitly showing `N/A (HO-INT-002)` for unavailable livestock metrics and zero real-world claims.
  - **Full-Stack Browser Verification & UI Polish (Tasks 3, 5, 6, 7, 9)**: Created unmocked `frontend/playwright.integrated.config.ts` & `frontend/e2e/integrated.spec.ts` driving live FastAPI `CHIEFCoordinator` + `EngineAdapter` + SQLite (`418cc9e`); verified scenario execution, SSE replay, dynamic road closures, unauthorized `401` + authorized approval, briefing publication gating, world-state invalidation (`409`), offline startup persistence (`localStorage` + IndexedDB), cached-data expiry, and desktop/mobile responsiveness across 10 captured interface screenshots.
- **Remaining Release Action**:
  - Coordinate with Developer A to merge finalized `dev/product` (including `8bb187d` 27-feature GeoJSON + canonical `hackathon_demo_results.json` + complete `COMMAND` / `CITIZEN` / `FIELD` redesign) into `rc/v3.0-integrated` (`HO-PRD-010`) prior to the release PR into `main`.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `UI-00` | Shared Swiss Editorial Carbon design tokens, self-hosted offline fonts, collapsible left rail, accessible Drawer/Tooltip | `DONE` | 2026-11-30 | Carbon `#111211`, Graphite `#20221F`, Warm White `#F2F1EB`, Signal Orange `#FF6038`, Safe Green `#86C99B`, Muted Grey `#93968E`; self-hosted `Space Grotesk`, `Geist`, `IBM Plex Mono` precached in `tts-v3-shell-v3`; `frontend/package.json` untouched |
| `UI-01` | Full-bleed Map-First District Command Centre, Carbon MapLibre cartography, editorial metrics, CHIEF rail & contextual drawers | `DONE` | 2026-11-30 | Conditionally approved (`15cd58d`); verified at `1920x1080` and `1440x900` against unmocked `202d8f0`; `HO-PRD-011` open for Developer B GIS polygons |
| `UI-02` | Complete role-specific frontend redesign (`COMMAND` Carbon suite, `CITIZEN` Warm-White mobile route & timeline, `FIELD` rugged touch-first workspace) | `DONE` | 2026-11-30 | All 3 role themes (`data-role-theme`) unified in one React codebase; Citizen Google Maps-style zone-to-shelter corridor & 4-step timeline (no GPS/household claims); Field 54px touch-first controls; all 6 remaining Command pages upgraded |
| `UI-03` | OpenStreetMap / OpenFreeMap Carbon & Warm-Light vector basemap upgrade with automatic offline fallback | `DONE` | 2026-12-01 | Custom Carbon (`#111211`) & Warm-Light (`#F2F1EB`) OpenFreeMap vector styles across Command Centre, Operational Map, and Citizen route preview; zero synthetic route snapping; OSM attribution; automatic offline fallback; `28/28` Vitest, `2/2` mock E2E, `3/3` unmocked integrated E2E passing |
| `PAGE-02` | District Operational Map Final UI/UX Redesign | `DONE` | 2026-12-01 | Compact header with scenario selector & provenance info popover, collapsible floating left controls with orange checkboxes & expandable secondary layers, collapsible right Feature Inspector (`Explore the map` empty state + Level 2/3 progressive disclosure), clickable Network Summary bar expanding full road table; verified at `1920x1080`, `1440x900`, `390x844` + alternate scenario |
| `PRD-101` | Implement FastAPI core, health, and scenario catalog routes | `DONE` | 2026-11-30 | Committed `b448aa2` |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval endpoints | `DONE` | 2026-11-30 | Hardened in `5cd66f9` & `d390e17` (`26/26` pytest) |
| `PRD-103` | Build Frontend shell, simulation banner, and fixture-backed launcher | `DONE` | 2026-11-30 | Committed `5e4aa4d` |
| `PRD-201` | Wire FastAPI service to live `CHIEFCoordinator` + `SafetyVerifier` | `DONE` (on `rc/v3.0-integrated`) | 2026-11-30 | Verified live on `origin/rc/v3.0-integrated` (`e87ca57`); PR merge into `main` pending (`HO-PRD-008`) |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, routes, shelters, map, `calculation_ref`) | `DONE` | 2026-11-30 | Fixed MapLibre `ResizeObserver`, `579a33d` mapped junctions & 3-pt LineStrings (`C14`), dynamic hazard horizon, and `C10` nullable timing semantics |
| `PRD-302` | Build Frontend Division Inspector, Safety Gate & Official Approval UI | `DONE` | 2026-11-30 | Added `C13` `chief.plan_proposed` bounded evidence, `C11` field-reports & PII redaction, `C12` `/api/v1/events` SSE replay, `C15` world-state invalidation & archived audit, and `C16` B6 vs live separation |
| `PRD-401` | Full-stack integration & UI safety-block regression tests | `DONE` | 2026-11-30 | `28/28` Vitest + `2/2` `app.spec.ts` + `3/3` unmocked `integrated.spec.ts` (vs `202d8f0`, including Demo V3 before/after + scheduled closures) + `26/26` `dev/product` pytest + `125/125` `rc` pytest (`202d8f0`) passing |
| `BUG-012` | Fix production offline PWA caching (`Vary: Origin`), dev SW guard, and first-session offline reload | `DONE` | 2026-11-30 | `tts-v3-shell-v3`, resolved `integrated.spec.ts:241` non-200 (`503` on offline `/precache-manifest.json` fetch in `serviceWorkerRegistration.ts`), verified session-1 offline reload + reconnect auto-sync against `202d8f0` |

---

## Session Updates

### 2026-11-30 — Premium Frontend Redesign Sprint `UI-00` + `UI-01` (Developer C)
- **UI-00 Design System & Collapsible Navigation Shell**:
  - Self-hosted 5 minimal WOFF2 font files (`Space Grotesk`, `Geist`, `IBM Plex Mono`, ~96 KB total) in `frontend/public/fonts/`, declared in `frontend/src/styles/fonts.css`, and precached offline in `vite.config.ts`, `public/sw.js` (`tts-v3-shell-v3`), and `serviceWorkerRegistration.ts` (zero `package.json` edits).
  - Replaced `tokens.css` & `global.css` with the approved Swiss editorial Carbon palette (`#111211`, `#20221F`, `#F2F1EB`, `#FF6038`, `#86C99B`, `#93968E`), WCAG AA contrast (`#111211` ink on `#FF6038` = 6.5:1), hairline 1px separators, `prefers-reduced-motion` support, and responsive desktop/tablet/mobile rules.
  - Added reusable accessible `Drawer.tsx` (Escape/backdrop dismiss + focus restore) and `Tooltip.tsx`, and rebuilt `AppShell.tsx` with collapsible left navigation rail + compact top header (`callforrescue.`, scenario selector, lifecycle badge, connectivity, execution mode) preserving all existing modules and safety banner.
- **UI-01 Full-Bleed Map-First District Command Centre**:
  - Restyled `MapLibreVectorCanvas.tsx` with Carbon monochrome cartography, dashed `#FF6038` blocked/scheduled-closure corridors, `#86C99B` recommended routes, and outlined shelter utilization rings.
  - Built `ChiefExecutionRail.tsx` (narrow right-side `CHIEF EXECUTION GRAPH` rail with 6 expandable nodes bound strictly to real `chief_reasoning`, `chief.plan_proposed`, `engine_receipts`, and `safety_verification` — zero fabricated timings; `DIV-03` explicitly `UNAVAILABLE (DEFERRED)`).
  - Built `CommandCentreWorkspace.tsx` featuring full-bleed map canvas, floating layer/zoom/reset HUD, offline-safe corridor & shelter telemetry callouts, bottom-left oversized editorial metrics (`01 POPULATION AT RISK`, `02 FEASIBLE ASSIGNMENTS`, `03 UNRESOLVED`, `04 SAFETY VERIFICATION` + separate approval status), slim bottom command strip (`Schedule closure`, `Report blocked road`, `Recalculate`, `Evidence`), and 3 contextual drawers.
  - Verified strictly within `UI-00` + `UI-01` scope (other sub-pages untouched pending visual approval) against unmocked `rc/v3.0-integrated` (`202d8f0`): `validate_foundation.py`, `26/26` pytest, `ruff`, `mypy`, `tsc`, `eslint`, `28/28` Vitest, `vite build`, `2/2` `app.spec.ts`, and `3/3` unmocked `integrated.spec.ts` (including first-session offline font+shell reload and responsive screenshots at `1440x900`, `1024x768`, and `390x844`).

### 2026-11-30 — Final Frontend Integration (`C10`–`C18`) vs `rc/v3.0-integrated` (`e87ca57`) & Engines (`579a33d`) (Developer C)
- **C10 Canonical Nullable Timing Integration**: Updated `contracts.ts`, `timingSemantics.ts`, `PlanPreviewPanel.tsx`, `EvacuationView.tsx`, `OperationalMap.tsx`, `HouseholdPortal.tsx`, `indexedDbStore.ts`, `mockApiClient.ts`, and `verifiedBenchmarks.ts` for nullable `transit_minutes`, `time_to_safety_minutes`, `safety_margin_minutes`, `evacuation_feasible`, and `preparation_estimate_minutes` (zero `.toFixed()` on `null`, zero `0` transit substitution, evidence-backed infeasibility messages).
- **C11 Field Reports, Auto-Sync & Official Verification**: Integrated `POST /api/v1/field-reports`, `GET /api/v1/field-reports`, `POST /api/v1/field-reports/{report_id}/verify`, and `POST /api/v1/scenarios/{id}/world-state` in `httpApiClient.ts`, `FieldOpsPortal.tsx`, `SafetyAndApprovalCentre.tsx`, and `App.tsx`; added client-side `ASSISTANCE_REQUEST` PII redaction until official auth (`can_approve`), offline queueing + automatic reconnect sync, and `HO-PRD-009` request for server-side `GET /field-reports` PII redaction.
- **C12 Persisted Events & SSE Replay + C13 Bounded Planning**: Integrated `GET /api/v1/events` & `/api/v1/events/stream` (`persisted_replay` mode, sequence deduplication) in `sseClient.ts`, `OperationsOverview.tsx`, and `EventsCommsAnalyticsView.tsx`; surfaced `chief.plan_proposed` bounded execution evidence (`plan_mode`, `provider_identity`, `accepted`, `fallback_reason`, optional `draft`, receipts, independent `AGT-07` verdict) in `ChiefConsole.tsx`.
- **C14 Engines `579a33d` Geospatial Overlays & MapLibre Fix**: Updated `scenarioTopologies.ts`, `MapLibreVectorCanvas.tsx`, and `OperationalMap.tsx` with `579a33d` `NODE-JCT-1` / `NODE-JCT-CENTRAL` coordinates, complete 3-pt LineStrings, congested corridors, stitched routes, `ResizeObserver` canvas resize fix, and dynamic `hazard_impacts` horizon sync with explicit `SYNTHETIC_GEOSPATIAL_TOPOLOGY` & `validated_inundation_model: false` disclaimers.
- **C15 Invalidation, C16 Comms/Benchmarks, C17/C18 Acceptance**: Rehydrated invalidated cached plans on reconnect, withdrew outdated guidance/briefings while preserving archived `official_approval` records, updated `verifiedBenchmarks.ts` to `579a33d` `data/benchmark_results.json` separated from live measured API latency, skipped offline `/precache-manifest.json` 503 requests in `serviceWorkerRegistration.ts`, and passed full unmocked Playwright `C10`–`C18` acceptance (`2/2` `integrated.spec.ts` vs `e87ca57`) + all unit/lint/type/governance checks.

### 2026-11-30 — Functional Stabilization (`C1`–`C9`) & `BUG-012` Offline PWA Correction (Developer C)
- **Root-Cause Verification (`BUG-012`)**:
  - Confirmed Vite dev server (`5173`) cannot serve offline PWA reloads (no `/precache-manifest.json`, unbundled `/@vite/client` and `/src/main.tsx` fail offline), AND confirmed production `vite preview` (`4173`) failed Session-1 offline reload (`tts-v3-shell-v2`) because `<script crossorigin>`/`<link crossorigin>` sent `Origin` while `vite preview` returned `Vary: Origin` and `sw.js` called `caches.match(request)` without `{ ignoreVary: true }`.
  - Updated `sw.js` + `vite.config.ts` to `tts-v3-shell-v3`, enforced strict allowlist (`/` / `/index.html` / `/manifest.webmanifest` / `/assets/*`) for both precaching (`cors`/`same-origin`) and offline `{ ignoreVary: true }` matching, failed SW install if essential bundles fail to precache, preserved unrelated origin caches, guarded SW registration behind `import.meta.env.PROD`, added dev SW/shell cleanup without deleting IndexedDB, and verified SW + Cache Storage + valid plan/packs in `HouseholdPortal.tsx` before confirming offline readiness.
- **Functional Stabilization (`C1`–`C9`)**:
  - **C1**: Added `frontend/src/utils/timingSemantics.ts`; fixed `PlanPreviewPanel`, `EvacuationView`, `OperationalMap`, `HouseholdPortal`, and `indexedDbStore.ts` so infeasible `SHELTER_IN_PLACE_REQUIRED` zones never display `0` transit or misleading positive margins (`+85.0m` mislabeled as negative margin) and clearly separate preparation baseline vs full evacuation duration.
  - **C2**: Synchronized `ChiefConsole.tsx` `CORE_AGENTS` (`AGT-01`..`AGT-08`) with canonical backend definitions (`contracts/python/tts_contracts/common.py` + `pipeline.py`), removed fabricated `AGT-02`/`AGT-04` inference, mapped `DIV-03` `LIVESTOCK_DATA_UNAVAILABLE` to `UNAVAILABLE (DEFERRED)`, fixed `task.completed` vs `RUNNING` status resolution, and added `DETERMINISTIC` / `LLM-ASSISTED` / `COMPLETED-EXECUTION REPLAY` tags.
  - **C3**: Fixed `MapLibreVectorCanvas.tsx` Web Worker 404 by bundling `maplibre-gl/dist/maplibre-gl-worker.mjs?url` via `setWorkerUrl(...)` (verified `canvas` WebGL active with 0 SVG fallback), wired `zoomScale`, feature click selection, search highlighting, and dynamic timeline max (`>= 180` min) in `OperationalMap.tsx`.
  - **C4–C9**: Prevented browser autofill on `SafetyAndApprovalCentre.tsx`, refreshed authoritative backend plan metadata on reconnection/focus/tab activation in `App.tsx`, clarified non-integrated assistance/field-report queue status, updated `verifiedBenchmarks.ts` with `data/benchmark_results.json` (`d1cca17`) numbers + population conservation/shelter utilization KPIs, and verified full first-session offline reload (NO 2nd online reload) against live `origin/rc/v3.0-integrated` (`f221c42`).
- Pushed `ebb98a0` & `eca18e8` cleanly to `origin/dev/product`; synced with `origin/rc/v3.0-integrated` (`418cc9e`) and `origin/dev/engines` (`8d4b4d8`).
- Fixed real SSE `task.completed` / `safety.started` event listeners, `rc/v3.0-integrated` response-body metadata extraction (`world_state_version`, `expires_at`, `invalidated_at`, `execution_id`, `/briefing`), mobile digest/callout wrapping, scenario-aware demo presets, and verified B6 synthetic benchmark tables.
- Verified end-to-end against unmocked live `418cc9e` FastAPI (`CHIEFCoordinator` + `EngineAdapter` + SQLite + SSE) via Playwright (`test:e2e:integrated`) with 10 clean UI screenshots.

### 2026-11-30 — Prompt 05 Integrated Verification & Contract Alignment (Developer C)
- Inspected `origin/integrate/phase-a4` (`e8a1dd6`) and `origin/dev/engines` (`46ff8ea`), aligning execution IDs (`X-TTS-Execution-Id`), execution modes (`chief_deterministic_fallback`, `chief_llm:*`), SSE replay (`Last-Event-ID` / `after_sequence`), scenario-consistent topologies (`coastal-cyclone-hist-01`, `flash-flood-sim-02`), and split-zone household per-shelter routing.
- Verified locally: `validate_foundation.py`, `26/26` backend pytest, `ruff check`, `tsc --noEmit`, `eslint`, `22/22` Vitest tests, and `vite build` (`dist/assets/index-Brkqmun4.js`).
- Requested `HO-PRD-007` for missing CORS `expose_headers` / response headers on `integrate/phase-a4` and `HO-PRD-002` Project-Lead authorization before editing protected `frontend/package.json` / `docs/DECISION_LOG.md` for `ADR-008`.

### 2026-11-30 — Prompt 04 Integrated Release Hardening (Developer C)
- Synchronized with `origin/dev/intelligence` (`97545fc`, `ADR-007`) and `origin/dev/engines` (`5814b1b`).
- Fixed all Step 3 Household eligibility defects, Step 4 communication artifact gating, Step 6 `ExecutionEvent` SSE alignment + lifecycle wiring, and Step 8 elimination of `SYNTHETIC_DISTRICT_MAP_FIXTURE` contamination in integrated mode.
