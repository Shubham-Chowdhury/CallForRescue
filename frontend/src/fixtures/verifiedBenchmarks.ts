export interface VerifiedBenchmarkRow {
  benchmark_id: string;
  benchmark_scope: "STANDALONE_ENGINES_B6";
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
 * Latest verified standalone engine benchmark results exported by Developer B
 * in `data/benchmark_results.json` (`origin/dev/engines` `579a33d`, `generated_at:
 * 2026-11-30T15:49:03Z`). Kept strictly distinct from live integrated API metrics,
 * which are computed dynamically per active plan and measured HTTP round-trip (`C16`).
 */
export const VERIFIED_SYNTHETIC_BENCHMARKS: VerifiedBenchmarkRow[] = [
  {
    benchmark_id: "B6-CONV-CYCLONE-CLOSURE",
    benchmark_scope: "STANDALONE_ENGINES_B6",
    strategy: "Conventional Static Baseline (Standalone B6 Comparator)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: 4500,
    total_population: 10700,
    unresolved_population: 6200,
    road_closure_violations: 6200,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "1.398 ms (initial engine solve)",
    safety_verdict: "UNSAFE (6,200 road closure violations)",
  },
  {
    benchmark_id: "B6-TTS-CYCLONE-CLOSURE",
    benchmark_scope: "STANDALONE_ENGINES_B6",
    strategy: "Time-to-Safety V3.0 Engines (Standalone Time-Aware Replanning)",
    scenario_scope: "coastal-cyclone-hist-01 (SEG-DIRECT-ESCAPE-4 closes T+180m)",
    feasible_assigned_population: 10700,
    total_population: 10700,
    unresolved_population: 0,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "2.309 ms initial / 1.335 ms replanning",
    safety_verdict: "PASSED (100% feasible, 0 violations)",
  },
  {
    benchmark_id: "B6-TTS-FLOOD-ISOLATED",
    benchmark_scope: "STANDALONE_ENGINES_B6",
    strategy: "Time-to-Safety V3.0 Engines (Standalone Fail-Closed Isolated Guard)",
    scenario_scope: "flash-flood-sim-02 (isolated ZONE-SOUTH-ISLAND-B)",
    feasible_assigned_population: 5200,
    total_population: 8300,
    unresolved_population: 3100,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "0.67 ms initial / 0.67 ms replanning",
    safety_verdict: "PASSED (3,100 isolated unresolved; 0 violations)",
  },
];
