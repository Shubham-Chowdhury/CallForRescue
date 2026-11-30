import { AlertTriangle, CheckCircle2, FileText, ShieldAlert, ShieldCheck } from "lucide-react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import type { EvacuationPlanResponse } from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
} from "../../utils/timingSemantics";

export interface PlanPreviewPanelProps {
  plan: EvacuationPlanResponse | null;
  previousPlan?: EvacuationPlanResponse | null;
}

/**
 * Phase 01 fixture & API plan preview displaying executive briefing, zone
 * Time-to-Safety calculations with `calculation_ref` tokens, and AGT-07 safety verdict.
 */
export function PlanPreviewPanel({
  plan,
  previousPlan = null,
}: PlanPreviewPanelProps) {
  if (!plan) {
    return (
      <section className="tts-panel" aria-label="Evacuation plan preview">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <FileText size={18} aria-hidden="true" />
            Scenario Plan &amp; Safety Gate Preview
          </h2>
        </div>
        <EmptyState
          title="No scenario plan loaded"
          description="Select a registered historical replay or synthetic scenario on the left and launch a simulation run to inspect deterministic Time-to-Safety outputs and AGT-07 safety verification."
        />
      </section>
    );
  }

  const safetyPassed = plan.safety_verification.passed;

  return (
    <section className="tts-panel tts-stack" aria-label="Evacuation plan preview">
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <FileText size={18} aria-hidden="true" />
            Plan <span className="mono">{plan.plan_id}</span>
          </h2>
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
            Scenario <span className="mono">{plan.scenario_id}</span> &middot;{" "}
            Provenance <span className="mono">{plan.data_provenance}</span> &middot;{" "}
            Simulated: <strong>{plan.is_simulated ? "true" : "false"}</strong>
          </div>
        </div>
        <LifecycleStatusBadge
          status={plan.lifecycle_status}
          invalidated={Boolean(plan.invalidated_at)}
        />
      </div>

      {plan.invalidated_at ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <strong>Plan Invalidated ({plan.invalidated_at}):</strong> World state
          advanced since this plan was generated. Guidance is withdrawn; historical
          approval records remain archived for audit only. Re-run the scenario for
          fresh calculation and approval.
        </div>
      ) : null}

      <div
        className={
          safetyPassed
            ? "tts-callout tts-callout--verified"
            : "tts-callout tts-callout--critical"
        }
        role="region"
        aria-label="Independent safety gate verdict"
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <strong style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            {safetyPassed ? (
              <ShieldCheck size={17} aria-hidden="true" />
            ) : (
              <ShieldAlert size={17} aria-hidden="true" />
            )}
            AGT-07 Independent Safety Gate:{" "}
            {safetyPassed ? "PASSED (Awaiting Official Approval)" : "BLOCKED"}
          </strong>
          <span className="mono" style={{ fontSize: "0.78rem" }}>
            override_permitted: {String(plan.safety_verification.override_permitted)}
          </span>
        </div>
        <p style={{ margin: "0.45rem 0 0" }}>
          {plan.invalidated_at
            ? `WITHDRAWN — Briefing for ${plan.plan_id} was invalidated at ${plan.invalidated_at} and must not be used as current operational guidance.`
            : plan.executive_briefing}
        </p>
        {plan.safety_verification.blocking_reasons.length > 0 ? (
          <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.2rem" }}>
            {plan.safety_verification.blocking_reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="tts-kpi-strip">
        <div className="tts-kpi">
          <div className="tts-kpi__label">Engine Receipts</div>
          <div className="tts-kpi__value tabular">{plan.engine_receipts.length}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Zones Evaluated</div>
          <div className="tts-kpi__value tabular">{plan.zone_tts_results.length}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Routes Assessed</div>
          <div className="tts-kpi__value tabular">{plan.route_assessments.length}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Evacuation Waves</div>
          <div className="tts-kpi__value tabular">{plan.evacuation_waves.length}</div>
        </div>
      </div>

      {previousPlan &&
      previousPlan.scenario_id === plan.scenario_id &&
      previousPlan.plan_id !== plan.plan_id ? (
        <div
          className="tts-callout"
          style={{ fontSize: "0.8rem" }}
          role="region"
          aria-label="Before vs after scenario recalculation comparison"
        >
          <strong>
            Before vs After Recalculation Comparison ({plan.scenario_id}):
          </strong>{" "}
          Previous <span className="mono">{previousPlan.plan_id}</span> &rarr;{" "}
          Current <span className="mono">{plan.plan_id}</span>
          <div className="tts-table-wrap" style={{ marginTop: "0.4rem" }}>
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Before Margin / Route</th>
                  <th>After Margin / Route</th>
                </tr>
              </thead>
              <tbody>
                {plan.zone_tts_results.map((curZ) => {
                  const prevZ = previousPlan.zone_tts_results.find(
                    (z) => z.zone_id === curZ.zone_id
                  );
                  const prevRoute = prevZ?.recommended_route_id
                    ? previousPlan.route_assessments.find(
                        (r) => r.route_id === prevZ.recommended_route_id
                      )
                    : null;
                  const curRoute = curZ.recommended_route_id
                    ? plan.route_assessments.find(
                        (r) => r.route_id === curZ.recommended_route_id
                      )
                    : null;
                  return (
                    <tr key={curZ.zone_id}>
                      <td className="mono">{curZ.zone_id}</td>
                      <td className="mono">
                        {prevZ
                          ? `${formatNullableMinutes(prevZ.safety_margin_minutes, { signed: true, fallback: "Unavailable (Infeasible)" })} (${prevRoute ? prevRoute.segment_ids.join(" -> ") : "No feasible route"})`
                          : "N/A"}
                      </td>
                      <td className="mono">
                        {`${formatNullableMinutes(curZ.safety_margin_minutes, { signed: true, fallback: "Unavailable (Infeasible)" })} (${curRoute ? curRoute.segment_ids.join(" -> ") : "No feasible route / SIP"})`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.92rem" }}>
          Zone Time-to-Safety Breakdown (ENG-03)
        </h3>
        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Zone</th>
                <th>Prep / T_safety</th>
                <th>Transit</th>
                <th>T_impact</th>
                <th>Margin / Feasibility</th>
                <th>Status</th>
                <th>Calculation Ref</th>
              </tr>
            </thead>
            <tbody>
              {plan.zone_tts_results.map((zone) => {
                const timing = evaluateZoneTimingSemantics(
                  zone,
                  plan.route_assessments,
                  plan.shelter_allocations,
                  plan.division_assessments
                );
                return (
                  <tr key={zone.zone_id}>
                    <td className="mono">{zone.zone_id}</td>
                    <td className="tabular">
                      {timing.isTimingAvailable &&
                      zone.time_to_safety_minutes !== null ? (
                        <span>
                          {formatNullableMinutes(zone.time_to_safety_minutes)} total
                          <div style={{ fontSize: "0.74rem", color: "var(--tts-text-muted)" }}>
                            Prep {timing.preparationMinutes.toFixed(1)}m + Transit{" "}
                            {formatNullableMinutes(zone.transit_minutes)}
                          </div>
                        </span>
                      ) : (
                        <span>
                          Prep only: {timing.preparationMinutes.toFixed(1)} min
                          <div style={{ fontSize: "0.74rem", color: "var(--tts-critical)" }}>
                            Full evacuation duration N/A (transit unavailable)
                          </div>
                        </span>
                      )}
                    </td>
                    <td className="tabular">{timing.transitLabel}</td>
                    <td className="tabular">
                      {zone.time_to_impact_minutes.toFixed(1)} min
                    </td>
                    <td className="tabular">
                      <strong>{timing.marginDisplayLabel}</strong>
                      {timing.infeasibilityReason ? (
                        <div style={{ fontSize: "0.74rem", color: "var(--tts-critical)" }}>
                          {timing.infeasibilityReason}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <ZoneStatusBadge status={zone.evacuation_status} />
                    </td>
                    <td className="mono">{zone.calculation_ref}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.92rem" }}>
          Safety Invariants (SAFE-01 &ndash; SAFE-06)
        </h3>
        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Outcome</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {plan.safety_verification.invariant_results.map((inv) => (
                <tr key={inv.rule_id}>
                  <td className="mono">
                    {inv.rule_id} &middot; {inv.rule_name}
                  </td>
                  <td>
                    <span
                      className={`tts-badge ${
                        inv.passed ? "tts-badge--verified" : "tts-badge--critical"
                      }`}
                    >
                      {inv.passed ? (
                        <CheckCircle2 size={12} aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={12} aria-hidden="true" />
                      )}
                      {inv.passed ? "PASS" : `FAIL (${inv.severity})`}
                    </span>
                  </td>
                  <td>{inv.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
