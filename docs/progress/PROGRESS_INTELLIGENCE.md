# PROGRESS — Intelligence Track (`dev/intelligence`)

**Track Owner**: Developer A (`dev/intelligence`)  
**Assigned Branch**: `dev/intelligence`  
**Authorized Directories**:
- `backend/app/chief/**`, `backend/app/divisions/**`, `backend/app/agents/**`, `backend/app/providers/**`, `backend/app/safety/**`, `backend/app/persistence/**`, `backend/tests/intelligence/**`
- *(Coordinated with Developer C per ADR-007)*: Persisted/RBAC backend infrastructure (`INT-106`) alongside Developer C's preserved `PRD-101`..`PRD-103` API & UI modules.
- `docs/progress/PROGRESS_INTELLIGENCE.md`, `docs/handoffs/HANDOFF_INTELLIGENCE.md`, `docs/ai_logs/AI_LOG_INTELLIGENCE.md`

---

## Current Status Summary

- **Phase 00**: Merged into `origin/main` (`d0ca795`).
- **Phase A2 (`INT-101`..`INT-105`)**: Complete (`PredictionProviderRegistry`, hardened `SafetyVerifier`, `DeterministicToolRegistry`, `DeterministicCoordinator` + SSE, `LLMProviderPort` + `GeminiLLMProvider`).
- **Phase A3 (`INT-106`)**: Complete (`SqlAlchemyPersistenceStore`, SQLite WAL models, versioned world-state snapshots, `TokenAuthenticator`, atomic approval/expiry/digest/safety guards).
- **Phase A4 (`INT-201`, `INT-202`)**: Complete (`DIV-01`..`DIV-05` divisions + `CHIEFCoordinator` implementing `ScenarioOrchestrationPort`, verified end-to-end against `_EngineDouble`; live `EngineAdapter` integration awaits `dev/engines` merge & defect fixes).

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `INT-101` | Implement `PredictionProvider` registry (`HistoricalReplayProvider`, `SyntheticScenarioProvider`) | `DONE` | 2026-11-30 | Audited & dynamic disk-zone mapping hardened |
| `INT-102` | Implement Independent Safety Verification Gate (`backend/app/safety/`) & `AGT-07` (`safety_critic`) | `DONE` | 2026-11-30 | Hardened SAFE-02, SAFE-04, SAFE-06 + 3 regression tests |
| `INT-103` | Implement deterministic tool-binding framework for `AGT-01`..`AGT-06`, `AGT-08` | `DONE` | 2026-11-30 | Permissions, isolated timeout guards, receipts, audits |
| `INT-104` | Implement deterministic Coordinator (`AGT-02`) execution engine, state machine & SSE event emitter | `DONE` | 2026-11-30 | Parallel execution, cycle detection, dedup, retries, SSE |
| `INT-105` | Implement interchangeable Gemini LLM provider adapter & structured output validation | `DONE` | 2026-11-30 | `GeminiLLMProvider`, `DeterministicMockLLMProvider`, `LLMProviderError` |
| `INT-106` | Implement SQLite/SQLAlchemy persistence, world-state snapshots, registries & RBAC auth | `DONE` | 2026-11-30 | Atomic approval, server-derived identity, expiry & stale checks |
| `INT-201` | Implement 5 Divisions (`DIV-01`..`DIV-05`) & specialized agents backed by `EngineAdapterPort` | `DONE` | 2026-11-30 | Explicit unresolved status for absent livestock data |
| `INT-202` | Implement `CHIEF` (`AGT-01`) hierarchical supervisor & `ScenarioOrchestrationPort` | `DONE` | 2026-11-30 | End-to-end tested with persistence & safety gate |
| `INT-401` | Adversarial safety & anti-hallucination verification suite | `TODO` | — | Phase 04 hardening after `dev/engines` merge |
