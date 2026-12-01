# ARCHITECTURE — Time-to-Safety V3.0 (FROZEN)

> **FREEZE STATUS**: **FROZEN FOR V3.0 PARALLEL DEVELOPMENT** (Effective Phase 00 — 2026-11-30).  
> Changes to core layers, agent roles, intelligence divisions, deterministic engine boundaries, or safety gates require a documented ADR in [DECISION_LOG.md](DECISION_LOG.md) and explicit multi-track sign-off.

---

## 1. System Context & High-Level Topology

Time-to-Safety V3.0 is organized into five strictly decoupled architectural tiers:

```mermaid
flowchart TD
    UI["Frontend Operator & Official Console (React + TS + Vite)"]
    API["FastAPI Application & Approval Service (backend/app/api, services)"]
    CHIEF["CHIEF Hierarchical Coordinator (AGT-01)"]
    DIV1["DIV-01: Hazard & Prediction (AGT-02)"]
    DIV2["DIV-02: Exposure & Vulnerability (AGT-03)"]
    DIV3["DIV-03: Routing & Accessibility (AGT-04)"]
    DIV4["DIV-04: Shelter & Logistics (AGT-05)"]
    DIV5["DIV-05: Operations Synthesis (AGT-06)"]
    LIAISON["Briefing & Approval Liaison (AGT-08)"]
    PROVIDERS["Pluggable Prediction Providers (Historical / Synthetic / External Adapter)"]
    ADAPTER["Engine Adapter Port (backend/app/engine_adapters)"]
    ENGINES["Deterministic Computational Engines (ENG-01..ENG-04)"]
    SAFETY["Independent Safety Verification Gate (AGT-07 / backend/app/safety)"]
    OFFICIAL["Authorized Human Official (Mandatory Approval Gate)"]

    UI <-->|REST JSON Contracts| API
    API -->|ScenarioRunRequest| CHIEF
    CHIEF --> DIV1
    CHIEF --> DIV2
    CHIEF --> DIV3
    CHIEF --> DIV4
    DIV1 --> DIV5
    DIV2 --> DIV5
    DIV3 --> DIV5
    DIV4 --> DIV5
    DIV1 --> PROVIDERS
    DIV1 --> ADAPTER
    DIV2 --> ADAPTER
    DIV3 --> ADAPTER
    DIV4 --> ADAPTER
    ADAPTER <--> ENGINES
    DIV5 -->|Candidate Evacuation Plan| SAFETY
    SAFETY -->|SAFETY_CHECK_BLOCKED| API
    SAFETY -->|SAFETY_CHECK_PASSED| LIAISON
    LIAISON -->|PENDING_OFFICIAL_APPROVAL| API
    API --> OFFICIAL
    OFFICIAL -->|Approve / Reject| API
```

---

## 2. Hierarchical CHIEF Architecture

**CHIEF** (*Central Hierarchical Intelligence & Evacuation Fusion Coordinator*) manages scenario decomposition, division task routing, deterministic tool-call enforcement, and candidate plan assembly.

### Authority Boundaries
- **Can Do**: Parse incident scenario requests, dispatch structured division briefs, invoke read-only provider metadata queries, trigger deterministic engine runs via `EngineAdapterPort`, assemble candidate plans with lineage tokens, and submit candidate plans to Independent Safety Verification.
- **Cannot Do**:
  - Compute or guess quantitative risk scores, evacuation times, road closures, or shelter capacities in free-text LLM reasoning.
  - Skip or alter `ENG-01`..`ENG-04` execution.
  - Override, suppress, or reclassify any `SAFETY_CHECK_BLOCKED` outcome from `AGT-07`.
  - Transition any plan to `APPROVED_FOR_PUBLICATION`.

---

## 3. Five Intelligence Divisions (`DIV-01` .. `DIV-05`, Updated per ADR-007)

| Division ID | Name | Assigned Roles | Primary Responsibility |
|---|---|---|---|
| `DIV-01` | **Environmental Intelligence** | `AGT-03` (`sensing_agent`), `AGT-04` (`forecast_agent`) | Collects environmental/field observations, validates freshness/anomalies, integrates pluggable forecast providers, historical replay, and optional ML. |
| `DIV-02` | **Human Evacuation** | `AGT-05` (`evacuation_planner`) | Invokes Developer B's deterministic routing, Time-to-Safety, and shelter allocation engines for vulnerability-aware human evacuation planning. |
| `DIV-03` | **Livestock and Resources** | `AGT-06` (`livestock_agent`) | Coordinates animal-compatible routing, livestock shelter assignment, fodder, and shared resource constraints alongside human evacuation. |
| `DIV-04` | **Communication and Accessibility** | `AGT-08` (`communication_agent`) | Generates structured alert drafts in English, Assamese, and optional Bodo/TTS strictly grounded in validated plan facts. |
| `DIV-05` | **Independent Safety and Verification** | `AGT-07` (`safety_critic`) | Executes non-overridable deterministic safety checks (`SAFE-01`..`SAFE-06`) plus supplementary AI critique; cannot be bypassed by CHIEF. |

---

## 4. Eight Core Agent Roles (`AGT-01` .. `AGT-08`, Updated per ADR-007)

| Agent ID | Role Key | Title | Division / Layer | Deterministic Tool Requirement |
|---|---|---|---|---|
| `AGT-01` | `chief` | **CHIEF** (Hierarchical Supervisor) | `CHIEF` (Apex) | Prioritizes events, selects agents, delegates tasks, resolves conflicts; uses interchangeable Gemini provider; zero numeric invention |
| `AGT-02` | `coordinator` | **Coordinator** | `EXECUTION_CORE` | Deterministic execution layer: queues, scheduling, state machine, parallel execution, retries, timeouts, audit logging |
| `AGT-03` | `sensing_agent` | **Sensing Agent** | `DIV-01` | Field/environmental adapter validation (timestamps, freshness, provenance, anomalies; citizen reports unverified until confirmed) |
| `AGT-04` | `forecast_agent` | **Forecast Agent** | `DIV-01` | Pluggable forecast providers, historical replay, geospatial risk engine, optional ML; missing data stays unknown |
| `AGT-05` | `evacuation_planner` | **Evacuation Planner** | `DIV-02` | Must invoke Developer B's deterministic routing (`ENG-02`), TTS (`ENG-03`), and shelter (`ENG-04`) tools |
| `AGT-06` | `livestock_agent` | **Livestock Agent** | `DIV-03` | Animal-compatible routing, shelter, fodder & shared resource constraints |
| `AGT-07` | `safety_critic` | **Safety Critic** | `DIV-05` (`INDEPENDENT_GATE`) | Enforces Developer B's deterministic validators (`SAFE-01`..`SAFE-06`); non-overridable |
| `AGT-08` | `communication_agent` | **Communication Agent** | `DIV-04` | Generates English/Assamese (+ optional Bodo/TTS) alert drafts without altering verified deadlines, routes, or capacities |

---

## 5. Deterministic Computational Engines (`ENG-01` .. `ENG-04`)

All numerical risk, routing, timing, and capacity calculations reside in `engines/tts_engines/` and are exposed to the backend exclusively through `backend/app/engine_adapters/port.py`:

1. **`ENG-01` (`hazard_engine`) — Hazard Impact & Lead-Time Engine**:
   - Consumes `HazardFeedSnapshot` + zone polygons/centroids.
   - Deterministically computes `time_to_impact_minutes`, `hazard_severity_index` (0.0–1.0), and `projected_inundation_or_intensity`.
2. **`ENG-02` (`routing_engine`) — Evacuation Graph & Routing Engine**:
   - Consumes road graph topology (`RoadSegment` edges with closures, capacity, baseline travel time) and hazard-impacted segments.
   - Deterministically computes primary and fallback evacuation routes (`RouteAssessment`), congestion penalties, distance (`km`), and `transit_minutes`.
3. **`ENG-03` (`tts_engine`) — Time-to-Safety ($T_{\text{safety}}$) Margin Engine**:
   - Computes per-zone:
     `time_to_safety_minutes = mobilization_minutes + clearance_minutes + transit_minutes + safety_buffer_minutes`
   - Computes `safety_margin_minutes = time_to_impact_minutes - time_to_safety_minutes`.
   - Classifies deterministic evacuation status: `SAFE_MARGIN`, `TIGHT_MARGIN`, `CRITICAL_DEFICIT`, or `SHELTER_IN_PLACE_REQUIRED`.
4. **`ENG-04` (`shelter_engine`) — Shelter & Resource Allocation Engine**:
   - Assigns evacuated populations from zones to open shelters strictly respecting `assigned_count <= available_capacity`.
   - Computes shelter utilization %, reserve buffer, and any deterministic overflow deficit (`unassigned_population`).

Every engine invocation returns an immutable `EngineCalculationReceipt` containing `engine_run_id`, `engine_id`, `input_digest`, and `computed_at` for downstream audit lineage.

---

## 6. Pluggable Prediction Providers

Located in `backend/app/providers/`:
- Interface: `PredictionProvider` (abstract base/protocol) yielding `HazardFeedSnapshot`.
- Required metadata on every snapshot:
  - `provider_id`
  - `provider_type`: `historical_replay` | `synthetic_simulation` | `external_adapter`
  - `data_provenance`: `historical_replay` | `simulated` | `verified_external_sandbox`
  - `is_simulated: bool`
  - `provenance_label: str`
- Real-world live feeds are out of scope for V3.0 prototype safety; any future `external_adapter` remains sandboxed and explicitly labeled.

---

## 7. Independent Safety Verification & Official Approval State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> ENGINE_COMPUTED: Deterministic Engines Complete
    ENGINE_COMPUTED --> SAFETY_CHECK_PASSED: AGT-07 All Invariants Satisfied
    ENGINE_COMPUTED --> SAFETY_CHECK_BLOCKED: AGT-07 Invariant Violated
    SAFETY_CHECK_BLOCKED --> [*]: Blocked - Cannot Proceed to Approval
    SAFETY_CHECK_PASSED --> PENDING_OFFICIAL_APPROVAL: AGT-08 Briefing Packet Ready
    PENDING_OFFICIAL_APPROVAL --> APPROVED_FOR_PUBLICATION: Authorized Human Official Approves
    PENDING_OFFICIAL_APPROVAL --> REJECTED_BY_OFFICIAL: Authorized Human Official Rejects
```

### Mandatory Safety Invariants Evaluated by `AGT-07`
1. **Provenance Present**: `is_simulated` and `simulation_notice` match `data_provenance` (simulated/historical data never marked real-world verified).
2. **Complete Engine Lineage**: Every zone TTS record, route metric, and shelter allocation includes a valid `calculation_ref` linked to an `EngineCalculationReceipt`.
3. **Capacity Conservation**: No shelter has `assigned_population > available_capacity`.
4. **Feasibility Honesty**: Any zone where `safety_margin_minutes < 0` MUST be flagged `CRITICAL_DEFICIT` or `SHELTER_IN_PLACE_REQUIRED` rather than silently recommended for standard highway evacuation.
5. **Zero Unverified Publication**: Candidate plans begin in non-published states and require human action via `POST /api/v1/plans/{plan_id}/approval`.

---

## 8. Technology Stack (Frozen)

| Layer | Approved Stack | Manifest Location |
|---|---|---|
| **Shared Contracts** | Python 3.12, Pydantic v2 (`>=2.9,<3.0`), JSON Schema Draft 2020-12 | `contracts/python/pyproject.toml` |
| **Computational Engines** | Python 3.12, Pydantic v2, NetworkX, NumPy, Pytest | `engines/pyproject.toml` |
| **Backend & Agents** | Python 3.12, FastAPI, Uvicorn, SQLite + SQLAlchemy 2, Pydantic Settings, `google-genai` (interchangeable provider), HTTPX, Pytest, Ruff | `backend/pyproject.toml` |
| **Frontend Product** | React 19, TypeScript 5, Vite 6, Vitest, ESLint, Lucide React | `frontend/package.json` |
| **CI/CD & Governance** | GitHub Actions, `CODEOWNERS`, `scripts/validate_foundation.py` | `.github/workflows/ci.yml` |
