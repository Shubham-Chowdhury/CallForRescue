# HANDOFF REQUESTS — Intelligence Track (`dev/intelligence`)

> **How to use**: Log any request where **Intelligence** needs a change or deliverable from **Engines**, **Product**, or **Shared Contracts**, or inspect incoming requests targeted to Intelligence. Never modify another track's files directly.

---

## Outgoing Requests (Intelligence -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-INT-001` | Engines (`dev/engines`) | Deliver Phase 01 `EngineAdapterPort` implementation backed by `ENG-01`..`ENG-04` and sample datasets in `data/` for Phase 02 integration (`INT-201`). | `backend/app/engine_adapters/port.py` | `P1-High` | `IN_REVIEW` (Pending engine defect fixes & PR merge to `main`) |
| `HO-INT-002` | Engines (`dev/engines`) | Provide deterministic livestock routing, shelter, and fodder/resource tool hooks when ready for `Livestock Agent` (`AGT-06`, `DIV-03`). | `backend/app/engine_adapters/port.py` | `P2-Normal` | `OPEN` |
| `HO-INT-003` | Product (`dev/product`) | `CHIEFCoordinator` (`backend/app/chief/orchestrator.py`) now implements `ScenarioOrchestrationPort` (`PRD-201`), SSE events (`get_execution_events`), `SqlAlchemyPersistenceStore`, and `TokenAuthenticator`. Inject `CHIEFCoordinator(engine_adapter=..., persistence_store=...)` into `ScenarioOrchestrationService` once `dev/engines` + `dev/intelligence` merge. | `backend/app/services/orchestration_port.py`, `backend/app/chief/orchestrator.py` | `P1-High` | `READY_FOR_INTEGRATION` |

---

## Incoming Requests (Other Tracks -> Intelligence)

| Handoff ID | Source Track | Summary | Priority | Status |
|---|---|---|---|---|
| `HO-ENG-001` | Engines (`dev/engines`) | Ensure `DIV-01` prediction provider snapshots map zone IDs consistently to `ScenarioDataset.zones` identifiers defined in `data/`. | `P1-High` | `ACKNOWLEDGED` (Implemented in `backend/app/providers/{historical,synthetic}.py` with disk-loading support for `data/`). |

---

## Request Template

```markdown
### HO-INT-XXX: <Short Title>
- **From**: Intelligence (`dev/intelligence`)
- **To**: <Engines | Product | Shared Contracts>
- **Priority**: <P0-Blocker | P1-High | P2-Normal>
- **Reason**: <Why this change is required>
- **Contract / Interface Impact**: <Exact file / Pydantic model / API endpoint>
- **Acceptance Criteria**: <How completion will be verified>
- **Status**: OPEN | ACKNOWLEDGED | RESOLVED
```
