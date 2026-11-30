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
- **Phase 01 Complete (`ENG-101`, `ENG-102`, `ENG-103`, `ENG-104`, `ENG-105`)**:
  - `ENG-101`: Generated `data/historical/coastal-cyclone-hist-01.json`, `data/scenarios/flash-flood-sim-02.json`, and generator script `data/generate_scenarios.py`.
  - `ENG-102`: Implemented `DeterministicHazardEngine` (`ENG-01`) with deterministic arrival, severity scaling, and `EngineCalculationReceipt`.
  - `ENG-103`: Implemented `DeterministicRoutingEngine` (`ENG-02`) using NetworkX with dynamic blockage filtering, fallback routing, and congestion factors.
  - `ENG-104`: Implemented `DeterministicTTSEngine` (`ENG-03`) with exact margin calculation and canonical status classifications.
  - `ENG-105`: Implemented `DeterministicShelterEngine` (`ENG-04`) with capacity-constrained allocation and `EngineAdapter` in `backend/app/engine_adapters/`.
  - Tested with 17 engine-specific tests covering edge cases (zero capacity, blocked roads, negative margins, disconnected graphs). All passing.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `ENG-101` | Create curated datasets in `data/historical/` and `data/scenarios/` | `DONE` | 2026-11-30 | Generated 2 complete datasets + reproducible script |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) | `DONE` | 2026-11-30 | Deterministic `time_to_impact_minutes` + receipt |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) | `DONE` | 2026-11-30 | NetworkX graph routing excluding closed/flooded edges |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) | `DONE` | 2026-11-30 | Exact Time-to-Safety formula + margin classification |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` | `DONE` | 2026-11-30 | Strict `assigned <= available` conservation + `EngineAdapter` |
| `ENG-401` | Deterministic repeatability & edge-case benchmark suite | `DONE` | 2026-11-30 | 17/17 tests passing across all edge cases |

---

## Session Updates

### 2026-11-30 — Phase 01 Engines Implementation (Developer B)
- Implemented `data/generate_scenarios.py` and populated `data/historical/coastal-cyclone-hist-01.json` and `data/scenarios/flash-flood-sim-02.json` (`ENG-101`).
- Implemented `DeterministicHazardEngine` (`ENG-102`) with deterministic arrival scaling and SHA-256 receipts.
- Implemented `DeterministicRoutingEngine` (`ENG-103`) with NetworkX shortest path, blockage avoidance, fallback selection, and congestion factoring.
- Implemented `DeterministicTTSEngine` (`ENG-104`) with mathematical margin classification (`SAFE_MARGIN`, `TIGHT_MARGIN`, `CRITICAL_DEFICIT`, `SHELTER_IN_PLACE_REQUIRED`).
- Implemented `DeterministicShelterEngine` (`ENG-105`) with vulnerability prioritization and strict capacity conservation.
- Implemented `EngineAdapter` in `backend/app/engine_adapters/adapter.py` satisfying `EngineAdapterPort`.
- Added unit and edge-case benchmark tests in `engines/tests/` (17 tests, 100% passing).
- Handoff `HO-INT-001` marked resolved for Developer A.
