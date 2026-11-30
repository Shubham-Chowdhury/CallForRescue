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

See [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/TASK_REGISTRY.md](docs/TASK_REGISTRY.md) for active Phase 01 starting tasks per track.
