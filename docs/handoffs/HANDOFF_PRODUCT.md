# HANDOFF REQUESTS — Product Track (`dev/product`)

> **How to use**: Log any request where **Product** needs a change or deliverable from **Intelligence**, **Engines**, or **Shared Contracts**, or inspect incoming requests targeted to Product. Never modify another track's files directly.

---

## Outgoing Requests (Product -> Other Tracks)

| Handoff ID | Target Track | Summary | Contract / Interface Affected | Priority | Status |
|---|---|---|---|---|---|
| `HO-PRD-001` | Intelligence (`dev/intelligence`) | Deliver Phase 02 `ScenarioOrchestrationPort` implementation (`CHIEFCoordinator` + `SafetyVerifier`) for live `POST /api/v1/scenarios/run` integration (`PRD-201`). Product `ScenarioOrchestrationService` (`PRD-102`) already accepts an injected `delegate: ScenarioOrchestrationPort`. | `backend/app/services/orchestration_port.py` | `P1-High` | `OPEN` |
| `HO-PRD-002` | Shared Contracts / Architect | Request cross-track approval in Phase 03 to add `maplibre-gl`, `jsdom`, `@playwright/test`, and PWA tooling (`vite-plugin-pwa` / IndexedDB helper if needed) to `frontend/package.json` for interactive geospatial map (`PRD-301`), DOM interaction tests, and offline PWA (`PRD-401`). | `frontend/package.json` (`docs/DECISION_LOG.md`) | `P2-Normal` | `OPEN` |

---

## Incoming Requests (Other Tracks -> Product)

- *None pending during Phase 01.*

---

## Request Template

```markdown
### HO-PRD-XXX: <Short Title>
- **From**: Product (`dev/product`)
- **To**: <Intelligence | Engines | Shared Contracts>
- **Priority**: <P0-Blocker | P1-High | P2-Normal>
- **Reason**: <Why this change is required>
- **Contract / Interface Impact**: <Exact file / API endpoint / port>
- **Acceptance Criteria**: <How completion will be verified>
- **Status**: OPEN | ACKNOWLEDGED | RESOLVED
```
