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
  - Time-Dependent Earliest-Arrival Dijkstra on `nx.MultiDiGraph`.
  - Shelter pre-allocation hazard deadline filter ($T_{\text{TTS}} \le T_{\text{impact}}$).
  - Multi-shelter allocation accounting and conservation identity.
  - 12 regression tests and initial benchmark comparison.
- **Verification & Test Evidence**:
  - `pytest engines/tests/ -v`: 38 passed in 0.56s.

### 2026-11-30 — Prompt 04: Final Computational Corrections & Integration Hardening
- **Task IDs**: `ENG-103`, `ENG-105`, `ENG-401`, `ENG-EXP`
- **Scope & Refinements Implemented**:
  - **Fix Double Congestion (`ENG-103`)**: Removed redundant post-search congestion multiplication. Total transit is strictly $t_{\text{arrival}} - t_{\text{departure}}$. Aligned diagnostic search congestion calculation identically.
  - **Hazard-Aware Shelter Integration (`ENG-105`, `EngineAdapterPort`, `EngineAdapter`)**: Added `hazard_impacts` and `safety_buffer_minutes` to `ShelterEngineProtocol`, `EngineAdapterPort.run_shelter_engine()`, and `EngineAdapter.run_shelter_engine()`. Zones missing from hazard signals fail closed to 0 positive allocation.
  - **Receipt Audit (`ENG-105`)**: Added zone mobilization and clearance times to canonical input digest in `DeterministicShelterEngine`.
  - **Restricted Livestock Module (`ENG-EXP`)**: Converted livestock engine to experimental fail-closed mode (`engines/tts_engines/livestock_engine.py`). Strictly produces `UNRESOLVED_OVERFLOW` when animal road attributes or designated holding facilities are not present. Excluded from canonical execution path.
  - **Objective Benchmark Evaluator**: Built `evaluate_allocation_plan()` in `engines/tests/test_benchmarks.py` measuring actual feasible population, unresolved population, closure violations, hazard deadline violations, and shelter capacity violations under identical assumptions.
  - **Precision Regression Suite**: Added `engines/tests/test_regression_prompt04.py` verifying exact congestion transit durations, closure boundary precision, adapter hazard forwarding, missing signal fail-closed behavior, and digest sensitivity.
- **Files Modified / Created**:
  - `engines/tts_engines/routing_engine.py`
  - `engines/tts_engines/shelter_engine.py`
  - `engines/tts_engines/interfaces.py`
  - `engines/tts_engines/livestock_engine.py`
  - `backend/app/engine_adapters/port.py`
  - `backend/app/engine_adapters/adapter.py`
  - `engines/tests/test_benchmarks.py`
  - `engines/tests/test_regression_prompt03.py`
  - `engines/tests/test_regression_prompt04.py` (new)
  - `engines/tests/test_livestock_engine.py`
  - `docs/progress/PROGRESS_ENGINES.md`
  - `docs/handoffs/HANDOFF_ENGINES.md`
  - `docs/ai_logs/AI_LOG_ENGINES.md`
- **Verification & Test Evidence**:
  - `py -3.13 scripts/validate_foundation.py`: PASSED (33 files, 9 JSON schemas, 8 API fixtures).
  - `pytest engines/tests/ -v`: 43 passed in 0.61s.
  - `pytest backend/tests/ -v`: 5 passed in 0.19s.
  - Total repository tests: 48/48 passing.
