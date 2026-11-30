# MASTER PLAN — Time-to-Safety V3.0 (`CallForRescue`)

**Document Version**: 1.0.0  
**Phase**: Phase 00 — Collaborative Development Foundation  
**Maintainer**: Founding System Architect & Lead Integration Engineer  
**Last Updated**: 2026-11-30  

---

## 1. Executive Vision

Disaster evacuation planning fails when disconnected hazard forecasts, road network constraints, vulnerable population estimates, and shelter capacities cannot be fused rapidly into auditable, life-safety-verified action plans. Conversely, naive LLM systems fail catastrophically if allowed to hallucinate evacuation deadlines, route status, or capacity numbers.

**Time-to-Safety V3.0** solves this by enforcing a **hybrid neuro-deterministic architecture**:
1. **Deterministic computational engines** compute every physical, temporal, graph-routing, and capacity quantity.
2. **CHIEF + Five Intelligence Divisions (Eight Core Agent Roles)** synthesize context, coordinate division assessments, sequence operational phases, and draft human-readable briefings strictly bound to engine-returned identifiers and values.
3. **Independent Safety Verification** acts as an un-bypassable circuit breaker inspecting provenance, mathematical lineage, capacity bounds, and Time-to-Safety feasibility.
4. **Authorized Human Officials** hold exclusive publication authority.

---

## 2. Strategic Engineering Pillars

| Pillar | Architectural Guarantee |
|---|---|
| **Zero Hallucinated Metrics** | LLMs only reference `calculation_ref` tokens emitted by `engines/`. Unbacked numeric values are rejected by `AGT-07` (`safety_verifier`). |
| **Strict Simulation Provenance** | Every scenario, prediction feed, plan, and UI screen carries `is_simulated` and `data_provenance` metadata plus mandatory disclaimer banners. |
| **Non-Overridable Safety Gate** | `backend/app/safety/` runs independently after `CHIEF` synthesis; `CHIEF` cannot mutate or bypass `SAFETY_CHECK_BLOCKED` states. |
| **Contract-First Parallelism** | Canonical schemas live in `contracts/` (`tts_contracts` Pydantic v2 + JSON Schema) and fixtures in `fixtures/`, allowing Intelligence, Engines, and Product to build independently against mocked/stubbed boundaries until integration. |
| **Auditable Human-in-the-Loop** | Transitioning a plan to `APPROVED_FOR_PUBLICATION` logs official identity, role, timestamp, and rationale. |

---

## 3. Three-Developer Parallel Delivery Model

To maximize velocity across three concurrent Antigravity engineering instances without merge conflicts:

- **Track 1 — Intelligence (`dev/intelligence`)**:
  - Builds CHIEF orchestration, the 5 Intelligence Divisions (`DIV-01`..`DIV-05`), the 8 Agent Roles (`AGT-01`..`AGT-08`), pluggable prediction providers, and the independent safety verification evaluator.
- **Track 2 — Engines (`dev/engines`)**:
  - Builds deterministic computational engines (`ENG-01`..`ENG-04`), scenario/historical datasets in `data/`, and the `engine_adapters` boundary port.
- **Track 3 — Product (`dev/product`)**:
  - Builds the FastAPI HTTP/application layer (`api/`, `services/`, `core/`) and the React + TypeScript + Vite Operator & Official Approval Console (`frontend/`).

Cross-track integration occurs through versioned `contracts/` interfaces and scheduled integration PRs governed by `docs/INTEGRATION_STATUS.md` and `docs/handoffs/`.

---

## 4. Program Phases & Governance Gates

| Phase | Scope | Exit Gate |
|---|---|---|
| **Phase 00** | Collaborative Development Foundation (Structure, Frozen Architecture, Contracts, Fixtures, Governance, CI) | PR reviewed & merged to `main`; `validate_foundation.py` passes cleanly |
| **Phase 01** | Core Deterministic Engines, Provider Contracts, API Skeleton & Frontend Shell | Unit tests pass per track against canonical fixtures |
| **Phase 02** | CHIEF Hierarchy, 5 Divisions, 8 Agent Roles, Safety Gate & Full Engine Integration | End-to-end deterministic scenario run from API -> CHIEF -> Engines -> Safety Gate |
| **Phase 03** | Operator Console, Map/Timeline Visualization & Official Approval Workflow | Full frontend-to-backend integration tests + safety-block UI tests pass |
| **Phase 04** | Hardening, Replay Benchmarks, Adversarial Safety Audit & Demo Readiness | Zero P0/P1 safety defects; deterministic regression suite green |

---

## 5. Single Source of Truth Policy

- **Authoritative Technical Specs**: `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/DATA_CONTRACTS.md`, `docs/SAFETY_POLICY.md`, and `contracts/`.
- **Authoritative Status**: `docs/TASK_REGISTRY.md`, `docs/INTEGRATION_STATUS.md`, and `docs/progress/PROGRESS_*.md`.
- If prose documentation ever diverges from `contracts/python/tts_contracts/`, the frozen contract models and an accompanying ADR in `docs/DECISION_LOG.md` resolve the discrepancy before code proceeds.
