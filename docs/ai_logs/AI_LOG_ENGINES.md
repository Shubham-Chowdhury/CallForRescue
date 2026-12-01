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

### 2026-11-30 — Prompt 05: Release Candidate Hardening & Final Mathematical Verification
- **Task IDs**: `ENG-103`, `ENG-104`, `ENG-105`, `ENG-401`
- **Scope & Refinements Implemented**:
  - **Eliminate Missing-Hazard Bypass (`ENG-105`)**: Modified `DeterministicShelterEngine.allocate_shelters()` to require validated hazard impacts. If `hazard_impacts` is `None`, empty, or missing a zone, positive allocation is strictly 0 and the population remains in `unassigned_overflow`. Added tests for omitted argument, `None`, empty list `[]`, and per-zone missing signals.
  - **Correct TTS Route Selection Precedence (`ENG-104`)**: Fixed route assessment mapping in `DeterministicTTSEngine.compute_tts_margins()` so that feasible detour routes (`is_available=True`) are preserved over blocked diagnostic routes sharing the same destination. Added regression test `test_tts_engine_does_not_overwrite_feasible_route_with_blocked_diagnostic_route`.
  - **Split-Zone Conservative Transit Time (`ENG-104`)**: When a zone's population is split across multiple shelters, the TTS calculation evaluates routes to all assigned shelters and selects the conservative maximum transit duration (`max(transit_minutes)`). Added regression test `test_split_zone_allocation_conservative_transit_selection`.
  - **Digest Precision & Conservative Transit Rounding (`ENG-103`)**: In `DeterministicRoutingEngine.compute_routes()`, replaced `round(float(v), 2)` in closure digest generation with exact float representation to prevent hash collisions near boundaries. Applied conservative ceil rounding (`math.ceil(total_transit_min * 10.0) / 10.0`) to reported transit duration.
  - **Benchmark Harness & Synthetic Scenarios (`ENG-401`)**: Verified `run_time_to_safety_v3` harness in `engines/tests/test_benchmarks.py` using `evaluate_allocation_plan`. Confirmed 0 road closure violations, 0 hazard deadline violations, and 0 capacity violations on `coastal-cyclone-hist-01.json` with execution latency under 100ms.
  - **Clean Static Checks**: `compileall` clean with code 0 across all engine and adapter modules.
- **Files Modified**:
  - `engines/tts_engines/routing_engine.py`
  - `engines/tts_engines/shelter_engine.py`
  - `engines/tts_engines/tts_engine.py`
  - `engines/tests/test_benchmarks.py`
  - `engines/tests/test_shelter_engine.py`
  - `engines/tests/test_regression_prompt03.py`
  - `engines/tests/test_regression_prompt04.py`
  - `docs/progress/PROGRESS_ENGINES.md`
  - `docs/handoffs/HANDOFF_ENGINES.md`
  - `docs/ai_logs/AI_LOG_ENGINES.md`
- **Verification & Test Evidence**:
  - `py -3.13 scripts/validate_foundation.py`: PASSED (33 files, 9 JSON schemas, 8 API fixtures).
  - `py -3.13 -m pytest engines/tests/ -v`: 48 passed in 0.60s.
  - `py -3.13 -m pytest backend/tests/ -v`: 5 passed in 0.18s.
  - `py -3.13 -m compileall engines backend/app/engine_adapters`: PASSED (0 errors).
  - Total repository tests: 53/53 passing.

### 2026-11-30 — Prompt 06: Final Computational Acceptance & Release Handoff
- **Task IDs**: `ENG-101`..`ENG-105`, `ENG-401` (B1–B6 Final Acceptance)
- **Scope & Refinements Implemented**:
  - **Benchmark Scenario & Independent Evaluator (`ENG-401`)**: Replaced non-existent `SEG-COAST-01` with `SEG-DIRECT-ESCAPE-4` in `coastal-cyclone-hist-01.json`; added `validate_closure_schedule()`. Upgraded `evaluate_allocation_plan()` to independently verify origin, connectivity, direction, destination, road status, congestion-adjusted traversal, closure & hazard deadlines, capacity, and population conservation. Exported `data/benchmark_results.json`.
  - **Final Edge Cases (`ENG-105`)**: Excluded `UNKNOWN_HAZARD`/`UNKNOWN` from verified hazard impacts in `DeterministicShelterEngine`; preserved unresolved population when `shelters=[]`; added cross-process determinism subprocess test.
  - **Quality & Static Typing**: Resolved all Ruff lints (0 errors) and Mypy typing issues (0 issues across 10 source files).
  - **Integrated Acceptance (`rc/v3.0-integrated` @ `418cc9e`)**: Verified 110/110 integrated tests (`backend/tests` + `engines/tests`) and 5/5 live `CHIEFCoordinator(EngineAdapter())` scenarios without test doubles.
- **Verification & Test Evidence**:
  - `py -3.13 -m ruff check engines backend/app/engine_adapters`: exit 0 (`All checks passed!`).
  - `py -3.13 -m mypy engines/tts_engines backend/app/engine_adapters`: exit 0 (`Success: no issues found in 10 source files`).
  - `py -3.13 -m pytest engines/tests/ -v`: exit 0 (`52 passed in 3.21s`).
  - `py -3.13 scripts/validate_foundation.py`: exit 0 (`33 files, 9 JSON schemas, 8 API fixtures verified`).
  - `py -3.13 -m compileall -q engines backend/app/engine_adapters`: exit 0.
  - Integrated RC (`418cc9e` + `dev/engines`): `110 passed in 6.79s` + `ALL_5_INTEGRATED_ACCEPTANCE_PASSED`.

### 2026-11-30 — Functional Stabilization (B1–B7)
- **Task IDs**: `B1`–`B7` (Functional Stabilization)
- **Scope Implemented**:
  - `engines/tts_engines/diagnostics.py`: `InfeasibilityReasonCode`, `FeasibilityExplanation`, `HonestZoneTTSResult`.
  - `engines/tts_engines/tts_engine.py`: `compute_tts_honest()`, `_classify_blocked_entries()`, `last_honest_results`, `last_explanations`.
  - `engines/tts_engines/routing_engine.py` & `shelter_engine.py`: `last_explanations` distinguishing all 7 infeasibility reason codes with `calculation_ref`.
  - `engines/tts_engines/geospatial.py` & `data/geospatial/{coastal-cyclone-hist-01-geo,flash-flood-sim-02-geo}.json`: complete synthetic node coordinates (`NODE-JCT-1`, `NODE-JCT-CENTRAL`), road LineStrings, shelter coordinates, and simulated zone-impact horizons (`validated_inundation_model: false`).
  - `data/scenarios/coastal-cyclone-households-sample.json`: synthetic household sample (`PROTOTYPE_PROPOSAL`) for B6.
  - `engines/tests/test_stabilization_b1_b4.py`: 5 stabilization regression tests covering unavailable routes, missing hazards, disconnected zones, insufficient capacity, closure/hazard deadlines, and geospatial overlays.

### 2026-11-30 — Canonical Nullable Contract Consolidation (`e87ca57`)
- **Scope**: Retired `HonestZoneTTSResult` and `compute_tts_honest()`; consolidated `DeterministicTTSEngine.compute_tts_margins()` directly onto `e87ca57`'s canonical `ZoneTimeToSafetyResult` while preserving `FeasibilityExplanation` (`last_explanations`) and live hazard timeline sync (`sync_hazard_timeline_with_impacts`).
- **Verification**:
  - `py -3.13 -m ruff check contracts scripts engines backend`: exit 0 (`All checks passed!`).
  - `py -3.13 -m mypy engines/tts_engines backend/app/engine_adapters`: exit 0 (`Success: no issues found in 12 source files`).
  - `py -3.13 scripts/validate_foundation.py`: exit 0 (`33 files, 9 JSON schemas, 8 API fixtures verified`).
  - `py -3.13 -m pytest engines/tests backend/tests -q`: exit 0 (`62 passed in 3.79s`).
  - Integrated `origin/rc/v3.0-integrated` (`e87ca57`) + `dev/engines`: `123 passed in 10.75s`.

### 2026-11-30 — Final Prototype Sprint (`coastal-cyclone-demo-v3`)
- **Deliverables**: `data/scenarios/coastal-cyclone-demo-v3.json`, `data/geospatial/coastal-cyclone-demo-v3-geo.json`, `engines/tests/test_hackathon_demo_v3.py`, `data/hackathon_demo_results.json`.
- **Verification**:
  - `py -3.13 -m ruff check contracts scripts engines backend`: exit 0.
  - `py -3.13 -m mypy engines/tts_engines backend/app/engine_adapters`: exit 0 (`12 source files`).
  - `py -3.13 scripts/validate_foundation.py`: exit 0 (`33 files, 9 JSON schemas, 8 API fixtures`).
  - `py -3.13 -m pytest engines/tests backend/tests -q`: exit 0 (`63 passed in 3.22s`).

### 2026-11-30 — `HO-PRD-011` Geospatial Enhancement
- **Deliverables**: `engines/tts_engines/geospatial.py`, `data/geospatial/coastal-cyclone-demo-v3-geo.json`, `data/geospatial/coastal-cyclone-demo-v3.geojson`, `engines/tests/test_hackathon_demo_v3.py`.
- **Verification**: All 3 zone polygons, 6 12-pt operational segments, 12 non-routable context features, and offline GeoJSON FeatureCollection validated with zero changes to engine calculation outputs.

### 2026-12-01 — Generalization Audit Acceptance (`unseen-river-delta-05`)
- **Deliverables**: `engines/tests/test_scenario_generalization_audit.py`, `data/scenarios/unseen-river-delta-05.json`, `data/scenarios/unseen-river-delta-05-hazard-feed.json`, `data/geospatial/unseen-river-delta-05-geo.json`, `data/geospatial/unseen-river-delta-05.geojson`, `data/unseen_river_delta_05_audit_results.json`.
- **Verification**: RC `202d8f0` (`1 passed in 1.24s`), `dev/engines` full suite + `ruff` + `mypy` + `validate_foundation.py` all exit 0 with zero changes to `engines/tts_engines/`, `benchmark_results.json`, or `hackathon_demo_results.json`.
