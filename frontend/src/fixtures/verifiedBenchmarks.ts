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
 * Actual measured synthetic benchmark results exported in `data/benchmark_results.json`
 * (`origin/dev/engines` `d1cca17` + `origin/rc/v3.0-integrated` `f221c42`) and integrated
 * FastAPI `CHIEFCoordinator` + `EngineAdapter` acceptance runs.
 * All rows satisfy population conservation (`feasible + unresolved === total`), and
 * unmeasured metrics (`livestock_feasible_pct`) remain explicitly `null` (`N/A`).
 */
export const VERIFIED_SYNTHETIC_BENCHMARKS: VerifiedBenchmarkRow[] = [
  {
    benchmark_id: "B6-CONV-CYCLONE-CLOSURE",
    strategy: "Conventional Static Baseline (No Closure Lookahead)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: 4500,
    total_population: 10700,
    unresolved_population: 6200,
    road_closure_violations: 6200,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "1.302 ms (initial, no replanning)",
    safety_verdict: "UNSAFE (6,200 road closure violations)",
  },
  {
    benchmark_id: "B6-TTS-CYCLONE-CLOSURE",
    strategy: "Time-to-Safety V3.0 Engines (Time-Aware Dynamic Replanning)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: 10700,
    total_population: 10700,
    unresolved_population: 0,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "3.155 ms initial / 0.929 ms replanning",
    safety_verdict: "PASSED (100% feasible, 0 violations)",
  },
  {
    benchmark_id: "B6-TTS-FLOOD-ISOLATED",
    strategy: "Time-to-Safety V3.0 Engines (Fail-Closed Isolated Island Guard)",
    scenario_scope: "flash-flood-sim-02 (no open route from isolated island zone)",
    feasible_assigned_population: 5200,
    total_population: 8300,
    unresolved_population: 3100,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "0.529 ms initial / 0.529 ms replanning",
    safety_verdict: "PASSED (3,100 isolated unresolved; 0 violations)",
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
    measured_latency_ms: "53.64 ms (API + SQLite run)",
    safety_verdict: "PASSED (AGT-07 SAFE-01..06)",
  },
];
