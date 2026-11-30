# TASK REGISTRY — Time-to-Safety V3.0

**Single Source of Truth for Task Ownership, Dependencies, and Status**  
**Last Updated**: 2026-11-30  

Status Legend: `TODO` | `IN_PROGRESS` | `IN_REVIEW` | `BLOCKED` | `DONE`

---

## Phase 00 — Collaborative Development Foundation (`Architect / Lead Integrator`)

| Task ID | Title | Owner Track | Authorized Scope | Dependencies | Status |
|---|---|---|---|---|---|
| `P0-001` | Initialize monorepo structure, Git root, `.gitignore`, `.env.example` | Architect | Root & shared skeleton | None | `DONE` |
| `P0-002` | Author `AGENTS.md`, `MASTER_PLAN.md`, frozen `ARCHITECTURE.md`, `PRD.md`, `ROADMAP.md` | Architect | `AGENTS.md`, `docs/` | `P0-001` | `DONE` |
| `P0-003` | Author `API_CONTRACTS.md`, `DATA_CONTRACTS.md`, `SAFETY_POLICY.md`, `DECISION_LOG.md`, `INTEGRATION_STATUS.md` | Architect | `docs/` | `P0-002` | `DONE` |
| `P0-004` | Initialize progress, handoff, and AI logs for Intelligence, Engines, Product | Architect | `docs/progress/`, `docs/handoffs/`, `docs/ai_logs/` | `P0-002` | `DONE` |
| `P0-005` | Author canonical Pydantic v2 models (`tts_contracts`) + export JSON Schemas + verify fixtures | Architect | `contracts/`, `fixtures/`, `scripts/` | `P0-003` | `DONE` |
| `P0-006` | Add manifests, interface stubs, CI workflow, `CODEOWNERS`, PR template | Architect | `.github/`, manifests, interface stubs | `P0-005` | `DONE` |
| `P0-007` | Run `validate_foundation.py`, test contract/fixture validation, commit `chore/phase-00-foundation` for PR | Architect | All Phase 00 deliverables | `P0-006` | `DONE` |

---

## Track 1: Intelligence & Backend (`dev/intelligence` — Developer A)

**Authorized Directories**: `backend/**` (except `backend/app/engine_adapters/**`), `docs/*/PROGRESS_INTELLIGENCE.md` (plus Intelligence handoff & AI log).

| Task ID | Title | Phase | Dependencies | Acceptance Criteria | Status |
|---|---|---|---|---|---|
| `INT-101` | Implement SQLite/SQLAlchemy persistence, world-state snapshots & core registries (household, shelter, livestock, road, observations) | Phase 01 | Phase 00 + ADR-007 | Transactional updates, plan versioning & invalidation tested | `TODO` |
| `INT-102` | Implement Independent Safety Verification Gate (`backend/app/safety/`) & `AGT-07` (`safety_critic`) | Phase 01 | Phase 00 + ADR-007 | Enforces `SAFE-01`..`SAFE-06`; cannot be bypassed; adversarial block tests pass | `TODO` |
| `INT-103` | Implement deterministic Coordinator (`AGT-02`) execution engine, state machine, queues, retries & audit logging | Phase 01 | Phase 00 + ADR-007 | Enforces mandatory safety tasks independently of CHIEF plan; unit tested | `TODO` |
| `INT-104` | Implement pluggable `PredictionProvider` registry (`HistoricalReplayProvider`, `SyntheticScenarioProvider`, optional ML) & Gemini LLM provider adapter | Phase 01 | Phase 00 + ADR-007 | Loads `data/` snapshots; enforces `is_simulated` & provenance metadata; interchangeable LLM interface | `TODO` |
| `INT-105` | Implement FastAPI routes (`/api/v1/health`, `/scenarios`, `/scenarios/run`, `/plans/*`, `/approval`, registries, offline packs, analytics) + SSE `/executions/{id}/events` | Phase 01 | `INT-101`, `INT-102`, `INT-103` | Passes contract tests against `fixtures/api/`; enforces `409 Conflict` on blocked approval | `TODO` |
| `INT-201` | Implement 5 Intelligence Divisions (`DIV-01`..`DIV-05`) & specialized agents (`AGT-03`..`AGT-06`, `AGT-08` w/ EN/AS/Bodo) backed by `EngineAdapterPort` | Phase 02 | `INT-103`, `INT-104`, `ENG-105` | Each division produces schema-valid `DivisionAssessment` with engine receipts | `TODO` |
| `INT-202` | Implement `CHIEF` (`AGT-01`) hierarchical supervisor orchestration & bounded re-planning | Phase 02 | `INT-102`, `INT-201` | Produces complete `EvacuationPlanResponse` in `PENDING_OFFICIAL_APPROVAL` or `SAFETY_CHECK_BLOCKED` | `TODO` |
| `INT-401` | Adversarial safety & anti-hallucination verification suite | Phase 04 | `INT-202` | Proves CHIEF cannot override `AGT-07` and invented numbers trigger `SAFETY_CHECK_BLOCKED` | `TODO` |

---

## Track 2: Engines (`dev/engines`)

**Authorized Directories**: `engines/**`, `backend/app/engine_adapters/**`, `data/**`, `docs/*/PROGRESS_ENGINES.md` (plus Engines handoff & AI log).

| Task ID | Title | Phase | Dependencies | Acceptance Criteria | Status |
|---|---|---|---|---|---|
| `ENG-101` | Create curated scenario & historical datasets in `data/historical/` and `data/scenarios/` | Phase 01 | Phase 00 merged | At least 2 complete graph/zone/shelter datasets tagged `historical_replay` & `simulated` | `TODO` |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) deterministic impact timeline calculator | Phase 01 | Phase 00 merged | Deterministic `time_to_impact_minutes`, severity bands, `EngineCalculationReceipt` | `TODO` |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) deterministic evacuation graph router | Phase 01 | Phase 00 merged | Excludes blocked edges, outputs primary/fallback routes, congestion penalties, distance/time | `TODO` |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) Time-to-Safety & margin classifier | Phase 01 | `ENG-102`, `ENG-103` | Computes `T_safety`, `safety_margin_minutes`, and exact status enum deterministically | `TODO` |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` (`backend/app/engine_adapters/`) | Phase 01 | `ENG-101`..`ENG-104` | Capacity-invariant shelter matching (`assigned <= available`), exposes port to Intelligence | `TODO` |
| `ENG-401` | Deterministic repeatability & edge-case benchmark suite (overflow, disconnected graph, negative margin) | Phase 04 | `ENG-105` | 100% reproducible outputs across repeated runs; edge cases tested | `TODO` |

---

## Track 3: Product (`dev/product` — Developer C)

**Authorized Directories**: `frontend/**`, `docs/design/**`, `docs/*/PROGRESS_PRODUCT.md` (plus Product handoff & AI log). Existing `PRD-101` & `PRD-102` backend routes/services (`backend/app/{main.py,core,api,services}/`) implemented by Developer C are preserved; additional persistence/auth/SSE integration (`INT-106`) is coordinated across tracks per `ADR-007`.

| Task ID | Title | Phase | Dependencies | Acceptance Criteria | Status |
|---|---|---|---|---|---|
| `PRD-101` | Implement FastAPI core (`core/config.py`, error handlers, health & scenario catalog routes) | Phase 01 | Phase 00 merged | Passes contract tests against `fixtures/api/` schemas | `DONE` (on `dev/product`) |
| `PRD-102` | Implement `ScenarioOrchestrationService` & official approval state machine endpoints | Phase 01 | `PRD-101` | Enforces `409 Conflict` when approving `SAFETY_CHECK_BLOCKED` plans; supports port injection | `DONE` (on `dev/product`) |
| `PRD-103` | Build Frontend shell (`frontend/`), simulation disclaimer banner, scenario launcher & fixture preview | Phase 01 | Phase 00 merged | TypeScript compiles clean; renders `is_simulated` notice permanently | `DONE` (on `dev/product`) |
| `PRD-201` | Wire FastAPI `ScenarioOrchestrationService` to integrated `CHIEFCoordinator` + `SafetyVerifier` | Phase 02 | `PRD-102`, `INT-202` | Live `/api/v1/scenarios/run` executes end-to-end backend stack | `TODO` |
| `PRD-301` | Build Frontend Evacuation Dashboard (zones, `T_safety` vs `T_impact`, routes, shelters, `calculation_ref` trace) | Phase 03 | `PRD-103`, `PRD-201` | Interactive views match `API_CONTRACTS.md`; Vitest passes | `TODO` |
| `PRD-302` | Build Frontend Division Inspector, Live SSE Execution Feed, Safety Gate Panel & Official Approval Flow | Phase 03 | `PRD-301` | Official approval form posts decision + rationale and updates lifecycle badge | `TODO` |
| `PRD-401` | Full-stack UI integration & safety-block regression tests | Phase 04 | `PRD-302` | Blocked plan UI disables approval button and renders invariant failure details | `TODO` |
