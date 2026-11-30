# AGENTS.md — Mandatory Collaborative Development & Safety Protocol

> **Project**: Time-to-Safety V3.0 (`CallForRescue`)  
> **Status**: Phase 00 — Collaborative Development Foundation  
> **Applies To**: All human developers and all Antigravity AI engineering instances working on this repository.

---

## 1. Mandatory Startup Protocol (Run Before Any Task)

Every developer and Antigravity instance **MUST** execute the following sequence before writing or modifying any code:

1. Inspect the current Git branch and working tree (`git status`, `git branch -a`).
2. Fetch the latest remote repository state (`git fetch --all --prune`).
3. Read `AGENTS.md` (this file).
4. Read `docs/MASTER_PLAN.md`.
5. Read `docs/ARCHITECTURE.md` (frozen V3.0 specification).
6. Read `docs/PRD.md`.
7. Read `docs/ROADMAP.md`.
8. Read `docs/TASK_REGISTRY.md`.
9. Read `docs/API_CONTRACTS.md` and `docs/DATA_CONTRACTS.md`.
10. Read `docs/SAFETY_POLICY.md` and `docs/DECISION_LOG.md`.
11. Read `docs/INTEGRATION_STATUS.md` and the latest progress and handoff files from all three tracks:
    - `docs/progress/PROGRESS_INTELLIGENCE.md`, `docs/handoffs/HANDOFF_INTELLIGENCE.md`
    - `docs/progress/PROGRESS_ENGINES.md`, `docs/handoffs/HANDOFF_ENGINES.md`
    - `docs/progress/PROGRESS_PRODUCT.md`, `docs/handoffs/HANDOFF_PRODUCT.md`
    *(Inspect remote track branches via `git show origin/<branch>:<path>` when updates have not yet merged into `main`.)*
12. Inspect the actual implementation, tests, schemas, fixtures, and recent commits (`git log -n 10 --oneline`).
13. Identify completed tasks, unfinished tasks, dependencies, and blockers.

**Never assume a module is missing or completed without verifying the repository directly.**

---

## 2. Frozen Architecture Rules

The approved architecture is **Time-to-Safety V3.0** (`docs/ARCHITECTURE.md`). All contributors must preserve:

1. **Hierarchical CHIEF Orchestration**: `AGT-01` (`chief_coordinator`) orchestrates the five Intelligence Divisions without bypassing deterministic engines or safety verification.
2. **Eight Core Agent Roles**: `AGT-01` through `AGT-08` as defined in `docs/ARCHITECTURE.md` and `contracts/python/tts_contracts/agents.py`.
3. **Five Intelligence Divisions**: `DIV-01` through `DIV-05`.
4. **Deterministic Computational Engines**: `ENG-01` (Hazard), `ENG-02` (Routing), `ENG-03` (Time-to-Safety Margin), `ENG-04` (Shelter Allocation).
5. **Pluggable Prediction Providers**: Standardized `PredictionProvider` abstraction supporting historical replay, synthetic simulation, and guarded external adapters.
6. **Independent Safety Verification**: `AGT-07` (`safety_verifier`) and `backend/app/safety/` operate as a non-overridable gate.
7. **Mandatory Human Official Approval**: `PENDING_OFFICIAL_APPROVAL -> APPROVED_FOR_PUBLICATION` requires explicit authorized human action; AI agents cannot publish plans.

**Do not redesign the architecture, change the technology stack, or introduce new dependencies without proposing an ADR in `docs/DECISION_LOG.md` and receiving cross-track approval.**

---

## 3. Strict Track Ownership & Boundary Rules

Three developers work concurrently on dedicated branches with **strictly disjoint write ownership**:

| Track | Assigned Branch | Owned Directories & Files |
|---|---|---|
| **Intelligence** | `dev/intelligence` | `backend/app/chief/**`, `backend/app/divisions/**`, `backend/app/agents/**`, `backend/app/providers/**`, `backend/app/safety/**`, `backend/tests/intelligence/**`, `docs/progress/PROGRESS_INTELLIGENCE.md`, `docs/handoffs/HANDOFF_INTELLIGENCE.md`, `docs/ai_logs/AI_LOG_INTELLIGENCE.md` |
| **Engines** | `dev/engines` | `engines/**`, `backend/app/engine_adapters/**`, `data/**`, `docs/progress/PROGRESS_ENGINES.md`, `docs/handoffs/HANDOFF_ENGINES.md`, `docs/ai_logs/AI_LOG_ENGINES.md` |
| **Product** | `dev/product` | `backend/app/main.py`, `backend/app/core/**`, `backend/app/api/**`, `backend/app/services/**`, `backend/tests/api/**`, `frontend/**`, `docs/progress/PROGRESS_PRODUCT.md`, `docs/handoffs/HANDOFF_PRODUCT.md`, `docs/ai_logs/AI_LOG_PRODUCT.md` |

### Protected Shared Paths (No Unilateral Edits on Feature Branches)

The following files are shared governance/contract assets and require cross-track agreement, a logged handoff or ADR, and PR review before merging into `main`:

- `AGENTS.md`, `README.md`, `.github/**`, `.gitignore`, `.env.example`
- `docs/MASTER_PLAN.md`, `docs/ARCHITECTURE.md`, `docs/PRD.md`, `docs/ROADMAP.md`, `docs/TASK_REGISTRY.md`
- `docs/API_CONTRACTS.md`, `docs/DATA_CONTRACTS.md`, `docs/SAFETY_POLICY.md`, `docs/DECISION_LOG.md`, `docs/INTEGRATION_STATUS.md`
- `contracts/**`, `fixtures/**`, `scripts/**`
- Package manifests (`contracts/python/pyproject.toml`, `engines/pyproject.toml`, `backend/pyproject.toml`, `frontend/package.json`)

If your track requires a change in another track's module or in shared contracts:
1. **Do NOT edit another developer's owned files.**
2. **Do NOT silently modify shared contracts.**
3. Write an explicit request in your track's `docs/handoffs/HANDOFF_<TRACK>.md` specifying:
   - Target track / owner
   - Required change & rationale
   - Affected contract/interface
   - Priority (`P0-Blocker`, `P1-High`, `P2-Normal`)

---

## 4. Per-Task Development Protocol

For every task:
1. Verify Task ID and ownership in `docs/TASK_REGISTRY.md`.
2. Inspect dependencies, upstream contracts, and existing tests.
3. Formulate a focused implementation plan before editing.
4. Implement within your authorized directories while preserving interface signatures.
5. Add or update unit/contract tests covering happy paths, edge cases, and safety invariants.
6. Run the applicable test and validation suite (`python scripts/validate_foundation.py`, track `pytest`, or `npm test`).
7. Record **actual observed** test results and any unresolved blockers—never fabricate passing runs or benchmarks.
8. Update your track's:
   - `docs/progress/PROGRESS_<TRACK>.md`
   - `docs/handoffs/HANDOFF_<TRACK>.md` (whenever downstream/upstream coordination is needed)
   - `docs/ai_logs/AI_LOG_<TRACK>.md`
9. Commit and push only to your assigned branch.

**Never mark a task `DONE` if required tests have not passed.**

---

## 5. Git Collaboration Rules

- **NEVER** commit or push directly to `main`.
- **NEVER** force-push (`git push --force`), perform destructive resets (`git reset --hard` on shared history), or overwrite another developer's changes.
- **NEVER** resolve cross-ownership merge conflicts silently without cross-track review.
- Read peer progress directly from `origin/dev/<track>` when changes are not yet on `main`.
- All integration into `main` happens exclusively via reviewed Pull Requests with passing CI checks.

---

## 6. Non-Negotiable Safety Rules

1. Time-to-Safety V3.0 is a **decision-support prototype** operating with **historical or simulated data**.
2. **Never** represent simulated or historical replay output as verified real-world forecasts.
3. **LLMs MUST NEVER invent** risk scores, evacuation deadlines, Time-to-Safety values, hazard arrival times, shelter capacities, population counts, or route availability.
4. **All critical calculations MUST execute in deterministic computational tools** (`engines/`), tagged with a verifiable `engine_run_id` / `calculation_ref`.
5. **Mandatory safety verification (`AGT-07` / `backend/app/safety/`) CANNOT be overridden** by `CHIEF`, any division agent, or an automated API flag.
6. **Publication requires authorized human official approval** (`APPROVED_FOR_PUBLICATION`) recorded with official identity, timestamp, and rationale.

---

## 7. Required Task Completion Report Format

Every completed engineering task must report:
- **Task IDs completed**
- **Features implemented**
- **Files modified**
- **Test results** (exact commands and observed outputs)
- **Dependencies**
- **Blockers**
- **Handoff requirements**
- **Commit and branch**
- **Next recommended task**
