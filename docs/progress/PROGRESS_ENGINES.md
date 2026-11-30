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

- **Phase 00**: Foundation contracts, engine protocols, adapter ports, schemas, and fixtures merged to `main`.
- **Phase 01 Complete & Hardened (`ENG-101`, `ENG-102`, `ENG-103`, `ENG-104`, `ENG-105`, `ENG-401`)**:
  - `ENG-101`: Generated `data/historical/coastal-cyclone-hist-01.json`, `data/scenarios/flash-flood-sim-02.json`, generator script `data/generate_scenarios.py`, and authored `data/PROVENANCE.md`.
  - `ENG-102`: Implemented `DeterministicHazardEngine` (`ENG-01`) with deterministic arrival, severity scaling, `UNKNOWN_HAZARD` fail-closed handling, and sensitive `EngineCalculationReceipt` hashing.
  - `ENG-103`: Implemented Time-Dependent Earliest-Arrival Routing on `nx.MultiDiGraph` with dynamic closure pruning during edge relaxation ($t_{\text{exit}} + \text{buffer} \le T_{\text{close}}$), directed traversal, and parallel corridor selection. Double congestion multiplication removed: exact transit time is $T_{\text{transit}} = t_{\text{curr}} - T_{\text{depart}}$. Raw closure digests and conservative ceil transit rounding.
  - `ENG-104`: Implemented `DeterministicTTSEngine` (`ENG-03`) with exact margin calculation, route precedence preserving viable detour routes over blocked diagnostic routes, and split-zone conservative maximum transit time selection.
  - `ENG-105`: Implemented `DeterministicShelterEngine` (`ENG-04`) with global Min-Cost Maximum-Flow optimization, pre-allocation hazard deadline filtering ($T_{\text{TTS}} \le T_{\text{impact}}$), fail-closed handling for missing/empty/None hazard signals, and exact population conservation.
  - `EngineAdapter`: Exposes `run_hazard_engine`, `run_routing_engine`, `run_tts_engine`, and `run_shelter_engine` with `hazard_impacts`, `segment_closure_times`, and `safety_buffer_minutes`.
  - `Livestock Module`: Restricted to experimental fail-closed mode (`engines/tts_engines/livestock_engine.py`) without canonical engine registration or imaginary resources.
  - `B6 Benchmark Suite`: Implemented unbiased objective evaluator (`evaluate_allocation_plan`) calculating actual feasible allocations, unresolved populations, road closure violations, hazard deadline violations, and shelter capacity violations. Tested against synthetic coastal cyclone scenario with sub-100ms latency.
  - Tested with 48 engine-specific tests and 5 backend tests. 100% passing.

---

## Task Checklist

| Task ID | Title | Status | Last Test Run | Notes |
|---|---|---|---|---|
| `ENG-101` | Create curated datasets in `data/historical/` and `data/scenarios/` | `DONE` | 2026-11-30 | Generated 2 complete datasets + reproducible script + PROVENANCE.md |
| `ENG-102` | Implement `ENG-01` (`hazard_engine`) | `DONE` | 2026-11-30 | Deterministic `time_to_impact_minutes` + receipt + UNKNOWN_HAZARD fail-closed |
| `ENG-103` | Implement `ENG-02` (`routing_engine`) | `DONE` | 2026-11-30 | Time-Dependent Earliest-Arrival Dijkstra on MultiDiGraph; single congestion formulation |
| `ENG-104` | Implement `ENG-03` (`tts_engine`) | `DONE` | 2026-11-30 | Exact Time-to-Safety formula + route-shelter alignment |
| `ENG-105` | Implement `ENG-04` (`shelter_engine`) & `EngineAdapterPort` | `DONE` | 2026-11-30 | Min-cost max-flow optimization + hazard deadline pre-filter + fail-closed missing signals |
| `ENG-EXP` | Experimental livestock module | `DONE` | 2026-11-30 | Restricted to experimental fail-closed without inventing fake roads/shelters |
| `ENG-401` | Benchmark comparison suite & integrated regression tests | `DONE` | 2026-11-30 | 43 engine tests + 5 backend tests passing |

---

## Session Updates

### 2026-12-01 — Generalization Audit Acceptance (`unseen-river-delta-05`)
- Committed `engines/tests/test_scenario_generalization_audit.py` and exported canonical `data/scenarios/unseen-river-delta-05.json`, `data/scenarios/unseen-river-delta-05-hazard-feed.json`, `data/geospatial/unseen-river-delta-05-geo.json`, `data/geospatial/unseen-river-delta-05.geojson`, and `data/unseen_river_delta_05_audit_results.json`.
- Verified 22,500 feasible evacuated / 2,500 unresolved (`ZONE-ECHO` isolated) / 0 violations on both `dev/engines` and `rc/v3.0-integrated` (`202d8f0`) without modifying engine algorithms or existing benchmark files.
- Logged `HO-ENG-012` for Developer A & C to load `data/scenarios/*-hazard-feed.json` dynamically.

### 2026-11-30 — `HO-PRD-011` Geospatial Enhancement (`coastal-cyclone-demo-v3`)
- Upgraded `engines/tts_engines/geospatial.py` with `ZoneTerritorialPolygon`, `ContextualFeature` (`routable=False`, `is_synthetic=True`), and `overlay_to_geojson_feature_collection()`.
- Enhanced `data/geospatial/coastal-cyclone-demo-v3-geo.json` and exported offline `data/geospatial/coastal-cyclone-demo-v3.geojson` (3 closed zone polygons, 6 12-pt operational polylines, 4 terrain contours, 2 river channels, 3 settlement cores, 3 non-routable contextual feeder roads).
- Verified zero changes to engine travel times, capacities, hazard horizons, or `hackathon_demo_results.json`.

### 2026-11-30 — Final Prototype Sprint: Hackathon Demo Scenario (`coastal-cyclone-demo-v3`)
1. **Demo Dataset & Geospatial Overlay (`data/scenarios/coastal-cyclone-demo-v3.json`, `data/geospatial/coastal-cyclone-demo-v3-geo.json`)**:
   - 3 zones (`ZONE-COASTAL-01` 4,500, `ZONE-INLAND-02` 6,200, `ZONE-ESTUARY-03` 1,800; 12,500 total), 6 directed road segments through `NODE-JCT-1`, and 2 capacity-constrained shelters (`SHLT-HIGH-GROUND-01` 8,000, `SHLT-UNIVERSITY-HUB-02` 4,500).
   - Verified 1:1 synthetic node coordinates, LineString geometries, and simulated zone-impact horizons.
2. **Before-vs-After & Baseline Comparison (`engines/tests/test_hackathon_demo_v3.py`, `data/hackathon_demo_results.json`)**:
   - **Before sudden closure**: 12,500 / 12,500 feasible evacuated (`0` unresolved, `0` violations).
   - **After sudden closure (`SEG-DIRECT-ESCAPE-4` @ 180m + `SEG-ESTUARY-BRIDGE-5` blocked)**:
     - **Time-to-Safety V3.0**: `ZONE-INLAND-02` reroutes via `SEG-LOWER-CAUSEWAY-3 -> SEG-MAIN-HIGHWAY-2` (`144.4m` transit, `229.4m` TTS, `+30.6m` margin); `ZONE-ESTUARY-03` (`1,800`) preserved as `unassigned_overflow=1800` & `SHELTER_IN_PLACE_REQUIRED`; 10,700 feasible evacuated, `0` violations.
     - **Conventional Baseline**: 4,500 feasible evacuated, 8,000 unresolved (`6,200` road closure violations).
   - Logged `HO-ENG-011` for Developer A scenario catalog integration.

### 2026-11-30 — Functional Stabilization (B1–B7)
1. **B1 — Mathematical Honesty & TTS Consolidation (`engines/tts_engines/diagnostics.py`, `tts_engine.py`, `adapter.py`)**:
   - Consolidated `DeterministicTTSEngine.compute_tts_margins()` directly onto `e87ca57`'s canonical nullable `ZoneTimeToSafetyResult` (`transit_minutes`, `time_to_safety_minutes`, `safety_margin_minutes`, `evacuation_feasible`, `preparation_estimate_minutes`) and retired `HonestZoneTTSResult` so only one authoritative timing representation exists.
   - Distinguished timing availability from negative safety margins (`CRITICAL_DEFICIT` / severe deficit with open route preserves timing, while unviable/missing-hazard zones fail closed with `None` timings and `evacuation_feasible=False`).
   - Updated `HO-ENG-007` to `RESOLVED` (verified `123 passed` integrated on `e87ca57` + `dev/engines`).
2. **B2 — Route & Allocation Feasibility Explanations (`diagnostics.py`, `routing_engine.py`, `shelter_engine.py`, `tts_engine.py`)**:
   - Added `InfeasibilityReasonCode` (`PHYSICAL_DISCONNECTION`, `BLOCKED_OR_FLOODED_ROAD`, `ROAD_CLOSURE_DEADLINE`, `EXCESSIVE_TRAVEL_TIME`, `HAZARD_ARRIVAL_DEADLINE`, `SHELTER_CAPACITY_EXHAUSTED`, `MISSING_REQUIRED_DATA`) and `FeasibilityExplanation` tagged with `calculation_ref`.
3. **B3 & B4 — Synthetic Geospatial Topology & Hazard Timeline (`geospatial.py`, `data/geospatial/`)**:
   - Published `data/geospatial/coastal-cyclone-hist-01-geo.json` (adding `NODE-JCT-1` coordinates and full segment LineStrings) and `data/geospatial/flash-flood-sim-02-geo.json` (`NODE-JCT-CENTRAL`), validated 1:1 via `load_and_validate_geospatial_overlay()`.
   - Included simulated zone-impact arrival horizons (`validated_inundation_model: false`, `SIMULATED_ZONE_IMPACT_HORIZON`) without fabricated flood polygons.
4. **B5 & B6 — Livestock Audit & Household Feasibility Proposals**:
   - Audited `livestock_engine.py` (kept disabled/experimental) and logged `HO-ENG-009` scoped proposal.
   - Published synthetic household sample `data/scenarios/coastal-cyclone-households-sample.json` (`PROTOTYPE_PROPOSAL`) and logged `HO-ENG-010`.
5. **B7 — Regression & Benchmark Verification**:
   - Added `engines/tests/test_stabilization_b1_b4.py` and re-verified `test_benchmarks.py`, `ruff`, `mypy`, and `validate_foundation.py`.

### 2026-11-30 — Prompt 06: Final Computational Acceptance and Release Handoff
1. **Corrected Benchmark Scenario & Independent Evaluator (`ENG-401`)**:
   - Replaced non-existent `SEG-COAST-01` with actual scenario segment `SEG-DIRECT-ESCAPE-4` in `coastal-cyclone-hist-01.json` and added `validate_closure_schedule()`.
   - Upgraded `evaluate_allocation_plan()` to independently verify route origin, segment connectivity, road direction, destination node, road status, congestion-adjusted traversal, closure deadlines, hazard arrival deadlines, shelter capacities, and per-zone population conservation.
   - Exported actual measured benchmark results to `data/benchmark_results.json` for `coastal-cyclone-hist-01` (V3.0: 10,700/10,700 feasible, 0 violations, 1.782ms initial / 0.569ms replanning vs Baseline: 4,500 feasible, 6,200 road closure violations) and `flash-flood-sim-02` (5,200 feasible, 3,100 unresolved isolated island, 0 violations).
2. **Final Mathematical Edge Cases (`ENG-105`)**:
   - `UNKNOWN_HAZARD` / `UNKNOWN` hazard impacts are explicitly rejected even with non-zero arrival times.
   - Empty shelter list (`shelters=[]`) preserves full unresolved population with `shelter_id="NONE"` instead of returning `[]`.
   - Verified cross-process determinism across separate Python subprocesses with distinct `PYTHONHASHSEED`.
3. **Quality Checks & Integrated Acceptance**:
   - `ruff check engines backend/app/engine_adapters`: exit 0 (0 errors).
   - `mypy engines/tts_engines backend/app/engine_adapters`: exit 0 (0 issues in 10 source files).
   - `pytest engines/tests/ -v`: 52 passed in 3.21s.
   - `validate_foundation.py` & `compileall`: exit 0.
   - Verified integrated against `rc/v3.0-integrated` (`418cc9e`): 110/110 tests passed + live `CHIEFCoordinator(EngineAdapter())` acceptance across feasible evacuation, dynamic closure, insufficient capacity, disconnected island, and `SafetyVerifier` rejection.

### 2026-11-30 — Prompt 05: Release Candidate Hardening & Final Mathematical Verification
1. **Eliminate Missing-Hazard Bypass (`ENG-105`)**:
   - `DeterministicShelterEngine.allocate_shelters()` strictly fails closed (0 allocated, 100% unresolved overflow) when `hazard_impacts` is `None`, empty, or missing per-zone impact results. Standalone diagnostic allocation without verified hazard deadlines is prohibited from publishing positive allocations.
2. **Correct Final TTS Route Selection Precedence (`ENG-104`)**:
   - When multiple routes exist to the same destination shelter (e.g. a blocked primary and a viable detour), `DeterministicTTSEngine` guarantees that viable routes (`is_available=True`) are never shadowed or overwritten by blocked diagnostic routes.
3. **Split-Zone Conservative Transit Time (`ENG-104`)**:
   - When zone population is distributed across multiple shelters, the TTS engine selects the conservative maximum transit duration across assigned shelters, guaranteeing safety compliance across the entire zone population.
4. **Digest Precision & Conservative Transit Rounding (`ENG-103`)**:
   - Removed lossy rounding (`round(float(v), 2)`) in closure timestamp digest hashing. Transit durations apply conservative ceil rounding to 0.1 min precision.
5. **Benchmark Verification (`ENG-401`)**:
   - Restored and verified `run_time_to_safety_v3` test harness and synthetic scenario benchmark in `engines/tests/test_benchmarks.py`. All 48 engine tests pass with 0 road closure violations, 0 deadline violations, and sub-100ms execution latency.

### 2026-11-30 — Prompt 04: Final Computational Corrections & Integration Hardening
1. **Fix Double Congestion (`ENG-103`)**:
   - In `DeterministicRoutingEngine._find_time_feasible_path()`, removed duplicate congestion ratio multiplication at arrival. Transit time is strictly $t_{\text{arrival}} - t_{\text{departure}}$.
   - Aligned diagnostic search `_diagnose_infeasible_path()` with identical congestion timing.
   - Added exact known-answer regression test (`test_exact_congestion_adjusted_duration`): road base 20m, pop 3000, cap 1000 yields congestion ratio 2.0 and exact transit time 40.0m.
2. **Hazard-Aware Shelter Integration (`ENG-105`, `EngineAdapterPort`)**:
   - Updated `ShelterEngineProtocol` and `EngineAdapterPort.run_shelter_engine` to accept `hazard_impacts: list[HazardImpactResult] | None = None` and `safety_buffer_minutes: float = 10.0`.
   - Missing or unknown hazard information fails closed: zones missing from hazard signals receive 0 positive allocation.
3. **Population Conservation Identity**:
   - Verified that every zone strictly satisfies: $\text{Total assigned} + \text{Total unresolved overflow} = \text{Original population}$.
   - Disconnected and deadline-exceeded populations are preserved as explicit unresolved records.
4. **Receipt Audit**:
   - `DeterministicShelterEngine` digest incorporates mobilization and clearance durations, hazard deadlines, safety buffer, and all capacity inputs.
5. **Livestock Restriction**:
   - Restricted `DeterministicLivestockEngine` to experimental fail-closed behavior. Fails closed to `UNRESOLVED_OVERFLOW` when animal width/gradient or designated livestock facility is missing.
6. **Objective Benchmark Evaluator**:
   - Built `evaluate_allocation_plan` in `engines/tests/test_benchmarks.py`. Evaluates both baseline and Time-to-Safety V3.0 under identical physical and temporal rules.
7. **Verification**:
   - Foundation validation: PASSED (33 files, 9 schemas, 8 fixtures).
   - `pytest engines/tests/ -v`: 43 passed in 0.61s.
   - `pytest backend/tests/ -v`: 5 passed in 0.19s.
