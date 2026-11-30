# DATASET PROVENANCE & CALIBRATION METHODOLOGY

> **Project**: Time-to-Safety V3.0 (`CallForRescue`)  
> **Classification**: Synthetic Benchmark & Calibrated Simulation Data  
> **Status**: Frozen Phase 01 Baseline

---

## 1. Provenance Overview

All scenario datasets in `data/historical/` and `data/scenarios/` are **synthetic decision-support simulation benchmarks**.

| Scenario ID | Classification | Geographic Scope | Basis & Spatial Anchoring |
|---|---|---|---|
| `coastal-cyclone-hist-01` | Synthetic Benchmark | Subansiri River Basin & Estuary (Assam, India; ~27.48°N, 94.90°E) | Calibrated regional topology approximating Subansiri embankment geometries and settlement clusters. |
| `flash-flood-sim-02` | Synthetic Stress Model | Brahmaputra Basin Sector 4 (Guwahati / Kamrup, Assam; ~26.18°N, 91.73°E) | Synthetic cloudburst simulation with low island settlements and bridge cutoffs. |

---

## 2. Methodology & Generation

1. **Topological Graphs**:
   - Directed and multi-segment road edges generated using NetworkX topological layouts based on regional trunk highways (NH-15, NH-27 corridors) and rural embankment feeder roads.
   - Nodes represent evacuation staging junctions and designated relief campuses.
2. **Population & Vulnerability**:
   - Population headcounts and vulnerability ratios modeled on regional rural district census profiles.
   - Mobilization durations ($T_{\text{mob}}$: 15–35 min) and clearance durations ($T_{\text{clear}}$: 20–45 min) reflect rural transport availability constraints.
3. **Hazard Signals**:
   - Inundation arrivals ($T_{\text{impact}}$: 30–120 min) and peak surge metrics represent synthetic hydrograph curves for rapid-onset overtopping drills.
4. **Shelter Facilities**:
   - Total and available capacities reflect certified municipal polytechnic campuses, indoor stadiums, and high-ground schools.

---

## 3. Explicit Limitations & Prototype Boundary

- **No Official Real-Time Telemetry**: These datasets do not stream from active IMD (India Meteorological Department), CWC (Central Water Commission), or ASDMA (Assam State Disaster Management Authority) sensors.
- **Decision-Support Prototype Only**: Outputs must never be represented as active civil-defense advisories.
- **Licensing**: Released under the [Creative Commons Zero v1.0 Universal (CC0 1.0)](https://creativecommons.org/publicdomain/zero/1.0/) public domain dedication for research and algorithmic verification.
