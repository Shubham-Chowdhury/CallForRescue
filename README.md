# Time-to-Safety V3.0 (`CallForRescue`)

> **PROTOTYPE DECISION-SUPPORT SYSTEM**: Time-to-Safety V3.0 operates with historical or simulated disaster scenario data. Outputs must never be presented as verified real-world emergency forecasts. All evacuation advisories require independent automated safety verification and mandatory human official approval prior to publication.

---

## Overview

**Time-to-Safety V3.0** is a hierarchical multi-agent disaster intelligence and evacuation decision-support platform powered by **CHIEF** (*Central Hierarchical Intelligence & Evacuation Fusion Coordinator*).

The platform integrates:
- **Hierarchical CHIEF Multi-Agent Intelligence** (`DIV-01`..`DIV-05`, `AGT-01`..`AGT-08`)
- **Deterministic Computational Engines** (Hazard lead-time, Graph routing, Time-to-Safety margin calculation, Shelter allocation)
- **Pluggable Prediction Providers** (Historical replay, synthetic simulations, guarded adapter interfaces)
- **Independent Safety Verification Gate** (Non-overridable numeric lineage, capacity, and provenance enforcement)
- **Operator Command Workbench** (React + TypeScript console with mandatory human official approval workflow)

---

## Repository Status

- **Current Phase**: **Phase 00 — Collaborative Development Foundation**
- **Foundation Branch**: `chore/phase-00-foundation` (prepared for reviewed PR integration into `main`)
- **Application Implementation**: Intentionally deferred to Phase 01+ per Phase 00 contract-first governance.

---

## Monorepo Layout

```text
CallForRescue/
├── AGENTS.md                   # Mandatory engineering, safety & Git rules
├── README.md                   # Project overview & developer onboarding
├── .github/                    # CODEOWNERS, PR template, CI workflows
├── docs/                       # Frozen architecture, PRD, contracts, progress/handoff/AI logs
├── contracts/                  # Canonical Pydantic v2 models & exported JSON Schemas
├── fixtures/                   # Verified sample API request/response payloads
├── engines/                    # [Track: Engines] Deterministic computational engines
├── backend/                    # [Tracks: Intelligence + Product + Engine Adapters] FastAPI & CHIEF backend
├── frontend/                   # [Track: Product] React + TypeScript + Vite operator workbench
├── data/                       # [Track: Engines] Historical & synthetic scenario datasets
└── scripts/                    # Contract sync & Phase 00 foundation validation tools
```

---

## Parallel Developer Onboarding (3-Track Setup)

Once `chore/phase-00-foundation` is merged into `main`, each developer clones the repository and creates their assigned track branch:

```bash
git clone https://github.com/Shubham-Chowdhury/CallForRescue.git
cd CallForRescue
git checkout main
git pull origin main

# Developer 1 — Intelligence
git checkout -b dev/intelligence

# Developer 2 — Engines
git checkout -b dev/engines

# Developer 3 — Product
git checkout -b dev/product
```

Before starting any task, follow the **Mandatory Startup Protocol** in [AGENTS.md](AGENTS.md).

---

## Local Foundation Verification

```bash
# Validate repository structure, docs, contracts, JSON schema sync, and fixtures
python scripts/validate_foundation.py
```

---

## Release Candidate Startup & Deployment Procedure (`rc/v3.0-integrated`)

### 1. Install Dependencies
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -e ./contracts/python -e ./engines[dev] -e ./backend[dev]

cd frontend
npm install
cd ..
```

### 2. Configure Environment (`backend/.env` & `frontend/.env`)
- Copy `.env.example`, `backend/.env.example`, and `frontend/.env.example`.
- Set `TTS_OFFICIAL_TOKENS_JSON` in `backend/.env` (required for official approval; fails closed if unset):
  ```env
  TTS_PROTOTYPE_MODE=true
  TTS_ALLOW_LIVE_FORECAST_PUBLISH=false
  TTS_SQLITE_DB_PATH=backend/data/tts_runtime.db
  TTS_OFFICIAL_TOKENS_JSON={"demo-ic-token":{"official_id":"OFF-IC-104","official_name":"Capt. R. Nair","official_role":"Incident Commander","can_approve":true}}
  # Optional live Gemini orchestration (leave unset for deterministic fallback):
  # GEMINI_API_KEY=
  ```

### 3. Start Backend & Frontend
```powershell
# Terminal 1 — Integrated FastAPI + CHIEF + EngineAdapter + SQLite WAL
.\.venv\Scripts\uvicorn.exe app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Terminal 2 — Frontend Dev Server (or `npm run build` for production bundle)
cd frontend
npm run dev
```

### 4. Health Check & Restart/Recovery
```powershell
curl http://127.0.0.1:8000/api/v1/health
```
- **Deterministic Fallback**: If `GEMINI_API_KEY` is unset or unreachable, the backend automatically runs in `chief_deterministic_fallback` mode (`X-TTS-Execution-Mode: chief_deterministic_fallback`).
- **Restart & Recovery**: SQLite runs in WAL mode (`TTS_SQLITE_DB_PATH`). Restarting `uvicorn` preserves all persisted plans, world-state versions, execution events, and approval audit records. To reset local demo state cleanly, stop `uvicorn` and remove the runtime `.db` file before restarting.

### 5. Hackathon Demonstration Scenarios (Integrated Mode)
Switch **Execution Mode** in the top bar from `Fixture Mock` to `Live Backend (/api/v1)`:
1. **Scenario 1 — Feasible Evacuation**: Select preset `1. Feasible Evacuation` (`coastal-cyclone-hist-01`, severity `0.5`, buffer `5.0m`) → **Launch Simulation Scenario**. Inspect **Operational Map**, **CHIEF Console** (SSE replay + 5 divisions), **Evacuation & Receipts** (`ZONE-INLAND-02` `+30.6 min SAFE_MARGIN`), **Shelters** (`SHLT-HIGH-GROUND-01`), then submit unauthorized token (`401 UNAUTHORIZED_OFFICIAL`) followed by `demo-ic-token` in **Safety & Approvals** (`APPROVED_FOR_PUBLICATION`).
2. **Scenario 2 — Dynamic Road Closure & World-State Invalidation**: Advance world state via `POST /api/v1/scenarios/coastal-cyclone-hist-01/world-state` blocking `SEG-DIRECT-ESCAPE-4`, verifying prior approved plans become ineligible (`409 STALE_OR_EXPIRED_PLAN`) and household guidance is withdrawn.
3. **Scenario 3 — Independent Safety Rejection**: Select preset `3. Safety Gate Rejected` (`flash-flood-sim-02`, severity `1.0`, `SEG-EMBANKMENT-ACCESS-1` blocked) → **Launch Simulation Scenario**. Verify backend `SafetyVerifier` (`AGT-07`) and `SHELTER_IN_PLACE_REQUIRED` escalation cannot be bypassed by CHIEF or official approval.

See [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/TASK_REGISTRY.md](docs/TASK_REGISTRY.md) for active task tracking.
