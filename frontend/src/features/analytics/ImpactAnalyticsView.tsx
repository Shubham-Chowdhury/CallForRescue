import {
  Activity,
  Cpu,
  Database,
  FileCheck2,
  Info,
  Layers,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import {
  VERIFIED_SYNTHETIC_BENCHMARKS,
  type VerifiedBenchmarkRow,
} from "../../fixtures/verifiedBenchmarks";
import type { EvacuationPlanResponse } from "../../types/contracts";
import { evaluateZoneTimingSemantics } from "../../utils/timingSemantics";

export interface ImpactAnalyticsViewProps {
  activePlan: EvacuationPlanResponse | null;
  selectedScenarioId?: string;
  lastScenarioLatencyMs?: number | null;
}

interface MatchedBenchmarkPair {
  scenarioId: string;
  scenarioTitle: string;
  conditionsLabel: string;
  conventional: VerifiedBenchmarkRow;
  callForRescue: VerifiedBenchmarkRow;
  convPct: number;
  cfrPct: number;
  improvementPp: number;
  additionalFeasible: number;
}

function resolveEquivalentBenchmarkPair(
  scenarioId: string | null | undefined
): MatchedBenchmarkPair | null {
  if (!scenarioId) return null;

  // Match equivalent scenario conditions strictly from verified benchmark artifact rows
  const matchingRows = VERIFIED_SYNTHETIC_BENCHMARKS.filter((row) =>
    row.scenario_scope.toLowerCase().includes(scenarioId.toLowerCase())
  );
  if (matchingRows.length < 2) return null;

  const conventional = matchingRows.find((r) =>
    r.strategy.toLowerCase().includes("conventional")
  );
  const callForRescue = matchingRows.find(
    (r) =>
      r.strategy.toLowerCase().includes("time-to-safety") &&
      (r.benchmark_id.includes("AFTER-CLOSURE") ||
        r.benchmark_id.includes("CYCLONE-CLOSURE"))
  );

  if (
    !conventional ||
    !callForRescue ||
    conventional.total_population !== callForRescue.total_population ||
    conventional.total_population <= 0
  ) {
    return null;
  }

  const convPct = Number(
    (
      (conventional.feasible_assigned_population /
        conventional.total_population) *
      100
    ).toFixed(1)
  );
  const cfrPct = Number(
    (
      (callForRescue.feasible_assigned_population /
        callForRescue.total_population) *
      100
    ).toFixed(1)
  );
  const improvementPp = Number((cfrPct - convPct).toFixed(1));
  const additionalFeasible =
    callForRescue.feasible_assigned_population -
    conventional.feasible_assigned_population;

  return {
    scenarioId,
    scenarioTitle: scenarioId,
    conditionsLabel: callForRescue.scenario_scope,
    conventional,
    callForRescue,
    convPct,
    cfrPct,
    improvementPp,
    additionalFeasible,
  };
}

export function ImpactAnalyticsView({
  activePlan,
  selectedScenarioId = "",
  lastScenarioLatencyMs = null,
}: ImpactAnalyticsViewProps) {
  const effectiveScenarioId = activePlan?.scenario_id ?? selectedScenarioId;
  const topology = useMemo(
    () => getScenarioTopology(effectiveScenarioId),
    [effectiveScenarioId]
  );

  const benchmarkPair = useMemo(
    () => resolveEquivalentBenchmarkPair(effectiveScenarioId),
    [effectiveScenarioId]
  );

  // Zone-wise safety margin data strictly from actual activePlan ENG-03 results
  const zoneMargins = useMemo(() => {
    if (!activePlan) return [];
    const items = activePlan.zone_tts_results.map((tts) => {
      const timing = evaluateZoneTimingSemantics(
        tts,
        activePlan.route_assessments,
        activePlan.shelter_allocations,
        activePlan.division_assessments
      );
      const topoZone = topology?.zones.find((z) => z.zone_id === tts.zone_id);
      const isFeasible =
        !timing.isInfeasible &&
        timing.isTimingAvailable &&
        tts.safety_margin_minutes !== null;
      return {
        zoneId: tts.zone_id,
        label: topoZone?.name ?? tts.zone_id,
        isFeasible,
        marginMinutes: isFeasible ? tts.safety_margin_minutes : null,
        status: tts.evacuation_status,
      };
    });
    const maxAbsMargin = Math.max(
      45,
      ...items.map((i) =>
        i.marginMinutes !== null ? Math.abs(i.marginMinutes) : 0
      )
    );
    return items.map((item) => ({
      ...item,
      barPct:
        item.marginMinutes !== null
          ? Math.min(100, Math.max(6, (Math.abs(item.marginMinutes) / maxAbsMargin) * 100))
          : 0,
    }));
  }, [activePlan, topology]);

  const activeUnresolved = useMemo(() => {
    if (!activePlan) return null;
    const zoneIds = Array.from(
      new Set(activePlan.shelter_allocations.map((a) => a.zone_id))
    );
    return zoneIds.reduce((sum, zId) => {
      const maxOverflow = activePlan.shelter_allocations
        .filter((a) => a.zone_id === zId)
        .reduce((m, a) => Math.max(m, a.unassigned_overflow), 0);
      return sum + maxOverflow;
    }, 0);
  }, [activePlan]);

  return (
    <section
      className="tts-anly-page"
      aria-label="Impact analytics workspace"
    >
      {/* 1. Compact Editorial Header */}
      <header className="tts-anly-header">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              flexWrap: "wrap",
            }}
          >
            <h2 className="tts-anly-header__title">IMPACT ANALYTICS</h2>
            {activePlan ? (
              <LifecycleStatusBadge
                status={activePlan.lifecycle_status}
                invalidated={Boolean(activePlan.invalidated_at)}
              />
            ) : null}
            <span className="tts-badge tts-badge--warning mono">
              SIMULATION BENCHMARK · NOT REAL-WORLD OUTCOMES
            </span>
          </div>
          <p className="tts-anly-header__sub">
            Side-by-side verified benchmark comparison and computed zone safety
            margins.
          </p>
        </div>
        {lastScenarioLatencyMs !== null ? (
          <span className="tts-badge tts-badge--info mono">
            Live Session API: {lastScenarioLatencyMs} ms
          </span>
        ) : null}
      </header>

      {/* 2. Primary Split Workspace (70% Visualizations / 30% Benchmark Evidence Sidebar) */}
      <div className="tts-anly-workspace">
        <div className="tts-anly-main">
          {/* Primary Visualization: Conventional vs CallForRescue */}
          {benchmarkPair ? (
            <section
              className="tts-anly-compare-section"
              aria-label="Conventional vs CallForRescue benchmark comparison"
            >
              <div className="tts-anly-compare-grid">
                {/* Conventional Baseline Card */}
                <div className="tts-anly-card tts-anly-card--conv">
                  <div className="tts-anly-card__head">
                    <Layers size={18} aria-hidden="true" />
                    <div>
                      <div className="tts-anly-card__title">
                        CONVENTIONAL EVACUATION PLANNING
                      </div>
                      <div className="tts-anly-card__sub mono">
                        BASELINE (STATIC PLANNER)
                      </div>
                    </div>
                  </div>

                  <div className="tts-anly-card__hero">
                    <span className="tts-anly-card__ratio">
                      {benchmarkPair.conventional.feasible_assigned_population.toLocaleString()}{" "}
                      <span className="tts-anly-card__denom">
                        / {benchmarkPair.conventional.total_population.toLocaleString()}
                      </span>
                    </span>
                    <span className="tts-anly-pct tts-anly-pct--orange mono">
                      {benchmarkPair.convPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="tts-anly-card__caption mono">
                    FEASIBLE ASSIGNMENTS
                  </div>

                  <div className="tts-anly-bar">
                    <div
                      className="tts-anly-bar__fill tts-anly-bar__fill--orange"
                      style={{ width: `${benchmarkPair.convPct}%` }}
                    />
                  </div>
                </div>

                {/* CallForRescue Optimized Card */}
                <div className="tts-anly-card tts-anly-card--cfr">
                  <div className="tts-anly-card__head">
                    <Activity
                      size={18}
                      aria-hidden="true"
                      style={{ color: "var(--tts-signal-orange)" }}
                    />
                    <div>
                      <div className="tts-anly-card__title">CALLFORRESCUE</div>
                      <div className="tts-anly-card__sub mono">
                        TIME-AWARE REPLANNING (ENG-01..ENG-04)
                      </div>
                    </div>
                  </div>

                  <div className="tts-anly-card__hero">
                    <span className="tts-anly-card__ratio">
                      {benchmarkPair.callForRescue.feasible_assigned_population.toLocaleString()}{" "}
                      <span className="tts-anly-card__denom">
                        / {benchmarkPair.callForRescue.total_population.toLocaleString()}
                      </span>
                    </span>
                    <span className="tts-anly-pct tts-anly-pct--green mono">
                      {benchmarkPair.cfrPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="tts-anly-card__caption mono">
                    FEASIBLE ASSIGNMENTS
                  </div>

                  <div className="tts-anly-bar">
                    <div
                      className="tts-anly-bar__fill tts-anly-bar__fill--green"
                      style={{ width: `${benchmarkPair.cfrPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Bold Delta Strip */}
              <div className="tts-anly-delta-banner">
                <span className="tts-anly-delta-banner__val">
                  +{benchmarkPair.additionalFeasible.toLocaleString()}
                </span>
                <span className="tts-anly-delta-banner__sep" aria-hidden="true" />
                <span className="tts-anly-delta-banner__txt">
                  ADDITIONAL FEASIBLE ASSIGNMENTS (+
                  {benchmarkPair.improvementPp.toFixed(1)} PERCENTAGE POINTS)
                </span>
              </div>

              {/* Compact Operational Impact Metric Strip */}
              <div
                className="tts-anly-impact-strip"
                role="region"
                aria-label="Operational impact summary"
              >
                <div className="tts-anly-impact-tile">
                  <span className="tts-anly-impact-tile__val tts-anly-impact-tile__val--green">
                    +{benchmarkPair.additionalFeasible.toLocaleString()}
                  </span>
                  <span className="tts-anly-impact-tile__lbl">
                    Additional Feasible Assignments
                  </span>
                </div>

                <div className="tts-anly-impact-tile">
                  <span
                    className={`tts-anly-impact-tile__val ${
                      benchmarkPair.callForRescue.unresolved_population > 0
                        ? "tts-anly-impact-tile__val--orange"
                        : "tts-anly-impact-tile__val--green"
                    }`}
                  >
                    {benchmarkPair.callForRescue.unresolved_population.toLocaleString()}
                  </span>
                  <span className="tts-anly-impact-tile__lbl">
                    Unresolved Population
                  </span>
                </div>

                <div className="tts-anly-impact-tile">
                  <span className="tts-anly-impact-tile__val tts-anly-impact-tile__val--green">
                    {benchmarkPair.callForRescue.road_closure_violations}
                  </span>
                  <span className="tts-anly-impact-tile__lbl">
                    Road Closure Violations (vs{" "}
                    {benchmarkPair.conventional.road_closure_violations.toLocaleString()}{" "}
                    conv.)
                  </span>
                </div>

                <div className="tts-anly-impact-tile">
                  <span className="tts-anly-impact-tile__val tts-anly-impact-tile__val--green">
                    {benchmarkPair.callForRescue.shelter_capacity_violations}
                  </span>
                  <span className="tts-anly-impact-tile__lbl">
                    Shelter Capacity Violations
                  </span>
                </div>
              </div>
            </section>
          ) : (
            <section
              className="tts-anly-unavail-panel"
              aria-label="Benchmark availability notice"
            >
              <div className="tts-anly-unavail-panel__badge mono">
                BENCHMARK NOT AVAILABLE
              </div>
              <EmptyState
                title="BENCHMARK NOT AVAILABLE"
                description={`No verified equivalent conventional baseline benchmark exists for scenario "${effectiveScenarioId || "custom"}". Only results produced under identical scenario conditions are compared.`}
              />
              {activePlan ? (
                <div className="tts-anly-impact-strip">
                  <div className="tts-anly-impact-tile">
                    <span className="tts-anly-impact-tile__val">
                      {activeUnresolved !== null
                        ? activeUnresolved.toLocaleString()
                        : "N/A"}
                    </span>
                    <span className="tts-anly-impact-tile__lbl">
                      Unresolved Population (Active Run)
                    </span>
                  </div>
                  <div className="tts-anly-impact-tile">
                    <span className="tts-anly-impact-tile__val tts-anly-impact-tile__val--green">
                      {activePlan.safety_verification.passed ? "PASSED" : "BLOCKED"}
                    </span>
                    <span className="tts-anly-impact-tile__lbl">
                      Safety Verification Verdict
                    </span>
                  </div>
                </div>
              ) : null}
            </section>
          )}

          {/* Zone-Wise Safety Margin Comparison Chart */}
          <section
            className="tts-anly-margins-panel"
            aria-label="Zone-wise safety margin comparison"
          >
            <div className="tts-evac-panel-head">
              <div>
                <h3 className="tts-evac-panel-title">
                  SAFETY MARGIN COMPARISON
                </h3>
                <span className="tts-evac-panel-sub">
                  Computed zone-wise safety margins from active ENG-03 execution
                  (simulation output).
                </span>
              </div>
            </div>

            {zoneMargins.length === 0 ? (
              <EmptyState
                title="No computed zone margins loaded"
                description="Run a scenario to view computed zone-wise safety margins."
              />
            ) : (
              <div className="tts-anly-margins-list">
                {zoneMargins.map((z) => (
                  <div key={z.zoneId} className="tts-anly-margin-row">
                    <div className="tts-anly-margin-row__zone">
                      <strong className="mono">{z.zoneId}</strong>
                      <span>{z.label}</span>
                    </div>

                    <div className="tts-anly-margin-row__track">
                      {z.isFeasible && z.marginMinutes !== null ? (
                        <div
                          className={`tts-anly-margin-row__fill ${
                            z.marginMinutes < 0
                              ? "tts-anly-margin-row__fill--neg"
                              : "tts-anly-margin-row__fill--pos"
                          }`}
                          style={{ width: `${z.barPct}%` }}
                        />
                      ) : (
                        <div className="tts-anly-margin-row__no-route mono">
                          NO FEASIBLE ROUTE
                        </div>
                      )}
                    </div>

                    <div className="tts-anly-margin-row__val">
                      {z.isFeasible && z.marginMinutes !== null ? (
                        <>
                          <strong
                            className="mono"
                            style={{
                              color:
                                z.marginMinutes < 0
                                  ? "var(--tts-signal-orange)"
                                  : "var(--tts-safe-green)",
                            }}
                          >
                            {z.marginMinutes >= 0 ? "+" : ""}
                            {z.marginMinutes.toFixed(1)} min
                          </strong>
                          <span>
                            {z.marginMinutes < 0
                              ? "NEGATIVE MARGIN"
                              : "SAFE MARGIN"}
                          </span>
                        </>
                      ) : (
                        <>
                          <strong
                            className="mono"
                            style={{ color: "var(--tts-signal-orange)" }}
                          >
                            SHELTER-IN-PLACE
                          </strong>
                          <span>REQUIRED</span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT 30% — BENCHMARK EVIDENCE & METHODOLOGY SIDEBAR */}
        <aside
          className="tts-anly-evidence"
          aria-label="Benchmark methodology and evidence"
        >
          <div className="tts-appr-safety__head">
            <span className="tts-chief-inspector__title">
              BENCHMARK EVIDENCE
            </span>
            <FileCheck2
              size={15}
              aria-hidden="true"
              style={{ color: "var(--tts-muted-grey)" }}
            />
          </div>

          {/* Summary Key-Value Card */}
          <div className="tts-chief-kv-list">
            <div className="tts-chief-kv">
              <span>Scenario</span>
              <strong className="mono">{effectiveScenarioId || "None"}</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Conditions</span>
              <strong className="mono">
                {benchmarkPair ? "Equivalent post-closure" : "Custom / Unmatched"}
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Baseline</span>
              <strong>Conventional static planner</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Verified By</span>
              <strong className="mono">ENG-01..ENG-04 receipts</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Livestock Feasibility</span>
              <strong className="mono">N/A (HO-INT-002)</strong>
            </div>
          </div>

          {/* Expandable Methodology & Technical Evidence */}
          <div className="tts-chief-accordions">
            <details className="tts-chief-acc">
              <summary>
                <SlidersHorizontal size={14} aria-hidden="true" />
                Methodology &amp; Limitations
              </summary>
              <div className="tts-chief-acc__body">
                <div>
                  <strong>Baseline Algorithm:</strong> Conventional static
                  shortest-path routing without time-dependent road closure
                  lookahead or capacity conservation.
                </div>
                <div>
                  <strong>Closure Conditions:</strong>{" "}
                  {benchmarkPair?.conditionsLabel ??
                    "Equivalent baseline not registered for this scenario."}
                </div>
                <div>
                  <strong>Limitations:</strong> Simulated prototype outputs from{" "}
                  <span className="mono">data/hackathon_demo_results.json</span>{" "}
                  and <span className="mono">data/benchmark_results.json</span>.
                  Not real-world emergency forecasts or measured lives saved.
                </div>
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <Cpu size={14} aria-hidden="true" />
                Engine Receipts ({activePlan?.engine_receipts.length ?? 0})
              </summary>
              <div className="tts-chief-acc__body mono">
                {activePlan && activePlan.engine_receipts.length > 0 ? (
                  activePlan.engine_receipts.map((rec) => (
                    <div key={rec.engine_run_id}>
                      {rec.engine_id} v{rec.engine_version} · {rec.engine_run_id}
                    </div>
                  ))
                ) : (
                  <div>No active engine receipts loaded.</div>
                )}
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <Database size={14} aria-hidden="true" />
                Full Benchmark Table ({VERIFIED_SYNTHETIC_BENCHMARKS.length})
              </summary>
              <div className="tts-chief-acc__body">
                {VERIFIED_SYNTHETIC_BENCHMARKS.map((row) => (
                  <div
                    key={row.benchmark_id}
                    style={{
                      paddingBottom: "0.35rem",
                      borderBottom: "1px solid rgba(242,241,235,0.08)",
                    }}
                  >
                    <div style={{ color: "var(--tts-warm-white)", fontWeight: 600 }}>
                      {row.strategy}
                    </div>
                    <div className="mono">
                      {row.feasible_assigned_population.toLocaleString()} /{" "}
                      {row.total_population.toLocaleString()} ·{" "}
                      {row.measured_latency_ms}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          </div>

          {/* Mandatory Simulated Outcome Callout */}
          <div className="tts-anly-sim-notice">
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <Info
                size={15}
                aria-hidden="true"
                style={{ color: "var(--tts-signal-orange)", flexShrink: 0 }}
              />
              <strong className="mono" style={{ color: "var(--tts-signal-orange)" }}>
                SIMULATED OUTCOME
              </strong>
            </div>
            <div>
              Feasible evacuation assignments are deterministic simulation
              outputs—not measured real-world lives saved.
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
