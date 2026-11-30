# HANDOFF REQUESTS — Engines Track (`dev/engines`)

> **How to use**: Log any request where **Engines** needs a change or deliverable from **Intelligence**, **Product**, or **Shared Contracts**, or inspect incoming requests targeted to Engines. Never modify another track's files directly.

---

## Outgoing Requests (Engines -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-ENG-001` | Intelligence (`dev/intelligence`) | Ensure `DIV-01` prediction provider snapshots map zone IDs consistently to `ScenarioDataset.zones` identifiers defined in `data/`. | `contracts/python/tts_contracts/scenarios.py` (`HazardFeedSnapshot`) | `P1-High` | `RESOLVED` (Aligned with `data/historical/coastal-cyclone-hist-01.json` and `data/scenarios/flash-flood-sim-02.json`). |
| `HO-ENG-002` | Intelligence / Product | Deliver Phase B1-B4 corrected computational engines: zero unreachable shelter allocation, global Min-Cost Max-Flow optimization, time-aware MultiDiGraph routing, route-shelter alignment, and data provenance docs (`data/PROVENANCE.md`). | `backend/app/engine_adapters/port.py` (`EngineAdapterPort`) | `P1-High` | `RESOLVED` (Available via `EngineAdapter` in `backend/app/engine_adapters/adapter.py`). |
| `HO-ENG-003` | Shared Contracts / Architect | Propose formal contract extension to `RoadSegment` model adding explicit `closure_time_minutes: float | None = None` and `is_one_way: bool = False` fields to standardize time-aware routing inputs across tracks for Phase 02. | `contracts/python/tts_contracts/scenarios.py` (`RoadSegment`) | `P2-Normal` | `OPEN` |

---

## Incoming Requests (Other Tracks -> Engines)

| Handoff ID | Source Track | Summary | Priority | Status |
|---|---|---|---|---|
| `HO-INT-001` | Intelligence | Deliver `EngineAdapterPort` implementation (`ENG-105`) for Phase 02 integration. | `P1-High` | `RESOLVED` (`EngineAdapter` implemented in `backend/app/engine_adapters/adapter.py`, fully verified by `engines/tests/test_engine_adapter.py`). |

---

## Request Template

```markdown
### HO-ENG-XXX: <Short Title>
- **From**: Engines (`dev/engines`)
- **To**: <Intelligence | Product | Shared Contracts>
- **Priority**: <P0-Blocker | P1-High | P2-Normal>
- **Reason**: <Why this change is required>
- **Contract / Interface Impact**: <Exact file / Pydantic model / engine port>
- **Acceptance Criteria**: <How completion will be verified>
- **Status**: OPEN | ACKNOWLEDGED | RESOLVED
```
