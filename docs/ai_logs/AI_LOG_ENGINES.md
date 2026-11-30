# AI-ASSISTED DEVELOPMENT LOG — Engines Track

> **Governance Rule**: Every Antigravity AI session working on `dev/engines` must append an accurate entry recording tasks, files changed, actual test outputs, and determinism checks verified. Never fabricate test results or benchmarks.

---

## Log Entries

### 2026-11-30 — Phase B1-B4: Computational Engine Correction & Hardening (Developer B)
- **Task IDs**: `ENG-101`, `ENG-102`, `ENG-103`, `ENG-104`, `ENG-105`, `ENG-401`
- **Scope & Findings Resolved**:
  - **Fix P0 Unreachable Shelter Allocation (`ENG-105`)**: Removed fallback shelter assignment logic. Isolated zones with blocked corridors (e.g. flooded island bridge) receive 0 assigned population and remain unresolved.
  - **Fix P0 Dataset Provenance (`ENG-101`)**: Stripped unverified archive claims from `data/generate_scenarios.py`. Reclassified scenarios as calibrated synthetic benchmarks (`DataProvenance.SIMULATED`). Authored `data/PROVENANCE.md` detailing methodology, limitations, and CC0 licensing.
  - **Fix P0 Time-Aware Routing (`ENG-103`)**: Replaced undirected graph with NetworkX `MultiDiGraph`. Enforced directed road topology, parallel corridor resolution, segment closure timing ($t_{\text{exit}} \le T_{\text{close}}$), and fail-closed handling for unknown road statuses.
  - **Fix P1 Global Shelter Optimization (`ENG-105`)**: Replaced greedy allocation with Minimum-Cost Maximum-Flow formulation. Formally proved on 2-zone, 2-shelter counterexample that global optimization allocates 200 evacuees where greedy achieves only 100.
  - **Route & Shelter Alignment (`ENG-104`)**: Aligned `DeterministicTTSEngine` recommended route strictly with actual assigned shelter from `ENG-105`.
  - **Calculation Receipt Sensitivity**: Extended digests across all engines to hash every material input (road capacities, status, closure times, solver parameters).
  - **Missing Data Handling (`ENG-102`)**: Zones without sensor signals are classified `UNKNOWN_HAZARD` with immediate fail-closed evaluation.
- **Verification & Test Evidence**:
  - `python scripts/validate_foundation.py`: PASSED (33 files, 9 JSON schemas, 8 API fixtures verified).
  - `pytest engines/tests/ -v`: 23 passed in 0.74s.
  - `pytest backend/tests/ engines/tests/ -v`: 28 passed in 0.59s.

### 2026-11-30 — Prompt 03: Computational Integration Hardening, Livestock Engine & Benchmark Suite
- **Task IDs**: `ENG-103`, `ENG-105`, `ENG-05`, `ENG-401`
- **Scope & Additions Implemented**:
  - **Time-Dependent Earliest-Arrival Dijkstra (`ENG-103`)**: Re-engineered `DeterministicRoutingEngine._find_time_feasible_path()` with dynamic edge relaxation incorporating congestion-adjusted segment transit ($t_{\text{exit}} + \text{safety\_buffer} \le T_{\text{close}}$). If the shortest route closes during travel, relaxation prunes it and finds the longer open detour. Parallel road segments between same nodes are independently evaluated.
  - **Pre-Allocation Hazard Deadline Filtering (`ENG-105`)**: In `DeterministicShelterEngine`, routes where evacuation duration exceeds the hazard arrival time ($T_{\text{TTS}} > T_{\text{impact}}$) receive 0 capacity in the flow network.
  - **Strict Multi-Shelter Conservation Identity**: Handled multiple shelter splits for single zones and preserved isolated zones with explicit 0 assigned population and total overflow records.
  - **Livestock Evacuation Engine (`ENG-05`)**: Created `DeterministicLivestockEngine` in `engines/tts_engines/livestock_engine.py` with animal-compatible road filtering (gradient, width) and sanctuary holding. Guarantees human evacuation corridors strictly take precedence.
  - **Quantitative Benchmark Suite (B6)**: Built `engines/tests/test_benchmarks.py` comparing conventional baseline against Time-to-Safety V3.0. Confirmed 0 trapped individuals under V3.0 vs trapped individuals under baseline.
  - **12 Mandatory Regression Tests**: Implemented `engines/tests/test_regression_prompt03.py` verifying all 12 architectural invariants.
- **Files Modified / Created**:
  - `engines/tts_engines/routing_engine.py`
  - `engines/tts_engines/shelter_engine.py`
  - `engines/tts_engines/livestock_engine.py` (new)
  - `engines/tts_engines/__init__.py`
  - `backend/app/engine_adapters/port.py`
  - `backend/app/engine_adapters/adapter.py`
  - `engines/tests/test_benchmarks.py` (new)
  - `engines/tests/test_regression_prompt03.py` (new)
  - `engines/tests/test_livestock_engine.py` (new)
  - `docs/progress/PROGRESS_ENGINES.md`
  - `docs/handoffs/HANDOFF_ENGINES.md`
  - `docs/ai_logs/AI_LOG_ENGINES.md`
- **Verification & Test Evidence**:
  - `py -3.13 scripts/validate_foundation.py`: PASSED (33 files, 9 schemas, 8 fixtures).
  - `pytest engines/tests/ -v`: 38 passed in 0.56s.
  - `pytest backend/tests/ -v`: 5 passed in 0.17s.
  - Total tests passing: 43/43.
