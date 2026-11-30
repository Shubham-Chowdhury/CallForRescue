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

/**
 * Actual measured synthetic benchmark results executed against `rc/v3.0-integrated` (`418cc9e`)
 * using Developer B's B6 evaluator (`engines/tests/test_benchmarks.py`) and integrated FastAPI
 * `CHIEFCoordinator` + `EngineAdapter` pipeline. Unmeasured metrics (`livestock_feasible_pct`)
 * are explicitly `null` (`N/A`) and never interpolated.
 */
export const VERIFIED_SYNTHETIC_BENCHMARKS: VerifiedBenchmarkRow[] = [
  {
    benchmark_id: "B6-CONV-CYCLONE-MIX",
    strategy: "Conventional Static Baseline (No Closure Lookahead)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-COASTAL-LINK-1 closes T+40m)",
    feasible_assigned_population: 0,
    total_population: 10700,
    unresolved_population: 10700,
    road_closure_violations: 4500,
    hazard_deadline_violations: 6200,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "0.09 ms (engine median, n=5)",
    safety_verdict: "UNSAFE (10,700 violation exposures)",
  },
  {
    benchmark_id: "B6-TTS-CYCLONE-MIX",
    strategy: "Time-to-Safety V3.0 Engines (Fail-Closed Deadline Guard)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-COASTAL-LINK-1 closes T+40m)",
    feasible_assigned_population: 0,
    total_population: 10700,
    unresolved_population: 10700,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "0.18 ms (engine median, n=5)",
    safety_verdict: "ZERO VIOLATIONS (Fail-closed shelter-in-place)",
  },
  {
    benchmark_id: "RC-TTS-CYCLONE-FEAS",
    strategy: "Time-to-Safety V3.0 Integrated CHIEF + Engines",
    scenario_scope: "coastal-cyclone-hist-01 (severity=0.5, buffer=5.0m)",
    feasible_assigned_population: 6200,
    total_population: 10700,
    unresolved_population: 4500,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "53.64 ms (first API run w/ SQLite)",
    safety_verdict: "PASSED (AGT-07 SAFE-01..06)",
  },
  {
    benchmark_id: "RC-TTS-FLOOD-BLOCKED",
    strategy: "Time-to-Safety V3.0 Integrated CHIEF + Engines",
    scenario_scope: "flash-flood-sim-02 (severity=1.0, SEG-EMBANKMENT-ACCESS-1 blocked)",
    feasible_assigned_population: 0,
    total_population: 8300,
    unresolved_population: 8300,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "18.94 ms (API run w/ SQLite)",
    safety_verdict: "PASSED (100% escalated SHELTER_IN_PLACE_REQUIRED)",
  },
];
