# Time-to-Safety V3.0 — Frontend Design System & UI/UX Specification

**Owner**: Product Track (`dev/product`, Developer C)  
**Status**: Phase 01 Baseline (`PRD-103`)  
**Stack**: React 19 + TypeScript 5 (Strict) + Vite 6 + Lucide React

---

## 1. Visual & Operational Philosophy

Time-to-Safety V3.0 (`CallForRescue`) is a **high-reliability geospatial emergency decision-support platform** — not a generic consumer dashboard. Every surface prioritizes rapid situational scanability, strict provenance transparency, and zero ambiguity between verified data, simulated drills, and safety-blocked outputs.

### Core Principles
1. **Map-First & Hierarchy-Driven**: Clear 2-column command grid (scenario controls / zone summary / safety gate) designed to scale directly into the full MapLibre GL JS Command Centre (`PRD-301`).
2. **Restrained Operational Palette**: Neutral slate command surfaces (`#f8fafc` canvas, `#ffffff` elevated panels, `#0f172a` header bar) keep focus on life-safety signals.
3. **Zero False Route Safety Signals**: Green is **never** used to imply a route is guaranteed safe. Verified positive states use **teal (`#0f766e`)** paired with explicit text labels (`SAFE_MARGIN`, `SAFETY_CHECK_PASSED`).
4. **Never Color Alone**: Every severity, lifecycle, and evacuation status combines a distinct **Lucide icon**, **high-contrast text badge**, and **`aria-label`**.
5. **Persistent Prototype & Provenance Guardrail**: Whenever `is_simulated` or prototype mode is active, a non-dismissible top banner (`role="alert"`) displays the canonical disclaimer and active data adapter (`FIXTURE MOCK` vs `LIVE API`).

---

## 2. Color Tokens (`frontend/src/styles/tokens.css`)

| Token | Hex | Semantic Usage |
|---|---|---|
| `--tts-bg-canvas` | `#f1f5f9` | Application background canvas |
| `--tts-bg-surface` | `#ffffff` | Primary cards, tables, panels |
| `--tts-bg-command` | `#0f172a` | Top command header & high-contrast bars |
| `--tts-border-subtle` | `#cbd5e1` | Panel borders & table dividers |
| `--tts-text-primary` | `#0f172a` | Primary headings and body copy |
| `--tts-text-muted` | `#475569` | Secondary metadata and timestamps |
| `--tts-critical` | `#b91c1c` | `SAFETY_CHECK_BLOCKED`, `CRITICAL_DEFICIT`, `SHELTER_IN_PLACE_REQUIRED`, closed roads |
| `--tts-critical-bg` | `#fef2f2` | Critical alert surface |
| `--tts-warning` | `#b45309` | `TIGHT_MARGIN`, `PENDING_OFFICIAL_APPROVAL`, prototype/simulation banner |
| `--tts-warning-bg` | `#fffbeb` | Warning / simulation disclaimer surface |
| `--tts-verified` | `#0f766e` | `SAFE_MARGIN`, `SAFETY_CHECK_PASSED`, `APPROVED_FOR_PUBLICATION` |
| `--tts-verified-bg` | `#f0fdfa` | Verified positive status surface |
| `--tts-info` | `#1d4ed8` | `ENGINE_COMPUTED`, primary interactive actions |

---

## 3. Typography & Tabular Precision

- **UI Sans**: `"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (supports Unicode Latin, Assamese `অসমীয়া`, and Bodo scripts cleanly).
- **Monospace**: `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` for `plan_id`, `calculation_ref`, `zone_id`, and `rule_id`.
- **Tabular Numerals**: All `T_impact`, `T_safety`, `safety_margin_minutes`, capacity counts, and utilization ratios use `font-variant-numeric: tabular-nums`.

---

## 4. Multi-Experience Shell Architecture

All three user experiences live inside one shared React application shell (`AppShell.tsx`) sharing design tokens, contract types, and API adapters:
1. **District Command Centre**: Active in Phase 01 (`PRD-103`) with Scenario Catalog, Launcher, Zone TTS Preview, and Safety Gate Preview; expands in `PRD-301`/`PRD-302` to Operational Map, CHIEF Console, Evacuation/Shelter/Livestock registries, Approvals, Communications, and Analytics.
2. **Household Portal (Preview)**: Mobile-first low-bandwidth view scaffolded with accessible touch targets (`>= 44px`), clear expiry/sync disclaimers, and Phase 03/offline PWA integration hooks.
3. **Field Operations (Preview)**: Mobile-first volunteer & shelter staff scaffolded for road closure, damage, and occupancy reporting with explicit pending-verification semantics.

---

## 5. Accessibility Checklist

- Skip-to-main-content keyboard link.
- Explicit `<label>` associations for every form input and filter.
- `focus-visible` `2px` high-contrast outline on all interactive elements.
- `prefers-reduced-motion: reduce` support disabling transitions.
- Semantic landmarks (`<header>`, `<nav>`, `<main>`, `role="alert"`, `aria-live="polite"`).
