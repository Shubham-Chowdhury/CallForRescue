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
  - `pytest engines/tests/ -v`: 23 passed in 0.74s (added 6 regression tests).
  - `pytest backend/tests/ engines/tests/ -v`: 28 passed in 0.59s.
