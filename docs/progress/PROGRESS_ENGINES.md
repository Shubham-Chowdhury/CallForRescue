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

- **Phase 00**: Engine interface protocols (`ENG-01`..`ENG-04`), `EngineAdapterPort`, and manifest (`engines/pyproject.toml`) merged to `main`.
- **Phase 01 Complete & Hardened (`ENG-101`, `ENG-102`, `ENG-103`, `ENG-104`, `ENG-105`, `ENG-401`)**:
  - `ENG-101`: Generated `data/historical/coastal-cyclone-hist-01.json`, `data/scenarios/flash-flood-sim-02.json`, generator script `data/generate_scenarios.py`, and authored `data/PROVENANCE.md`.
  - `ENG-102`: Implemented `DeterministicHazardEngine` (`ENG-01`) with deterministic arrival, severity scaling, `UNKNOWN_HAZARD` fail-closed handling, and sensitive `EngineCalculationReceipt` hashing.
  - `ENG-103`: Implemented time-aware `DeterministicRoutingEngine` (`ENG-02`) using NetworkX `MultiDiGraph` with directed edges, parallel segment resolution, segment closure schedule verification, and deterministic tie-breaking.
  - `ENG-104`: Implemented `DeterministicTTSEngine` (`ENG-03`) with exact margin calculation, contractual classifications, and strict route-shelter alignment.
  - `ENG-105`: Implemented `DeterministicShelterEngine` (`ENG-04`) with global Min-Cost Maximum-Flow optimization, strict rejection of unreachable shelters, and `EngineAdapter` in `backend/app/engine_adapters/`.
  - Tested with 23 engine-specific tests covering global optimization counterexample, unreachable flooded bridge rejection, road closure during traversal, parallel segments, directed road restrictions, and digest sensitivity. All 28 repository tests passing.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `ENG-101` | Create curated datasets in `data/historical/` and `data/scenarios/` | `DONE` | 2026-11-30 | Generated 2 complete datasets + reproducible script + PROVENANCE.md |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) | `DONE` | 2026-11-30 | Deterministic `time_to_impact_minutes` + receipt + UNKNOWN_HAZARD fail-closed |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) | `DONE` | 2026-11-30 | Time-aware MultiDiGraph routing with closure timing and directed edges |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) | `DONE` | 2026-11-30 | Exact Time-to-Safety formula + route-shelter alignment |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` | `DONE` | 2026-11-30 | Global min-cost max-flow optimization + zero unreachable fallback + EngineAdapter |
| `ENG-401` | Deterministic repeatability & edge-case benchmark suite | `DONE` | 2026-11-30 | 23 engine tests + 28 cross-track tests passing |

---

## Session Updates

### 2026-11-30 — Phase B1-B4: Computational Engine Correction & Hardening (Developer B)
- **Fix P0 Unreachable Shelter Allocation**: Removed arbitrary shelter fallbacks in `DeterministicShelterEngine`. Disconnected zones (e.g. flooded island) receive 0 assigned population and remain unresolved.
- **Fix P0 Dataset Provenance**: Replaced unsupported "Verified Meteorological Archive" claims with calibrated synthetic simulation classifications. Authored `data/PROVENANCE.md`.
- **Fix P0 Time-Aware Routing**: Upgraded `DeterministicRoutingEngine` to NetworkX `MultiDiGraph`. Enforced directed road topology, parallel segment resolution, and segment closure schedules ($t_{\text{exit}} \le T_{\text{close}}$).
- **Fix P1 Global Shelter Optimization**: Formulated globally optimal Min-Cost Max-Flow allocator. Verified against two-zone two-shelter counterexample where greedy allocates 100 but global optimization evacuates 200.
- **Route & Shelter Alignment**: Updated `DeterministicTTSEngine` to align recommended route with actual assigned shelter.
- **Receipt Integrity**: Canonical digests now incorporate all material inputs (road directions, capacities, status, closure times, solver parameters).
- **Test Verification**: 23 engine tests passing; 28/28 cross-track tests green; `validate_foundation.py` clean.
- Ready for Phase 02 integration with Developer A (`INT-201`) and Developer C (`PRD-201`).
