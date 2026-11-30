# HANDOFF REQUESTS — Engines Track (`dev/engines`)

> **How to use**: Log any request where **Engines** needs a change or deliverable from **Intelligence**, **Product**, or **Shared Contracts**, or inspect incoming requests targeted to Engines. Never modify another track's files directly.

---

## Outgoing Requests (Engines -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-ENG-001` | Intelligence (`dev/intelligence`) | Ensure `DIV-01` prediction provider snapshots map zone IDs consistently to `ScenarioDataset.zones` identifiers defined in `data/`. | `contracts/python/tts_contracts/scenarios.py` (`HazardFeedSnapshot`) | `P1-High` | `RESOLVED` (Aligned with `data/historical/coastal-cyclone-hist-01.json` and `data/scenarios/flash-flood-sim-02.json`). |
| `HO-ENG-002` | Intelligence / Product | Deliver Phase B1-B4 corrected computational engines: zero unreachable shelter allocation, global Min-Cost Max-Flow optimization, time-aware MultiDiGraph routing, route-shelter alignment, and data provenance docs (`data/PROVENANCE.md`). | `backend/app/engine_adapters/port.py` (`EngineAdapterPort`) | `P1-High` | `RESOLVED` (Available via `EngineAdapter` in `backend/app/engine_adapters/adapter.py`). |
| `HO-ENG-003` | Shared Contracts / Architect | Propose formal contract extension to `RoadSegment` model adding explicit `closure_time_minutes: float | None = None` and `is_one_way: bool = False` fields to standardize time-aware routing inputs across tracks for Phase 02. | `contracts/python/tts_contracts/scenarios.py` (`RoadSegment`) | `P2-Normal` | `OPEN` |
| `HO-ENG-004` | Intelligence (`dev/intelligence`) / Product (`dev/product`) | Deliver Prompt 03 hardened engine capabilities: `EngineAdapter.run_routing_engine` accepts `segment_closure_times: dict[str, float]` and `safety_buffer_minutes: float`. Expose `DeterministicLivestockEngine` (`ENG-05`) for rural evacuation orchestration. | `backend/app/engine_adapters/adapter.py`, `engines/tts_engines/livestock_engine.py` | `P1-High` | `RESOLVED` (Ready on `dev/engines` with 38 unit & regression tests passing). |

---

## Incoming Requests (Other Tracks -> Engines)

| Handoff ID | Source Track | Summary | Priority | Status |
|---|---|---|---|---|
| `HO-INT-001` | Intelligence | Deliver `EngineAdapterPort` implementation (`ENG-105`) for Phase 02 integration. | `P1-High` | `RESOLVED` (`EngineAdapter` implemented in `backend/app/engine_adapters/adapter.py`, fully verified by `engines/tests/test_engine_adapter.py`). |
| `HO-ARCH-003` | System Architect | Implement Time-Dependent Earliest-Arrival Dijkstra, pre-allocation hazard deadline checks, zero unreachable fallbacks, and 12 regression tests. | `P0-Blocker` | `RESOLVED` (Implemented and verified in `engines/tests/test_regression_prompt03.py`). |

---

## Engine Integration Guide for Developer A & C

```python
from backend.app.engine_adapters.adapter import EngineAdapter

adapter = EngineAdapter()

# 1. Routing with closure schedules and safety buffer
routes, receipt = adapter.run_routing_engine(
    dataset=dataset,
    blocked_segment_ids=["SEG-FLOOD-01"],
    segment_closure_times={"SEG-COAST-02": 45.0}, # closes at T=45 min
    safety_buffer_minutes=10.0,
)

# 2. Global shelter optimization with hazard deadline pre-filtering
allocations, receipt = adapter.run_shelter_engine(
    dataset=dataset,
    routes=routes,
)

# 3. Time-to-safety margins with route-shelter alignment
tts_margins, receipt = adapter.run_tts_engine(
    dataset=dataset,
    hazard_impacts=hazard_impacts,
    routes=routes,
    shelter_allocations=allocations,
)
```
