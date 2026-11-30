import { BarChart3, BellRing, MessageSquare, Volume2 } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { VERIFIED_SYNTHETIC_BENCHMARKS } from "../../fixtures/verifiedBenchmarks";
import type { ApprovedCommunicationArtifact } from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface EventsCommsAnalyticsViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  approvedCommunications?: ApprovedCommunicationArtifact[];
  isMockMode: boolean;
}

/**
 * Emergency Event Centre, Communication Centre, and Analytics (`Step 4` & `Step 8`).
 * - Never auto-authorizes drafts when evacuation plan is approved.
 * - Suppresses synthetic events, drafts, and benchmarks in integrated mode.
 */
export function EventsCommsAnalyticsView({
  dataset,
  activePlan,
  approvedCommunications = [],
  isMockMode,
}: EventsCommsAnalyticsViewProps) {
  const [selectedLang, setSelectedLang] = useState<"en" | "as" | "brx">("en");

  const visibleDrafts =
    isMockMode && dataset
      ? dataset.alert_drafts.filter((item) => item.language === selectedLang)
      : [];

  const matchingApproved = approvedCommunications.filter(
    (art) =>
      art.language === selectedLang &&
      activePlan !== null &&
      art.plan_id === activePlan.plan_id
  );

  return (
    <div className="tts-stack">
      <section className="tts-panel tts-stack" aria-label="Emergency event centre">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <BellRing size={18} aria-hidden="true" />
            Emergency Event Centre
          </h2>
          <span
            className={`tts-badge ${
              isMockMode ? "tts-badge--warning" : "tts-badge--neutral"
            }`}
          >
            {isMockMode ? "SIMULATION DEMO EVENTS ONLY" : "NO EVENT STREAM CONNECTED"}
          </span>
        </div>

        {!isMockMode || !dataset ? (
          <EmptyState
            title="No backend event stream active"
            description="Synthetic emergency events are disabled in integrated mode."
          />
        ) : (
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>ID / Time</th>
                  <th>Category</th>
                  <th>Event &amp; Source</th>
                  <th>Severity</th>
                  <th>Verification</th>
                  <th>Provenance</th>
                </tr>
              </thead>
              <tbody>
                {dataset.events.map((evt) => (
                  <tr key={evt.event_id}>
                    <td className="mono">
                      {evt.event_id}
                      <div style={{ fontSize: "0.72rem" }}>{evt.timestamp}</div>
                    </td>
                    <td className="mono">{evt.category}</td>
                    <td>
                      <strong>{evt.title}</strong>
                      <div
                        style={{
                          fontSize: "0.8rem",
                          color: "var(--tts-text-muted)",
                        }}
                      >
                        {evt.source} &mdash; {evt.details}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`tts-badge ${
                          evt.severity === "CRITICAL"
                            ? "tts-badge--critical"
                            : evt.severity === "WARNING"
                            ? "tts-badge--warning"
                            : "tts-badge--info"
                        }`}
                      >
                        {evt.severity}
                      </span>
                    </td>
                    <td>{evt.verification_state}</td>
                    <td className="mono">{evt.provenance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="tts-panel tts-stack" aria-label="Communication centre">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <MessageSquare size={18} aria-hidden="true" />
            Communication &amp; Alert Artifacts (EN / অসমীয়া / बड़ो)
          </h2>
          <div className="tts-chip-group">
            {(
              [
                ["en", "English"],
                ["as", "অসমীয়া (Assamese)"],
                ["brx", "बड़ो (Bodo)"],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                className="tts-chip"
                aria-pressed={selectedLang === code}
                onClick={() => setSelectedLang(code)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="tts-callout">
          <strong>Communication Authorization Policy:</strong> Approving an
          evacuation plan does <strong>not</strong> automatically authorize
          alert drafts. Public messages require an independently approved,
          version-bound communication artifact.
        </div>

        {matchingApproved.length > 0 ? (
          matchingApproved.map((art) => (
            <article key={art.artifact_id} className="tts-callout tts-callout--verified">
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                <span className="mono">
                  {art.artifact_id} &middot; {art.language_label} &middot; rev{" "}
                  {art.plan_revision}
                </span>
                <span className="tts-badge tts-badge--verified">
                  APPROVED ARTIFACT ({art.approval_id})
                </span>
              </div>
              <h3 style={{ margin: "0.4rem 0 0.25rem", fontSize: "0.96rem" }}>
                {art.headline}
              </h3>
              <p style={{ margin: "0 0 0.5rem" }}>{art.body}</p>
              <button
                type="button"
                className="tts-btn-secondary"
                disabled={!art.audio_url}
              >
                <Volume2 size={14} aria-hidden="true" />
                {art.audio_url ? "Play Approved Audio" : "Voice Playback Disabled"}
              </button>
            </article>
          ))
        ) : !isMockMode || !dataset ? (
          <EmptyState
            title="No approved communication artifacts in integrated mode"
            description={
              activePlan
                ? `Plan ${activePlan.plan_id} executive briefing is EOC-internal only; no independently approved multilingual public alert artifact is returned by /api/v1.`
                : "Run and approve a scenario once communication artifact endpoints are available."
            }
          />
        ) : (
          visibleDrafts.map((draft) => (
            <article
              key={draft.alert_id}
              style={{
                border: "1px solid var(--tts-border-subtle)",
                borderRadius: "var(--tts-radius-sm)",
                padding: "0.85rem",
                background: "var(--tts-bg-subtle)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                  marginBottom: "0.4rem",
                }}
              >
                <span className="mono">
                  {draft.alert_id} &middot; {draft.language_label}
                </span>
                <span className="tts-badge tts-badge--warning">
                  DRAFT — NOT AUTHORIZED FOR PUBLICATION
                </span>
              </div>
              <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.96rem" }}>
                {draft.headline}
              </h3>
              <p style={{ margin: "0 0 0.5rem" }}>{draft.body}</p>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                  fontSize: "0.78rem",
                  color: "var(--tts-text-muted)",
                }}
              >
                <span>
                  Targets:{" "}
                  <span className="mono">{draft.target_zones.join(", ")}</span>{" "}
                  &middot; Expires:{" "}
                  <span className="mono">{draft.expires_at}</span>
                </span>
                <button type="button" className="tts-btn-secondary" disabled>
                  <Volume2 size={14} aria-hidden="true" />
                  Voice Playback Disabled (Unapproved Draft)
                </button>
              </div>
            </article>
          ))
        )}
      </section>

      <section
        className="tts-panel tts-stack"
        aria-label="Simulation benchmark analytics"
      >
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <BarChart3 size={18} aria-hidden="true" />
            Analytics &amp; Verified Synthetic Benchmark Comparison
          </h2>
          <span className="tts-badge tts-badge--warning">
            VERIFIED SYNTHETIC BENCHMARKS ONLY (NOT REAL-WORLD OUTCOMES)
          </span>
        </div>

        <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
          <strong>Methodology &amp; Unavailable Metrics Disclosure:</strong>{" "}
          Figures below report actual measured outputs from Developer B&apos;s
          Engines B6 evaluator (<span className="mono">test_benchmarks.py</span>)
          and integrated <span className="mono">rc/v3.0-integrated</span> CHIEF
          runs. Livestock feasibility % (<span className="mono">N/A</span> per{" "}
          <span className="mono">HO-INT-002</span>) and real-world casualty/lives
          saved metrics are explicitly omitted and never claimed.
        </div>

        {activePlan ? (
          (() => {
            const totalAssigned = activePlan.shelter_allocations.reduce(
              (sum, a) => sum + a.assigned_population,
              0
            );
            const totalOverflow = activePlan.shelter_allocations.reduce(
              (sum, a) => sum + a.unassigned_overflow,
              0
            );
            const totalPop = totalAssigned + totalOverflow;
            const reachableAllocs = activePlan.shelter_allocations.filter(
              (a) => a.shelter_id !== "NONE"
            );
            const capByShelter = new Map<string, number>();
            for (const a of reachableAllocs) {
              capByShelter.set(
                a.shelter_id,
                Math.max(
                  capByShelter.get(a.shelter_id) ?? 0,
                  a.shelter_available_capacity
                )
              );
            }
            const totalReachableCap = Array.from(capByShelter.values()).reduce(
              (sum, c) => sum + c,
              0
            );
            const utilPct =
              totalReachableCap > 0
                ? Math.round((totalAssigned / totalReachableCap) * 100)
                : 0;
            const infeasibleZones = activePlan.zone_tts_results.filter(
              (z) =>
                z.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
                z.recommended_route_id === null ||
                z.safety_margin_minutes === null ||
                z.safety_margin_minutes < 0
            ).length;
            const availableRoutes = activePlan.route_assessments.filter(
              (r) => r.is_available
            ).length;
            const blockedRoutes =
              activePlan.route_assessments.length - availableRoutes;
            return (
              <div className="tts-kpi-strip" aria-label="Active plan measured metrics">
                <div className="tts-kpi">
                  <div className="tts-kpi__label">
                    Population Conservation (Assigned + Unresolved = Total)
                  </div>
                  <div className="tts-kpi__value tabular">
                    {totalAssigned.toLocaleString()} +{" "}
                    {totalOverflow.toLocaleString()} = {totalPop.toLocaleString()}
                  </div>
                </div>
                <div className="tts-kpi">
                  <div className="tts-kpi__label">
                    Reachable Shelter Utilization ({capByShelter.size} shelters)
                  </div>
                  <div className="tts-kpi__value tabular">
                    {totalAssigned.toLocaleString()} /{" "}
                    {totalReachableCap.toLocaleString()} ({utilPct}%)
                  </div>
                </div>
                <div className="tts-kpi">
                  <div className="tts-kpi__label">
                    Routes (Available / Blocked) &middot; Infeasible Zones
                  </div>
                  <div className="tts-kpi__value tabular">
                    {availableRoutes} / {blockedRoutes} &middot; {infeasibleZones} SIP
                  </div>
                </div>
                <div className="tts-kpi">
                  <div className="tts-kpi__label">AGT-07 Safety Gate Verdict</div>
                  <div className="tts-kpi__value mono">
                    {activePlan.safety_verification.passed ? "PASSED" : "BLOCKED"}
                  </div>
                </div>
              </div>
            );
          })()
        ) : null}

        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Planning Strategy</th>
                <th>Scenario Scope</th>
                <th>Feasible Assigned / Total</th>
                <th>Road Closure Violations</th>
                <th>Hazard Deadline Violations</th>
                <th>Shelter Capacity Violations</th>
                <th>Livestock Feasibility</th>
                <th>Measured Latency</th>
                <th>Safety Verdict</th>
              </tr>
            </thead>
            <tbody>
              {VERIFIED_SYNTHETIC_BENCHMARKS.map((row) => (
                <tr key={row.benchmark_id}>
                  <td>
                    <strong>{row.strategy}</strong>
                  </td>
                  <td className="mono">{row.scenario_scope}</td>
                  <td className="tabular">
                    {row.feasible_assigned_population.toLocaleString()} /{" "}
                    {row.total_population.toLocaleString()} (
                    {row.total_population > 0
                      ? (
                          (row.feasible_assigned_population /
                            row.total_population) *
                          100
                        ).toFixed(1)
                      : "0.0"}
                    %)
                  </td>
                  <td className="tabular">
                    {row.road_closure_violations.toLocaleString()}
                  </td>
                  <td className="tabular">
                    {row.hazard_deadline_violations.toLocaleString()}
                  </td>
                  <td className="tabular">
                    {row.shelter_capacity_violations.toLocaleString()}
                  </td>
                  <td className="mono">
                    {row.livestock_feasible_pct === null
                      ? "N/A (HO-INT-002)"
                      : `${row.livestock_feasible_pct.toFixed(1)}%`}
                  </td>
                  <td className="tabular">{row.measured_latency_ms}</td>
                  <td className="mono">{row.safety_verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
