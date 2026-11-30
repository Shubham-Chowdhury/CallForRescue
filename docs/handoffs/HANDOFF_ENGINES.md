# HANDOFF REQUESTS — Engines Track (`dev/engines`)

> **How to use**: Log any request where **Engines** needs a change or deliverable from **Intelligence**, **Product**, or **Shared Contracts**, or inspect incoming requests targeted to Engines. Never modify another track's files directly.

---

## Outgoing Requests (Engines -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-ENG-001` | Intelligence (`dev/intelligence`) | Ensure `DIV-01` prediction provider snapshots map zone IDs consistently to `ScenarioDataset.zones` identifiers defined in `data/`. | `contracts/python/tts_contracts/scenarios.py` (`HazardFeedSnapshot`) | `P1-High` | `RESOLVED` (Aligned with `data/historical/coastal-cyclone-hist-01.json` and `data/scenarios/flash-flood-sim-02.json`). |
| `HO-ENG-002` | Intelligence / Product | Deliver Phase B1-B4 corrected computational engines: zero unreachable shelter allocation, global Min-Cost Max-Flow optimization, time-aware MultiDiGraph routing, route-shelter alignment, and data provenance docs (`data/PROVENANCE.md`). | `backend/app/engine_adapters/port.py` (`EngineAdapterPort`) | `P1-High` | `RESOLVED` (Available via `EngineAdapter` in `backend/app/engine_adapters/adapter.py`). |
| `HO-ENG-003` | Shared Contracts / Architect | Propose formal contract extension to `RoadSegment` model adding explicit `closure_time_minutes: float | None = None` and `is_one_way: bool = False` fields to standardize time-aware routing inputs across tracks for Phase 02. | `contracts/python/tts_contracts/scenarios.py` (`RoadSegment`) | `P2-Normal` | `OPEN` |
| `HO-ENG-004` | Intelligence (`dev/intelligence`) / Product (`dev/product`) | Deliver Prompt 04 finalized computational sequence and adapter updates: (1) `run_shelter_engine` accepts `hazard_impacts` and `safety_buffer_minutes`; (2) single-congestion exact duration; (3) fail-closed missing hazard signals; (4) multiple-shelter allocation accounting. | `backend/app/engine_adapters/port.py`, `backend/app/engine_adapters/adapter.py` | `P0-Blocker` | `RESOLVED` (Passing all 43 engine & adapter tests on `dev/engines`). |
| `HO-ENG-005` | Intelligence (`dev/intelligence`) / Integration Lead | Deliver Prompt 05 Release Candidate enhancements: (1) Mandatory fail-closed for missing/empty/None hazard impacts in `DeterministicShelterEngine`; (2) Correct TTS route selection precedence preventing viable detour routes from being shadowed by blocked diagnostic routes sharing destination; (3) Split-zone conservative maximum transit time selection; (4) Raw float hash digests and conservative ceil transit reporting; (5) Benchmark verification suite. | `engines/tts_engines/`, `engines/tests/test_benchmarks.py` | `P0-Blocker` | `RESOLVED` (Passing all 48 engine & benchmark tests on `dev/engines`). |
| `HO-ENG-006` | Intelligence (`dev/intelligence`) / Product (`dev/product`) / Release | Final Computational Acceptance & Release Handoff (Prompt 06): (1) Corrected benchmark scenarios (`coastal-cyclone-hist-01` using `SEG-DIRECT-ESCAPE-4`, `flash-flood-sim-02`) + exported `data/benchmark_results.json`; (2) Independent evaluator verifying origin, connectivity, direction, destination, status, congestion, closure & hazard deadlines, capacity, and conservation; (3) Edge cases (`UNKNOWN_HAZARD`, empty shelters, cross-process determinism); (4) `ruff`, `mypy`, `pytest` (52/52), `validate_foundation.py`, `compileall` all exit 0; (5) Verified integrated against `rc/v3.0-integrated` (`418cc9e`, 110/110 tests + live CHIEF acceptance). | `engines/tts_engines/`, `data/benchmark_results.json`, `backend/app/engine_adapters/port.py` | `P0-Blocker` | `READY_FOR_MERGE` (Merge `dev/engines` into `rc/v3.0-integrated`). |
| `HO-ENG-007` | Shared Contracts / Intelligence (`dev/intelligence`) / Product (`dev/product`) | **B1 & B2 Canonical Contract Consolidation**: Aligned `DeterministicTTSEngine.compute_tts_margins()` with `e87ca57`'s nullable `ZoneTimeToSafetyResult` (`transit_minutes`, `time_to_safety_minutes`, `safety_margin_minutes`, `evacuation_feasible`, `preparation_estimate_minutes`), retired `HonestZoneTTSResult` as a competing representation, and preserved evidence-backed `FeasibilityExplanation` (`last_explanations` on `EngineAdapter`). | `contracts/python/tts_contracts/engines.py` (`ZoneTimeToSafetyResult`) | `P0-Blocker` | `RESOLVED` (Verified 123/123 integrated tests on `e87ca57` + `dev/engines`). |
| `HO-ENG-008` | Intelligence (`dev/intelligence`) / Product (`dev/product`) / Shared Contracts | **B3 & B4 Geospatial & Hazard Timeline Schema**: Coordinate adding `nodes` (e.g. `NODE-JCT-1`), `segment_geometries`, and `hazard_timeline` (`validated_inundation_model: false`, `SIMULATED_ZONE_IMPACT_HORIZON`) to scenario API responses. Verified synthetic overlays published in `data/geospatial/*-geo.json` + `engines/tts_engines/geospatial.py`. | `contracts/python/tts_contracts/scenarios.py`, `frontend/src/types/contracts.ts` | `P1-High` | `OPEN` |
| `HO-ENG-009` | Architect / Intelligence (`dev/intelligence`) | **B5 Scoped Livestock Evacuation Proposal**: Request scope approval before activating `engines/tts_engines/livestock_engine.py`: add `LivestockShelterFacility`, livestock speed/clearance multipliers, transport/fodder resource bounds, shared-corridor human-priority time windows, and hazard deadline checks (`TTS_livestock <= T_impact`). Remains disabled until approved & tested. | `engines/tts_engines/livestock_engine.py`, `contracts/python/tts_contracts/` | `P2-Normal` | `OPEN` (Awaiting Approval) |
| `HO-ENG-010` | Architect / Intelligence (`dev/intelligence`) | **B6 Household-Level Planning Proposal**: Coordinate `HouseholdUnit` schema and integer/MILP non-splitting allocation preserving household integrity and medical/backup-power matching. Synthetic sample dataset published at `data/scenarios/coastal-cyclone-households-sample.json` (`PROTOTYPE_PROPOSAL`). | `data/scenarios/coastal-cyclone-households-sample.json` | `P2-Normal` | `OPEN` |
| `HO-ENG-011` | Intelligence (`dev/intelligence`) / Product (`dev/product`) | **Hackathon Live Demo Scenario (`coastal-cyclone-demo-v3`) & `HO-PRD-011` Geospatial Enhancement**: Delivered `data/scenarios/coastal-cyclone-demo-v3.json`, `data/geospatial/coastal-cyclone-demo-v3-geo.json` (3 synthetic zone territorial polygons, 6 12-point operational road polylines, 12 non-routable context features: terrain contours, river geometry, settlement boundaries, contextual roads), and offline RFC 7946 `data/geospatial/coastal-cyclone-demo-v3.geojson`. Engine calculations and `hackathon_demo_results.json` preserved unchanged. | `data/scenarios/coastal-cyclone-demo-v3.json`, `data/geospatial/coastal-cyclone-demo-v3-geo.json`, `data/geospatial/coastal-cyclone-demo-v3.geojson` | `P1-High` | `RESOLVED_HO_PRD_011` |
| `HO-ENG-012` | Intelligence (`dev/intelligence`) / Product (`dev/product`) | **Generalization Audit (`unseen-river-delta-05`)**: Published canonical 5-zone / 25k-pop / 30-road / 6-shelter scenario (`data/scenarios/unseen-river-delta-05.json`), explicit hazard feed (`data/scenarios/unseen-river-delta-05-hazard-feed.json`), geospatial overlay (`data/geospatial/unseen-river-delta-05-geo.json` + `.geojson`), and isolated RC audit results (`data/unseen_river_delta_05_audit_results.json`). Providers (`synthetic.py` / `historical.py`) should scan `data/` + load `*-hazard-feed.json` dynamically to remove remaining hardcoded scenario catalogs. | `data/scenarios/unseen-river-delta-05*.json`, `data/geospatial/unseen-river-delta-05*`, `backend/app/providers/` | `P1-High` | `OPEN` |

---

## Incoming Requests (Other Tracks -> Engines)

| Handoff ID | Source Track | Summary | Priority | Status |
|---|---|---|---|---|
| `HO-INT-001` | Intelligence | Deliver `EngineAdapterPort` implementation (`ENG-105`) for Phase 02 integration. | `P1-High` | `RESOLVED` (`EngineAdapter` implemented in `backend/app/engine_adapters/adapter.py`, fully verified by `engines/tests/test_engine_adapter.py`). |
| `HO-ARCH-004` | System Architect | Fix double congestion, hazard-aware adapter, population conservation, deterministic audit, experimental livestock restrictions, and unbiased benchmark evaluator. | `P0-Blocker` | `RESOLVED` (Fully completed and verified in Prompt 04). |

---

## Canonical Pipeline Execution Order (For Developer A — CHIEF Integration)

Developer A should execute the computational engines in the following strict order:

1. **Hazard Impact Assessment**:
   ```python
   hazard_impacts, haz_receipt = adapter.run_hazard_engine(
       dataset=dataset,
       snapshot=snapshot,
       severity_multiplier=1.0,
   )
   ```
2. **Time-Aware Routing Search**:
   ```python
   routes, route_receipt = adapter.run_routing_engine(
       dataset=dataset,
       blocked_segment_ids=blocked_segments,
       segment_closure_times=closure_schedule,
       safety_buffer_minutes=10.0,
   )
   ```
3. **Global Capacity-Constrained Shelter Allocation**:
   ```python
   shelter_allocs, shlt_receipt = adapter.run_shelter_engine(
       dataset=dataset,
       routes=routes,
       hazard_impacts=hazard_impacts,
       safety_buffer_minutes=10.0,
   )
   ```
4. **Final Time-to-Safety Margin Evaluation**:
   ```python
   tts_results, tts_receipt = adapter.run_tts_engine(
       dataset=dataset,
       hazard_impacts=hazard_impacts,
       routes=routes,
       safety_buffer_minutes=10.0,
       shelter_allocations=shelter_allocs, # Binds recommended route to actual allocated shelter
   )
   ```
5. **Independent Safety Verification Gate (`AGT-07`)**:
   Verify non-overridable safety rules on `tts_results` and `shelter_allocs`.
