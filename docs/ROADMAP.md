# ROADMAP — Time-to-Safety V3.0

**Last Updated**: 2026-11-30  
**Current Phase**: Phase 00 — Collaborative Development Foundation

---

## Phase Overview

```mermaid
flowchart LR
    P0["Phase 00: Collaborative Foundation"] --> P1["Phase 01: Core Track Foundations"]
    P1 --> P2["Phase 02: CHIEF + Engine Integration"]
    P2 --> P3["Phase 03: Product UI & Approval Flow"]
    P3 --> P4["Phase 04: Hardening & Safety Audit"]
```

---

## Phase 00 — Collaborative Development Foundation (CURRENT)
**Owner**: Founding System Architect & Lead Integration Engineer  
**Goal**: Establish frozen architecture, non-overlapping track ownership, canonical schemas, fixtures, governance docs, manifests, and CI checks before parallel coding begins.
- **Exit Criteria**:
  - Complete monorepo layout and `AGENTS.md` protocol.
  - Frozen `ARCHITECTURE.md`, `PRD.md`, `API_CONTRACTS.md`, `DATA_CONTRACTS.md`, `SAFETY_POLICY.md`.
  - Canonical `tts_contracts` Pydantic models + synchronized JSON Schemas + validated sample API fixtures.
  - CI pipeline and `scripts/validate_foundation.py` passing.
  - PR merged to `main`; `dev/intelligence`, `dev/engines`, `dev/product` branches cut from `main`.

---

## Phase 01 — Parallel Track Foundations
**Goal**: Each developer builds core track modules independently against canonical contracts and fixtures.
- **Engines (`dev/engines`)**:
  - Implement curated scenario & historical datasets in `data/` (`historical/` and `scenarios/`).
  - Implement `ENG-01` (Hazard Impact Engine), `ENG-02` (Evacuation Graph Routing Engine), `ENG-03` (Time-to-Safety Margin Engine), `ENG-04` (Shelter Allocation Engine), and `EngineAdapterPort`.
- **Intelligence (`dev/intelligence`)**:
  - Implement `PredictionProvider` registry (`HistoricalReplayProvider`, `SyntheticScenarioProvider`).
  - Implement Independent Safety Verification Gate (`backend/app/safety/`) evaluating `SAFE-01`..`SAFE-06`.
  - Implement base `AgentRole` & `IntelligenceDivision` execution framework using mock/stub `EngineAdapterPort` for isolated tests.
- **Product (`dev/product`)**:
  - Implement FastAPI app core (`core/config.py`, `api/routes.py`, `services/plan_service.py`) wired with fixture-backed/port-backed orchestration for isolated API verification.
  - Implement Frontend shell, scenario selector, prototype simulation disclaimer banner, zone TTS table, and approval workflow UI backed by fixtures/API client.
- **Exit Criteria**: Each track passes isolated unit & contract tests on its own branch.

---

## Phase 02 — End-to-End Backend & CHIEF Integration
**Goal**: Integrate real `engines/` + `EngineAdapterPort` + `CHIEF` (5 Divisions, 8 Agent Roles) + `SafetyVerifier` + FastAPI routes.
- **Milestones**:
  - Replace mock `EngineAdapterPort` in Intelligence tests with `engines` integration adapter.
  - Connect FastAPI `ScenarioOrchestrationService` to real `CHIEFCoordinator` and `SafetyVerifier`.
  - Add in-memory / persistent plan store supporting full lifecycle transitions (`DRAFT -> ... -> PENDING_OFFICIAL_APPROVAL -> APPROVED_FOR_PUBLICATION | REJECTED_BY_OFFICIAL`).
- **Exit Criteria**: Full backend integration suite passes on realistic scenarios including `SAFETY_CHECK_BLOCKED` paths.

---

## Phase 03 — Full Frontend-to-Backend Operator Console
**Goal**: Wire React + TypeScript frontend to live FastAPI endpoints with full interactive visualization and official sign-off.
- **Milestones**:
  - Live scenario execution runner and progress/division trace inspector (`DIV-01`..`DIV-05`, `AGT-01`..`AGT-08`).
  - Route & shelter allocation panels with `calculation_ref` drill-down tooltips.
  - Safety gate verdict view + Official Approval modal enforcing role & rationale submission.
- **Exit Criteria**: Frontend Vitest suite + API contract compatibility tests + end-to-end verification pass.

---

## Phase 04 — Hardening, Adversarial Safety Audit & Demo Readiness
**Goal**: Prove deterministic reproducibility, fail-closed safety guarantees, and zero contract drift.
- **Milestones**:
  - Deterministic repeatability benchmark tests across historical & synthetic scenarios.
  - Adversarial tests attempting LLM numeric fabrication, safety override, and unapproved publication.
  - Cross-track documentation & integration audit; final release tagging.
- **Exit Criteria**: Zero P0/P1 issues; all CI checks and safety audit gates green.
