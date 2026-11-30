# PROGRESS — Engines Track (`dev/engines`)

**Track Owner**: Engines Developer (GitHub handle pending assignment; see `.github/CODEOWNERS`)  
**Assigned Branch**: `dev/engines`  
**Authorized Directories**:
- `engines/**`
- `backend/app/engine_adapters/**`
- `data/**`
- `docs/progress/PROGRESS_ENGINES.md`
- `docs/handoffs/HANDOFF_ENGINES.md`
- `docs/ai_logs/AI_LOG_ENGINES.md`

---

## Current Status Summary

- **Phase 00**: Engine interface protocols (`ENG-01`..`ENG-04`), `EngineAdapterPort`, and manifest (`engines/pyproject.toml`) initialized on `chore/phase-00-foundation`.
- **Active Phase**: Ready to begin **Phase 01** (`ENG-101`..`ENG-105`) immediately after Phase 00 PR merges to `main`.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `ENG-101` | Create curated datasets in `data/historical/` and `data/scenarios/` | `TODO` | — | Must include provenance flags |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) | `TODO` | — | Deterministic `time_to_impact_minutes` + receipt |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) | `TODO` | — | Graph routing excluding closed/flooded edges |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) | `TODO` | — | Exact Time-to-Safety formula per `DATA_CONTRACTS.md` |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` | `TODO` | — | Strict `assigned <= available` conservation |
| `ENG-401` | Deterministic repeatability & edge-case benchmark suite | `TODO` | — | Phase 04 hardening |

---

## Session Updates

### 2026-11-30 — Phase 00 Initialization (Architect)
- Created `engines/tts_engines/{interfaces,hazard_engine,routing_engine,tts_engine,shelter_engine}.py` and `backend/app/engine_adapters/port.py`.
- Next recommended task for Engines developer after cloning & creating `dev/engines`: **`ENG-101`** (scenario datasets) followed by **`ENG-102`..`ENG-105`**.
