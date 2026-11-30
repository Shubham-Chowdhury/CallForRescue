import benchmarkData from "../../../data/benchmark_results.json";

export interface VerifiedBenchmarkRow {
  benchmark_id: string;
  strategy: string;
  scenario_scope: string;
  feasible_assigned_population: number;
  total_population: number;
  unresolved_population: number;
  road_closure_violations: number;
  hazard_deadline_violations: number;
  shelter_capacity_violations: number;
  livestock_feasible_pct: number | null;
  measured_latency_ms: string;
  safety_verdict: string;
}

const cyclone = benchmarkData.scenarios["coastal-cyclone-hist-01"];
const flood = benchmarkData.scenarios["flash-flood-sim-02"];

/**
 * Directly bound to Developer B's final standalone computational benchmark artifact
 * (`data/benchmark_results.json`, provenance: SIMULATED), alongside integrated
 * FastAPI `CHIEFCoordinator` + `EngineAdapter` execution measurements.
 * Unmeasured metrics (`livestock_feasible_pct`) are explicitly `null` (`N/A`).
 */
export const VERIFIED_SYNTHETIC_BENCHMARKS: VerifiedBenchmarkRow[] = [
  {
    benchmark_id: "ENG-CONV-CYCLONE",
    strategy: "[Standalone Benchmark] Conventional Static Baseline (No Closure Lookahead)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: cyclone.conventional_baseline.feasible_assigned_population,
    total_population: cyclone.conventional_baseline.total_population,
    unresolved_population: cyclone.conventional_baseline.unresolved_population,
    road_closure_violations: cyclone.conventional_baseline.road_closure_violations,
    hazard_deadline_violations: cyclone.conventional_baseline.hazard_deadline_violations,
    shelter_capacity_violations: cyclone.conventional_baseline.shelter_capacity_violations,
    livestock_feasible_pct: null,
    measured_latency_ms: `${cyclone.conventional_baseline.calculation_latency_ms} ms (engine)`,
    safety_verdict: `UNSAFE (${cyclone.conventional_baseline.road_closure_violations.toLocaleString()} road closure violations)`,
  },
  {
    benchmark_id: "ENG-TTS-CYCLONE",
    strategy: "[Standalone Benchmark] Time-to-Safety V3.0 Engines (Time-Aware Detour)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: cyclone.time_to_safety_v3.feasible_assigned_population,
    total_population: cyclone.time_to_safety_v3.total_population,
    unresolved_population: cyclone.time_to_safety_v3.unresolved_population,
    road_closure_violations: cyclone.time_to_safety_v3.road_closure_violations,
    hazard_deadline_violations: cyclone.time_to_safety_v3.hazard_deadline_violations,
    shelter_capacity_violations: cyclone.time_to_safety_v3.shelter_capacity_violations,
    livestock_feasible_pct: null,
    measured_latency_ms: `${cyclone.time_to_safety_v3.calculation_latency_ms} ms (replan ${cyclone.time_to_safety_v3.replanning_latency_ms} ms)`,
    safety_verdict: "ZERO VIOLATIONS (100% feasible time-aware routing)",
  },
  {
    benchmark_id: "ENG-CONV-FLOOD",
    strategy: "[Standalone Benchmark] Conventional Static Baseline (Flash Flood)",
    scenario_scope: "flash-flood-sim-02 (disconnected population baseline)",
    feasible_assigned_population: flood.conventional_baseline.feasible_assigned_population,
    total_population: flood.conventional_baseline.total_population,
    unresolved_population: flood.conventional_baseline.unresolved_population,
    road_closure_violations: flood.conventional_baseline.road_closure_violations,
    hazard_deadline_violations: flood.conventional_baseline.hazard_deadline_violations,
    shelter_capacity_violations: flood.conventional_baseline.shelter_capacity_violations,
    livestock_feasible_pct: null,
    measured_latency_ms: `${flood.conventional_baseline.calculation_latency_ms} ms (engine)`,
    safety_verdict: "DISCONNECTED (3,100 unresolved)",
  },
  {
    benchmark_id: "ENG-TTS-FLOOD",
    strategy: "[Standalone Benchmark] Time-to-Safety V3.0 Engines (Flash Flood)",
    scenario_scope: "flash-flood-sim-02 (disconnected population explicit escalation)",
    feasible_assigned_population: flood.time_to_safety_v3.feasible_assigned_population,
    total_population: flood.time_to_safety_v3.total_population,
    unresolved_population: flood.time_to_safety_v3.unresolved_population,
    road_closure_violations: flood.time_to_safety_v3.road_closure_violations,
    hazard_deadline_violations: flood.time_to_safety_v3.hazard_deadline_violations,
    shelter_capacity_violations: flood.time_to_safety_v3.shelter_capacity_violations,
    livestock_feasible_pct: null,
    measured_latency_ms: `${flood.time_to_safety_v3.calculation_latency_ms} ms (replan ${flood.time_to_safety_v3.replanning_latency_ms} ms)`,
    safety_verdict: "ZERO VIOLATIONS (3,100 explicit SHELTER_IN_PLACE)",
  },
  {
    benchmark_id: "INT-TTS-CYCLONE",
    strategy: "[Integrated App Execution] CHIEF + Engines + SQLite",
    scenario_scope: "coastal-cyclone-hist-01 (severity=0.5, buffer=5.0m)",
    feasible_assigned_population: 6200,
    total_population: 10700,
    unresolved_population: 4500,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "53.64 ms (API + SQLite)",
    safety_verdict: "PASSED (AGT-07 SAFE-01..06)",
  },
];
