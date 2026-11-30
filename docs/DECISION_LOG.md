# DECISION LOG (ADR Registry) — Time-to-Safety V3.0

**Purpose**: Immutable log of architectural and contract decisions. Changes to frozen decisions require a new ADR and cross-track approval.

---

## ADR-001: Monorepo with Disjoint Three-Track Ownership
- **Date**: 2026-11-30
- **Status**: Accepted (Frozen)
- **Context**: Three developers and three Antigravity instances work simultaneously on Intelligence, Engines, and Product.
- **Decision**: Organize a single monorepo (`CallForRescue`) with physically separated directories per track (`engines/` + `engine_adapters/` + `data/` for Engines; `chief/` + `divisions/` + `agents/` + `providers/` + `safety/` for Intelligence; `api/` + `services/` + `core/` + `frontend/` for Product) and a protected shared `contracts/` + `fixtures/` layer.
- **Consequences**: Zero file-level merge conflicts during parallel feature development; clear cross-track PR rules via `CODEOWNERS`.

## ADR-002: Shared Canonical Contracts Package (`tts-contracts`) + Exported JSON Schemas
- **Date**: 2026-11-30
- **Status**: Accepted (Frozen)
- **Context**: Engines, Backend Agents, FastAPI routes, and the TypeScript frontend must agree strictly on payload structures without duplicating incompatible types.
- **Decision**: Define Pydantic v2 models as the canonical schema source in `contracts/python/tts_contracts/`, auto-export Draft 2020-12 JSON Schemas to `contracts/json_schema/`, validate sample payloads in `fixtures/api/`, and mirror exact types in `frontend/src/types/contracts.ts`.
- **Consequences**: Automated CI script (`scripts/validate_foundation.py`) catches any schema or fixture drift before merge.

## ADR-003: Technology Stack Freeze (Python 3.12 / FastAPI / Pydantic v2 + React / TS / Vite)
- **Date**: 2026-11-30
- **Status**: Accepted (Frozen)
- **Context**: Needs fast deterministic graph/math execution in Python alongside responsive operator visualization in TypeScript.
- **Decision**: Standardize backend & computational engines on Python 3.12 + FastAPI + Pydantic v2 + Pytest + Ruff; standardize frontend on React + TypeScript + Vite + Vitest.
- **Consequences**: Unified language across engines and multi-agent backend; clean REST/JSON boundary to frontend.

## ADR-004: Hybrid Neuro-Deterministic Architecture with `calculation_ref` Lineage
- **Date**: 2026-11-30
- **Status**: Accepted (Frozen)
- **Context**: LLMs hallucinate numerical timings, capacities, and route feasibility if allowed unconstrained arithmetic.
- **Decision**: Separate `ENG-01`..`ENG-04` into `engines/` behind `EngineAdapterPort`, require `EngineCalculationReceipt` tokens for every engine run, and require `calculation_ref` links on all numeric outputs checked by `AGT-07`.
- **Consequences**: Auditable mathematical correctness; agents retain strategic synthesis and explanation roles without risking life-safety arithmetic errors.

## ADR-005: Non-Overridable Independent Safety Gate & Mandatory Official Approval
- **Date**: 2026-11-30
- **Status**: Accepted (Frozen)
- **Context**: Hierarchical orchestrators (`CHIEF`) must not suppress safety failures or auto-publish emergency advisories.
- **Decision**: Implement `AGT-07` (`safety_verifier`) as a post-synthesis fail-closed gate outside `CHIEF` override authority, and enforce `PENDING_OFFICIAL_APPROVAL -> APPROVED_FOR_PUBLICATION` exclusively via explicit human official authorization.
- **Consequences**: Hard architectural compliance with `SAFETY_POLICY.md`.

## ADR-006: Initial Git Branching & PR Integration Policy
- **Date**: 2026-11-30
- **Status**: Accepted
- **Context**: Direct pushes to `main` are forbidden; three developers work in parallel on `dev/intelligence`, `dev/engines`, `dev/product`.
- **Decision**: Commit Phase 00 on `chore/phase-00-foundation` branched from an initial empty root commit on `main`, integrate via reviewed PR, then branch the three developer tracks from updated `main`.
- **Consequences**: Clean Git history, enforceable PR checks, and clear audit trail.
