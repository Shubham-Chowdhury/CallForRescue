# PROGRESS — Engines Track (`dev/engines`)

**Track Owner**: Engines Developer (Developer B)  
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
  - `ENG-103`: Implemented Time-Dependent Earliest-Arrival Routing on `nx.MultiDiGraph` with dynamic closure pruning during edge relaxation ($t_{\text{exit}} + \text{buffer} \le T_{\text{close}}$), directed traversal, and parallel corridor selection.
  - `ENG-104`: Implemented `DeterministicTTSEngine` (`ENG-03`) with exact margin calculation, contractual classifications, and strict route-shelter alignment.
  - `ENG-105`: Implemented `DeterministicShelterEngine` (`ENG-04`) with global Min-Cost Maximum-Flow optimization, pre-allocation hazard deadline filtering ($T_{\text{TTS}} \le T_{\text{impact}}$), zero unreachable fallback, and exact population conservation.
  - `ENG-05`: Implemented `DeterministicLivestockEngine` in `engines/tts_engines/livestock_engine.py` for animal-compatible evacuation corridors and high-ground holding without competing with human traffic (human priority order = 1, livestock = 2).
  - `B6 Benchmark Suite`: Implemented quantitative side-by-side benchmark comparing Time-to-Safety V3.0 against conventional baseline (static shortest path + greedy nearest shelter). Proves 0% stranded population vs positive stranded population under temporal closures.
  - Tested with 38 engine-specific tests and 5 backend tests. 100% passing.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `ENG-101` | Create curated datasets in `data/historical/` and `data/scenarios/` | `DONE` | 2026-11-30 | Generated 2 complete datasets + reproducible script + PROVENANCE.md |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) | `DONE` | 2026-11-30 | Deterministic `time_to_impact_minutes` + receipt + UNKNOWN_HAZARD fail-closed |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) | `DONE` | 2026-11-30 | Time-Dependent Earliest-Arrival Dijkstra on MultiDiGraph with dynamic closure pruning |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) | `DONE` | 2026-11-30 | Exact Time-to-Safety formula + route-shelter alignment |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` | `DONE` | 2026-11-30 | Min-cost max-flow optimization + hazard deadline pre-filter + zero unreachable fallback |
| `ENG-05` | Implement `ENG-05` (`livestock_engine`) | `DONE` | 2026-11-30 | Animal-compatible route filtering, high-ground holding, strict human priority |
| `ENG-401` | Benchmark comparison suite & 12 regression tests | `DONE` | 2026-11-30 | 38 engine tests + 5 backend tests passing |

---

## Session Updates

### 2026-11-30 — Prompt 03: Computational Integration Hardening, Livestock Engine & Benchmark Suite
1. **Time-Dependent Earliest-Arrival Dijkstra**:
   - Upgraded `DeterministicRoutingEngine._find_time_feasible_path()` to incorporate congestion-adjusted traversal time into priority queue relaxation.
   - Evaluated dynamic road closure schedules ($t_{\text{exit}} + \text{buffer} \le T_{\text{close}}$) during edge expansion.
   - Preserved alternative open routes when primary shortest corridor closes.
2. **EngineAdapterPort Schedule Forwarding**:
   - Confirmed `segment_closure_times` and `safety_buffer_minutes` are forwarded cleanly to `_routing_engine.compute_routes`.
3. **Pre-Allocation Hazard Deadline Filtering**:
   - `DeterministicShelterEngine` checks $T_{\text{TTS}} \le T_{\text{impact}}$ before adding edges to min-cost max-flow graph. Candidate routes whose evacuation exceeds hazard arrival receive 0 capacity in the flow network.
4. **Multiple-Shelter Allocation Accounting & Isolated Preservation**:
   - Strict population conservation identity verified across single, multiple, and isolated zones ($\sum \text{assigned} + \text{unassigned\_overflow} = \text{total\_population}$).
   - Disconnected or blocked zones receive explicit records with 0 assigned population and full overflow.
5. **Livestock Evacuation & Shared Resources (`ENG-05`)**:
   - Implemented `DeterministicLivestockEngine` allocating herds to high-ground sanctuaries.
   - Prevents allocation on human-reserved evacuation corridors and enforces animal road compatibility.
6. **Quantitative Benchmark Suite (B6)**:
   - Built side-by-side comparison between conventional shortest-path / greedy nearest-shelter and Time-to-Safety V3.0.
   - Verified that Time-to-Safety V3.0 achieves 0 trapped citizens under dynamic closures while conventional methods trap populations on closing routes.
7. **Verification**:
   - Foundation validation: PASSED (33 files, 9 schemas, 8 fixtures).
   - 38/38 engine tests passing (`pytest engines/tests/ -v`).
   - 5/5 backend tests passing (`pytest backend/tests/ -v`).
