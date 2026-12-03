<div align="center">

<img src="docs/assets/banner.svg" alt="CallForRescue — Time-to-Safety V3.0" width="100%" />

<br />

[Gemini API](#best-use-of-the-gemini-api) · [Architecture](#architecture) · [Benchmark](#measured-simulation-benchmark) · [Product & Screenshots](#product) · [Live Demo](#live-demo) · [Quickstart](#quickstart) · [Safety](#safety-by-design)

![Version](https://img.shields.io/badge/Version-3.0-FF6038?style=flat-square)
![Python](https://img.shields.io/badge/Python-3.12%2B-20221F?style=flat-square&logo=python)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-20221F?style=flat-square&logo=fastapi)
![React](https://img.shields.io/badge/React-19-20221F?style=flat-square&logo=react)
![Gemini](https://img.shields.io/badge/Gemini-Structured%20AI-20221F?style=flat-square&logo=googlegemini)
![MapLibre](https://img.shields.io/badge/MapLibre-Geospatial-20221F?style=flat-square)
![Mode](https://img.shields.io/badge/Mode-Simulation%20Prototype-FF6038?style=flat-square)

</div>

**CallForRescue uses the Gemini API to propose which risks, response divisions, and tools deserve attention in an evacuation simulation, then to turn computed evacuation instructions into a readable briefing.** Closure-aware routes, travel deadlines, and shelter assignments come from deterministic engines. An independent safety check and an authorized official decision govern publication.

> **Research and hackathon prototype — not an emergency response service.** The scenarios and operational overlays are simulated or historical replay data. No result constitutes a validated disaster forecast, live navigation instruction, guaranteed safe shelter, or measured life saved. Publication requires independent safety verification and authorized human approval.

---

## Best use of the Gemini API

| Gemini API call | What the application does with the response |
| --- | --- |
| **Propose a response plan.** Given the scenario ID, blocked road segments, and permitted tools, Gemini returns a JSON draft containing a risk assessment, suggested division priorities, tool choices, and a rationale. | The backend validates the draft against its schema, required divisions, and permitted tools. It records the accepted proposal for inspection. The coordinator runs the mandatory tasks in their predefined dependency order. |
| **Draft a public briefing.** Given computed evacuation-wave instructions, Gemini returns a structured English summary. | The backend checks that the summary includes the required zone IDs and uses only numeric values found in the source briefing. A failed validation or provider error falls back to the briefing assembled directly from the evacuation waves. |

### Show it to the judges

1. [Configure the backend](#2-configure-environment-variables) with a local `GEMINI_API_KEY` and a supported `GEMINI_MODEL`. Open the app in **Backend API** mode and run **Coastal Cyclone Demo V3** with the scheduled road closure and immediate bridge blockage.
2. Open the **CHIEF Console**. Show **Provider Identity** and the **Recorded Risk Assessment** from the accepted Gemini planning draft. Show the briefing alongside the evacuation waves. A plan response with `execution_mode` beginning with `chief_llm:` records that the Gemini briefing was used. The planning draft has its own `plan_mode` and acceptance status.
3. Show how the routing engine finds a detour, the shelter allocation reports **1,800 unresolved residents**, and independent verification checks the resulting plan. The [automated evaluation](#automated-evaluation) reproduces these simulation outcomes with the deterministic fallback. Use the Gemini execution record as separate evidence of API use.

[Gemini API client](backend/app/providers/llm.py) · [Planning draft and validation](backend/app/chief/planning.py) · [Briefing generation and validation](backend/app/divisions/pipeline.py)

---

## The problem

A hazard map can tell authorities **where danger is expected**. It cannot, by itself, answer whether residents have enough time to reach safety, whether a corridor will remain open throughout the journey, or whether a destination has capacity for everyone assigned to it.

**CallForRescue** makes those constraints explicit. It converts a versioned scenario into an auditable evacuation plan, identifies populations that cannot be feasibly assigned, and recomputes the plan when road conditions change.

---

## Measured simulation benchmark

<div align="center">

<img src="docs/assets/benchmark-comparison.svg" alt="Simulated Evacuation Planning Benchmark: Conventional 36.0% vs CallForRescue 85.6%" width="92%" />

| Conventional planning | CallForRescue | Improvement |
| :---: | :---: | :---: |
| **36.0%** | **85.6%** | **+49.6 pp** |
| 4,500 / 12,500 feasible assignments | 10,700 / 12,500 feasible assignments | 6,200 additional feasible assignments |

</div>

The comparison uses the repository's **coastal-cyclone-demo-v3** benchmark under identical post-disruption inputs: one immediately blocked road (`SEG-ESTUARY-BRIDGE-5`), one scheduled closure (`SEG-DIRECT-ESCAPE-4` at T+180 min), three population zones, and two shelters.

| Metric | Conventional baseline | CallForRescue |
| --- | ---: | ---: |
| Population in scenario | 12,500 | 12,500 |
| Feasible assignments | 4,500 | 10,700 |
| Unresolved population | 8,000 | 1,800 |
| Population assigned in violation of road closure constraints | 6,200 | 0 |
| Shelter capacity violations | 0 | 0 |
| Hazard deadline violations | 0 | 0 |

**Why this matters:** the optimizer preserves feasible alternatives without presenting an inaccessible corridor as safe. In the disrupted scenario, it reroutes the inland zone and explicitly leaves the inaccessible estuary population unresolved (`SHELTER_IN_PLACE_REQUIRED`).

These are **simulated planning outcomes**, not observed evacuations or estimates of lives saved. The baseline is the specific conventional planner implemented in this repository, not a claim about all existing emergency systems.

Evidence: [canonical benchmark results](data/hackathon_demo_results.json) · [scenario benchmarks](data/benchmark_results.json) · [engine tests](engines/tests/)

### Generalization beyond the demo

A separate synthetic river-delta dataset (`unseen-river-delta-05`) exercises 25,000 residents across five zones, 30 directed road segments, and six shelters. Its stored audit reports **22,500 feasible assignments**, **2,500 unresolved residents**, and zero recorded road-closure, deadline, capacity, route-consistency, and population-conservation violations. It includes split-zone allocations and an inaccessible zone. This demonstrates scenario-driven computation on another dataset; it is not field validation or evidence of arbitrary real-world generalization.

Evidence: [unseen river-delta audit](data/unseen_river_delta_05_audit_results.json) · [scenario datasets](data/scenarios/)

---

## Product

Three role-oriented experiences share one application and backend. The Command, Citizen, and Field views are product surfaces; they do not imply independent deployments or comprehensive role-based identity management.

| COMMAND | CITIZEN | FIELD |
| --- | --- | --- |
| District command workspace | Accessible resident guidance | Mobile-first ground reporting |
| Operational map and route inspection | Approved zone-to-shelter route | Road closure observations |
| CHIEF execution and evidence | Language variants and alerts | Assistance requests |
| Evacuation schedules and shelter allocation | Assistance reporting | Shelter check-ins |
| Safety verification and official approval | Offline cached guidance, subject to validity | Persistent local queue and synchronization |
| Communication artifacts and impact analytics | Withdrawn/expired guidance states | Report history and verification status |

### Actual application screenshots

Captured directly from the live integrated application (`Backend API /api/v1`, `coastal-cyclone-demo-v3`). View all 10 screens in the [Product Showcase](docs/PRODUCT_SHOWCASE.md).

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>District Command Centre</strong><br/>
      Live scenario KPIs, CHIEF execution graph, and rapid disruption controls.
      <br/><br/>
      <img src="docs/assets/screenshots/01-district-command-centre.png" alt="District Command Centre" width="100%" />
    </td>
    <td width="50%" valign="top">
      <strong>District Operational Map</strong><br/>
      MapLibre GL operational topology, hazard arrival slider, and route layers.
      <br/><br/>
      <img src="docs/assets/screenshots/02-operational-map.png" alt="District Operational Map" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Official Approval &amp; Safety Gate</strong><br/>
      Independent <code>SAFE-01..06</code> checks, authenticated approval, and publication state.
      <br/><br/>
      <img src="docs/assets/screenshots/06-official-approval.png" alt="Official Approval" width="100%" />
    </td>
    <td width="50%" valign="top">
      <strong>Impact Analytics &amp; Benchmarks</strong><br/>
      Verified post-closure benchmark comparison (<code>36.0% → 85.6%</code>) and zone margins.
      <br/><br/>
      <img src="docs/assets/screenshots/08-impact-analytics.png" alt="Impact Analytics" width="100%" />
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Citizen App (Mobile · 390×844)</strong><br/>
      Approved guidance, language selector, offline cache, and assistance requests.<br/><br/>
      <img src="docs/assets/screenshots/09-citizen-app.png" alt="Citizen App" width="320" />
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Field App (Mobile · 390×844)</strong><br/>
      Offline-capable road closure reports, shelter check-ins, and sync queue.<br/><br/>
      <img src="docs/assets/screenshots/10-field-app.png" alt="Field App" width="320" />
    </td>
  </tr>
</table>

> See [docs/PRODUCT_SHOWCASE.md](docs/PRODUCT_SHOWCASE.md) for all 10 live screenshots, including **CHIEF Intelligence**, **Evacuation Planning**, **Shelters & Resources**, and **Events & Communications**.

### From observation to action

1. **Understand** — load a validated scenario and its hazard signals, roads, populations, and shelters.
2. **Plan** — CHIEF proposes a bounded execution plan; computational engines produce routes, allocations, and timing evidence.
3. **Verify** — independent deterministic checks reject invalid output and preserve honest unresolved states.
4. **Authorize** — an authenticated official explicitly approves the current revision for publication.
5. **Communicate** — publish the approved guidance to the citizen interface; external communication adapters require separate configuration and verification.
6. **Adapt** — verified world-state changes invalidate outdated guidance and trigger recalculation when requested.

---

## Architecture

CHIEF (**Central Hierarchical Intelligence & Evacuation Fusion Coordinator**) is the strategic planning layer of a contract-first modular monolith. Eight logical agent roles (`AGT-01`–`AGT-08`) are organized into five intelligence divisions plus supervisory and coordination roles. They are not eight independently hosted LLMs.

```mermaid
flowchart TD
    Inputs["Versioned scenario inputs<br/>Hazard · Roads · Population · Shelters"] --> API["FastAPI + Pydantic contracts"]
    API --> CHIEF["CHIEF<br/>Bounded Gemini planning or deterministic fallback"]
    CHIEF --> COORD["Coordinator<br/>Deterministic execution"]
    COORD --> ENG["Deterministic computational engines"]
    ENG --> H["ENG-01 · Hazard lead-time"]
    ENG --> R["ENG-02 · Time-dependent routing"]
    ENG --> T["ENG-03 · Time-to-Safety"]
    ENG --> S["ENG-04 · Shelter allocation"]
    H --> PLAN["Candidate plan + calculation receipts"]
    R --> PLAN
    T --> PLAN
    S --> PLAN
    PLAN --> GATE{"Independent Safety Critic"}
    GATE -->|Blocked| HOLD["Hold publication"]
    GATE -->|Passed| OFFICIAL{"Authorized official decision"}
    OFFICIAL -->|Approved current revision| PUB["Approved guidance"]
    OFFICIAL -->|Rejected| HOLD
    PUB --> CIT["Citizen interface"]
    PUB -. "Configured and verified adapter only" .-> CALL["Exotel voice delivery"]
    FIELD["Field observations"] -->|Official verification| WS["Versioned world state"]
    WS -->|Invalidate outdated plans| API
    API <--> DB[("SQLite · plans · approvals · events")]
    classDef accent fill:#20221F,stroke:#FF6038,color:#F2F1EB
    classDef safe fill:#20221F,stroke:#86C99B,color:#F2F1EB
    class CHIEF,COORD,H,R,T,S accent
    class GATE,OFFICIAL,PUB safe
```

The diagram depicts component responsibilities and the authorization boundary, not simultaneous execution of the four engines. Dependencies are enforced by the execution pipeline.

### Intelligence divisions

| Division | Responsibility |
| --- | --- |
| `DIV-01` — Environmental Intelligence | Sensing and forecast-provider inputs; freshness and provenance |
| `DIV-02` — Human Evacuation | Deterministic routing, timing, and shelter allocation |
| `DIV-03` — Livestock & Resources | Scenario-scoped livestock demo support (`brahmaputra-flood-response-demo`); deferred/unavailable where unsupported |
| `DIV-04` — Communication & Accessibility | Grounded briefing drafts and available language variants |
| `DIV-05` — Independent Safety & Verification | Non-overridable deterministic safety checks (`AGT-07`) |

### Why hybrid intelligence?

- **AI for bounded decisions:** Gemini proposes an execution plan in a schema-validated structure and prepares grounded communication drafts. A deterministic fallback (`chief_deterministic_fallback`) runs automatically when the model is unavailable or a proposal is rejected.
- **Algorithms for numerical truth:** routes, capacity, timing, and feasibility are calculated in Python by deterministic engines. No safety-critical number depends on free-text LLM reasoning.
- **Evidence for accountability:** calculated outputs carry receipts (`calculation_ref`); execution and approval records provide traceability. Persisted event replay is distinguished from live execution.

### The four computational engines

| Engine | Method | Output |
| --- | --- | --- |
| `ENG-01` | Scenario hazard signals and deterministic severity/lead-time transformation | Impact horizon and severity |
| `ENG-02` | Directed road graph and time-dependent shortest-path search | Closure-aware routes and modeled transit time |
| `ENG-03` | Deterministic timing and deadline arithmetic | Time-to-Safety and safety margin |
| `ENG-04` | Capacity-constrained max-flow / min-cost-flow allocation | Assigned and unresolved populations |

**Time-to-Safety** = mobilization + clearance + transit + safety buffer

**Safety margin** = time-to-impact − Time-to-Safety

An unavailable evacuation route must not produce a fictitious zero-minute transit or positive safety margin. The system preserves unavailable timing values as `null` and reports the unresolved population.

### Safety by design

- Independent `SAFE-01` through `SAFE-06` checks cover provenance, computational lineage, shelter capacity, timing integrity, route availability, and publication-state integrity.
- Human approval is separate from automated verification; CHIEF cannot override the independent gate.
- Approval is bound to a particular plan revision, plan digest (`If-Match`), and world state. Expired or invalidated guidance is not eligible for current publication.
- Unverified field observations do not automatically become authoritative road closures.
- Split-zone allocation is not equivalent to individual household assignment.
- Offline guidance discloses its cache state; reconnect to obtain authoritative updates.

A passed safety gate means the candidate satisfies the implemented invariants, not that every resident has a feasible evacuation route.

---

## Live demo

[Open the hosted CallForRescue simulation](https://callforrescue.onrender.com/). The app opens in **Backend API (`/api/v1`)** mode. Choose **Schedule closure** to open the scenario launcher. The free service can take about a minute to wake after inactivity.

The hosted simulation supports scenario execution, engine results, safety reports, and execution replay without service credentials. Use the [local full-stack setup](#quickstart) for official approval, field-report submission, and configured voice integrations.

### Three-minute demonstration workflow

Use the working application in **Backend API (`/api/v1`)** mode, not fixture mode. Set severity multiplier to **1.0** and safety buffer to **10 minutes** for `coastal-cyclone-demo-v3`.

| Step | What to show |
| --- | --- |
| **01 · Generate** | Launch `coastal-cyclone-demo-v3`: 12,500 feasible assignments, zero unresolved residents |
| **02 · Explain** | CHIEF execution graph, four deterministic engines, and independent `SAFE-01..06` verification |
| **03 · Disrupt** | Block `SEG-ESTUARY-BRIDGE-5`; schedule `SEG-DIRECT-ESCAPE-4` to close at T+180 min |
| **04 · Recompute** | Inland reroutes; 10,700 feasible assignments; 1,800 honestly unresolved (`SHELTER_IN_PLACE_REQUIRED`) |
| **05 · Compare** | Impact Analytics view: `36.0% → 85.6%` (`+49.6 pp`, `+6,200` feasible assignments) under identical post-closure conditions |
| **06 · Authorize** | Explicit official approval of the current revision (`APPROVED_FOR_PUBLICATION`) |
| **07 · Communicate** | Show approved Citizen App guidance and mobile Field App offline reporting |

Use a clean, disposable demo database and keep external calls restricted to consented test recipients.

### Voice and SMS integration status

CallForRescue includes an optional **Exotel Voice API + App Bazaar** communication adapter (`backend/app/services/exotel_service.py`, `backend/app/api/routes.py`, `backend/app/api/demo.py`) with recipient registration, safety-gated voice dispatch, constant-time webhook token authentication, dynamic `GET /api/v1/communications/exotel/gather` JSON prompts, and `GET /api/v1/communications/exotel/passthru` DTMF acknowledgement handling.

**Verified live status (factual record):**
- **Outbound call & Gather callback**: Live calls to an opted-in test phone connected via Exotel App Bazaar flow `1405263`, and Exotel successfully fetched our authenticated `/api/v1/communications/exotel/gather` endpoint through a restricted HTTPS reverse proxy (`200 OK`, `application/json` payload containing the simulation disclaimer and approved zone message).
- **Dynamic TTS playback & DTMF acknowledgement**: On the Exotel trial account, calls disconnected ~1 second after Exotel received the `200 OK` Gather JSON, so end-to-end physical-phone TTS playback and keypad (`1`/`2`) acknowledgement remain unverified on the trial account pending Exotel TTS enablement. Automated integration tests (`backend/tests/integration/test_exotel_communications.py` and `test_demo_voice.py`) verify the contract, auth, and callback state transitions locally without placing external calls.
- **Custom SMS**: Disabled (`CUSTOM_EMERGENCY_SMS_UNAVAILABLE_DLT_40300`) due to Indian DLT template registration requirements on trial accounts.

---

## Technology

| Layer | Stack |
| --- | --- |
| Product | React 19, TypeScript, Vite, CSS |
| Geospatial | MapLibre GL JS, GeoJSON, OSM/OpenFreeMap contextual basemap |
| Offline | Progressive Web App, Service Worker, IndexedDB |
| API | Python 3.12+, FastAPI, Uvicorn, Pydantic v2 |
| Intelligence | Google Gemini SDK, structured output, bounded execution proposals |
| Optimization | NetworkX, NumPy, deterministic Python engines |
| Persistence | SQLAlchemy, SQLite (WAL mode) |
| Events | REST and Server-Sent Events (SSE), persisted replay |
| Quality | pytest, Ruff, mypy, Vitest, ESLint, TypeScript, Playwright, GitHub Actions |
| Optional communications | Exotel Voice API, App Bazaar IVR, restricted HTTPS callbacks |

OpenStreetMap is a contextual basemap. Operational routes and hazard overlays are scenario data, not validated real-world road or flood geometry.

---

## Automated evaluation

Run the automated evidence check from a clean checkout with Python 3.12:

```sh
python -m pip install -e ./contracts/python -e ./engines -e ./backend
python scripts/evaluate_scenario.py
```

The evaluator runs the integrated API, deterministic CHIEF fallback, four engines, and independent safety verifier in a disposable SQLite database. It prints JSON and exits with a nonzero status if any check fails. It covers population conservation, rerouting after a scheduled closure, isolation after a bridge blockage, official approval, and plan invalidation. See the [evaluation rubric](docs/EVALUATION.md) for expected results.

## Quickstart

Commands below are for Windows PowerShell. Requirements: Python 3.12+, Node.js (LTS matching `frontend/package-lock.json`), npm, and Git.

### 1. Install

```powershell
git clone https://github.com/Shubham-Chowdhury/CallForRescue.git
cd CallForRescue
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -e ./contracts/python -e './engines[dev]' -e './backend[dev]'
Set-Location frontend
npm ci
npx playwright install chromium
Set-Location ..
```

### 2. Configure environment variables

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Edit `backend/.env` locally (never commit `.env` files or secrets):

```dotenv
TTS_PROTOTYPE_MODE=true
TTS_ALLOW_LIVE_FORECAST_PUBLISH=false
TTS_SQLITE_DB_PATH=backend/data/tts_runtime.db
TTS_CORS_ORIGINS=["http://127.0.0.1:4173","http://localhost:4173","http://127.0.0.1:5173","http://localhost:5173"]

# Optional Gemini orchestration (leave unset for deterministic fallback):
# GEMINI_API_KEY=
# GEMINI_MODEL=

# Required for official approval (fails closed if unset):
TTS_OFFICIAL_TOKENS_JSON={"<unique-local-secret>":{"official_id":"OFF-IC-104","official_name":"Capt. R. Nair","official_role":"Incident Commander","can_approve":true}}

# Optional Exotel Voice API (never expose the entire backend publicly):
# EXOTEL_ACCOUNT_SID=
# EXOTEL_API_KEY=
# EXOTEL_API_TOKEN=
# EXOTEL_SUBDOMAIN=api.exotel.com
# EXOTEL_CALLER_ID=
# EXOTEL_APP_ID=
# EXOTEL_CALLBACK_BASE_URL=
# EXOTEL_WEBHOOK_TOKEN=
```

`frontend/.env`:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
VITE_PROTOTYPE_MODE=true
VITE_CONTRACT_VERSION=3.0.0
```

### 3. Run the backend

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --env-file backend/.env --host 127.0.0.1 --port 8000
```

Health check: `http://127.0.0.1:8000/api/v1/health` · Local OpenAPI docs: `http://127.0.0.1:8000/docs`.

### 4. Run the frontend

```powershell
Set-Location frontend
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```

Open `http://127.0.0.1:4173/` (or `http://127.0.0.1:5173/` with `npm run dev`) and select **Backend API (`/api/v1`)** in the Execution Mode selector.

### 5. Test

Stop local preview servers before running Playwright integration tests. Automated tests never place external telephone calls.

```powershell
.\.venv\Scripts\python.exe scripts/validate_foundation.py
.\.venv\Scripts\python.exe -m pytest backend/tests engines/tests -q
.\.venv\Scripts\python.exe -m ruff check backend engines contracts/python
.\.venv\Scripts\python.exe -m mypy contracts/python/tts_contracts engines/tts_engines backend/app
Set-Location frontend
npm run typecheck
npm run lint
npm test -- --run
npm run build
```

---

## Repository structure

```text
CallForRescue/
├── backend/          # FastAPI API, CHIEF orchestrator, providers, safety gate, SQLite persistence, Exotel adapter
├── engines/          # Deterministic hazard (ENG-01), routing (ENG-02), TTS (ENG-03), shelter allocation (ENG-04)
├── contracts/        # Shared Pydantic v2 models & exported JSON Schemas
├── frontend/         # COMMAND, CITIZEN, and FIELD React 19 + MapLibre + PWA experiences
├── data/             # Scenario inputs, geospatial overlays, verified benchmark & audit artifacts
├── fixtures/         # Contract fixtures and test inputs
├── docs/             # Architecture, PRD, decision log, product showcase, screenshots, AI development logs
├── scripts/          # Foundation & contract sync validation
└── .github/          # CI workflows and collaboration governance
```

| Documentation | Purpose |
| --- | --- |
| [Product Showcase](docs/PRODUCT_SHOWCASE.md) | All 10 live application screenshots |
| [Architecture](docs/ARCHITECTURE.md) | Frozen V3.0 system responsibilities and boundaries |
| [Decision Log](docs/DECISION_LOG.md) | Architecture decisions (ADRs) |
| [Product Requirements](docs/PRD.md) | Product scope and user journeys |
| [API Contracts](docs/API_CONTRACTS.md) | REST, SSE, and auth interface specifications |
| [Safety Policy](docs/SAFETY_POLICY.md) | Prototype safeguards and non-overridable invariants |
| [AI Development Logs](docs/ai_logs/) | Track-by-track AI-assisted implementation and verification logs |
| [Engineering Rules](AGENTS.md) | Collaborative development, ownership, and release discipline |

---

## Limitations & next steps

- Calibrate hazard arrival, traffic, and shelter assumptions against independently validated observations before considering real-world deployment.
- Replace synthetic operational topology with validated, jurisdiction-specific road and flood-inundation datasets.
- Expand household-level assignment, livestock/resource allocation, and multilingual accessibility coverage.
- Complete Exotel TTS enablement and physical-phone DTMF verification, plus DLT-approved SMS templates where required.
- Complete operational security, resilience, privacy, and emergency-authority integration reviews before any public use.

## Built with AI, accountable by design

CallForRescue was developed across three coordinated engineering tracks (**Intelligence & Backend**, **Deterministic Engines**, and **Product & Experience**) with explicit contract governance (`contracts/`), non-overridable safety verification (`AGT-07`), automated regression suites, and recorded AI-assisted development logs in [docs/ai_logs/](docs/ai_logs/).

### Contributors

- **Intelligence & Backend Track** (`dev/intelligence`) — CHIEF orchestrator, FastAPI contracts, SQLite persistence, safety verification gate, Exotel voice adapter.
- **Deterministic Engines Track** (`dev/engines`) — `ENG-01`..`ENG-04` hazard, time-dependent routing, Time-to-Safety, shelter allocation, and benchmark verification.
- **Product & Experience Track** (`dev/product`) — Command Workbench, MapLibre operational map, Citizen PWA, Field Ops offline reporting, and end-to-end verification.

---

<div align="center">

**Know the risk. Calculate the time. Reach safety.**

*CallForRescue · Time-to-Safety V3.0 · Simulation decision-support prototype*

</div>
