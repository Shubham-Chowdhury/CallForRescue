export interface VerifiedBenchmarkRow {
  benchmark_id: string;
  benchmark_scope: "STANDALONE_ENGINES_B6" | "HACKATHON_DEMO_V3";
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
 * Canonical standalone benchmark results from:
 * - `data/hackathon_demo_results.json` (`coastal-cyclone-demo-v3` before/after dynamic closure)
 * - `data/benchmark_results.json` (`coastal-cyclone-hist-01`, `flash-flood-sim-02`)
 * Kept strictly distinct from live integrated API metrics computed per active session run.
 */
export const VERIFIED_SYNTHETIC_BENCHMARKS: VerifiedBenchmarkRow[] = [
  {
    benchmark_id: "DEMO-V3-BEFORE-CLOSURE",
    benchmark_scope: "HACKATHON_DEMO_V3",
    strategy: "Time-to-Safety V3.0 (Demo V3 Baseline Before Closure)",
    scenario_scope: "coastal-cyclone-demo-v3 (no closures; dual shelters)",
    feasible_assigned_population: 12500,
    total_population: 12500,
    unresolved_population: 0,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "Deterministic baseline (eng-01..eng-04)",
    safety_verdict: "PASSED (12,500 / 12,500 feasible; 0 violations)",
  },
  {
    benchmark_id: "DEMO-V3-AFTER-CLOSURE-V3",
    benchmark_scope: "HACKATHON_DEMO_V3",
    strategy: "Time-to-Safety V3.0 (Demo V3 After Scheduled & Blocked Closures)",
    scenario_scope:
      "coastal-cyclone-demo-v3 (SEG-DIRECT-ESCAPE-4 @ T+180m, SEG-ESTUARY-BRIDGE-5 blocked)",
    feasible_assigned_population: 10700,
    total_population: 12500,
    unresolved_population: 1800,
    road_closure_violations: 0,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "Deterministic replan (eng-03-run-62d2939d3d68)",
    safety_verdict:
      "PASSED (ZONE-INLAND-02 detoured +30.6m; ZONE-ESTUARY-03 1,800 SIP, TTS null / prep 55.0m)",
  },
  {
    benchmark_id: "DEMO-V3-AFTER-CLOSURE-CONV",
    benchmark_scope: "HACKATHON_DEMO_V3",
    strategy: "Conventional Static Baseline (Demo V3 After Sudden Closure)",
    scenario_scope:
      "coastal-cyclone-demo-v3 (SEG-DIRECT-ESCAPE-4 @ T+180m, SEG-ESTUARY-BRIDGE-5 blocked)",
    feasible_assigned_population: 4500,
    total_population: 12500,
    unresolved_population: 8000,
    road_closure_violations: 6200,
    hazard_deadline_violations: 0,
    shelter_capacity_violations: 0,
    livestock_feasible_pct: null,
    measured_latency_ms: "0.604 ms (engine)",
    safety_verdict: "UNSAFE (6,200 road closure violations; 8,000 unresolved)",
  },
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
    measured_latency_ms: "1.398 ms (engine)",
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
    measured_latency_ms: "2.309 ms initial / 1.335 ms (engine)",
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
    measured_latency_ms: "0.67 ms initial / 0.67 ms (engine)",
    safety_verdict: "PASSED (3,100 isolated unresolved; 0 violations)",
  },
];
