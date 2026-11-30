import {
  BarChart3,
  BellRing,
  MessageSquare,
  RefreshCw,
  Volume2,
} from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import { VERIFIED_SYNTHETIC_BENCHMARKS } from "../../fixtures/verifiedBenchmarks";
import type { ApprovedCommunicationArtifact } from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  OperationalEventRecord,
} from "../../types/contracts";

export interface EventsCommsAnalyticsViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  approvedCommunications?: ApprovedCommunicationArtifact[];
  operationalEvents?: OperationalEventRecord[];
  operationalStreamMode?: "persisted_replay" | "live_stream" | "disconnected";
  lastScenarioLatencyMs?: number | null;
  onRefreshOperationalEvents?: () => void;
  isMockMode: boolean;
}

/**
 * Emergency Event Centre (`C12`), Communication Centre (`C16`), and Analytics (`C16`).
 * - Consumes actual `/api/v1/events` & `/api/v1/events/stream` records in integrated mode,
 *   distinguishing persisted database replay (`persisted_replay`) from live execution.
 * - Keeps English, Assamese, and Bodo communication artifacts separate and never
 *   fabricates unsupported translations, audio, or SMS capabilities.
 * - Separates live integrated session measurements from standalone Engines B6 benchmarks.
 */
export function EventsCommsAnalyticsView({
  dataset,
  activePlan,
  approvedCommunications = [],
  operationalEvents = [],
  operationalStreamMode = "disconnected",
  lastScenarioLatencyMs = null,
  onRefreshOperationalEvents,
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
      art.plan_id === activePlan.plan_id &&
      activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
      !activePlan.invalidated_at &&
      Boolean(art.approval_id)
  );

  return (
    <div className="tts-stack">
      <div className="tts-page-hero">
        <div>
          <div className="tts-page-hero__eyebrow">
            COMMAND · AUDIT REPLAY, APPROVED BRIEFINGS &amp; VERIFIED BENCHMARKS
          </div>
          <h2 className="tts-page-hero__title">
            <BellRing size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem" }} />
            Operational Event Centre
          </h2>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <span
            className={`tts-badge ${
              isMockMode
                ? "tts-badge--warning"
                : operationalEvents.length > 0
                  ? "tts-badge--info"
                  : "tts-badge--neutral"
            }`}
          >
            {isMockMode
              ? "SIMULATION DEMO EVENTS ONLY"
              : operationalEvents.length > 0
                ? `PERSISTED EVENT REPLAY (${operationalEvents.length})`
                : "NO PERSISTED EVENTS RECORDED YET"}
          </span>
          {!isMockMode && onRefreshOperationalEvents ? (
            <button
              type="button"
              className="tts-btn-secondary"
              onClick={onRefreshOperationalEvents}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Refresh Events
            </button>
          ) : null}
        </div>
      </div>

      <section className="tts-panel tts-stack" aria-label="Emergency event centre">
        <div className="tts-panel__header">
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-secondary)" }}>
            {isMockMode
              ? "Fixture Demo Mode — Synthetic event samples"
              : operationalStreamMode === "persisted_replay"
                ? "Connected to /api/v1/events & /api/v1/events/stream (Persisted Event Replay)"
                : operationalStreamMode === "live_stream"
                  ? "Live Event Stream Active"
                  : "Operational Event Stream Disconnected / Idle"}
          </div>
        </div>

        {!isMockMode ? (
          operationalEvents.length === 0 ? (
            <EmptyState
              title="No persisted operational events yet"
              description="Run a scenario, submit or verify a field report, approve a plan, or advance world state to populate monotonic operational events from /api/v1/events."
            />
          ) : (
            <div className="tts-table-wrap">
              <table className="tts-table">
                <thead>
                  <tr>
                    <th>Seq / Time</th>
                    <th>Event Type</th>
                    <th>Actor / Scope</th>
                    <th>Mode</th>
                    <th>Payload Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {operationalEvents.map((evt) => (
                    <tr key={evt.event_id}>
                      <td className="mono">
                        #{evt.seq} ({evt.event_id})
                        <div style={{ fontSize: "0.72rem" }}>{evt.created_at}</div>
                      </td>
                      <td className="mono">
                        <strong>{evt.event_type}</strong>
                        <div style={{ fontSize: "0.72rem" }}>{evt.scenario_id}</div>
                      </td>
                      <td className="mono">
                        {evt.actor_id}
                        {evt.plan_id ? (
                          <div style={{ fontSize: "0.72rem" }}>Plan: {evt.plan_id}</div>
                        ) : null}
                      </td>
                      <td>
                        <span className="tts-badge tts-badge--neutral mono">
                          {evt.stream_mode}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: "0.76rem" }}>
                        {JSON.stringify(evt.payload)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !dataset ? (
          <EmptyState
            title="No mock dataset active"
            description="Select mock mode dataset to inspect demo events."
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
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            {activePlan?.invalidated_at ? (
              <LifecycleStatusBadge
                status={activePlan.lifecycle_status}
                invalidated={true}
              />
            ) : null}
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
        </div>

        <div className="tts-callout">
          <strong>Communication &amp; Channel Policy:</strong> Approving an
          evacuation plan does <strong>not</strong> automatically authorize
          multilingual drafts. Public messages require an independently approved,
          version-bound communication artifact. Voice audio playback and SMS
          broadcast delivery remain explicitly disabled unless an approved backend
          audio/SMS gateway artifact is attached.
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
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="tts-btn-secondary"
                  disabled={!art.audio_url}
                >
                  <Volume2 size={14} aria-hidden="true" />
                  {art.audio_url ? "Play Approved Audio" : "Voice Playback Disabled"}
                </button>
                <span className="tts-badge tts-badge--neutral">
                  SMS Delivery Unavailable (No SMS Gateway)
                </span>
              </div>
            </article>
          ))
        ) : !isMockMode || !dataset ? (
          <EmptyState
            title="No approved communication artifacts in integrated mode"
            description={
              activePlan?.invalidated_at
                ? `Plan ${activePlan.plan_id} was invalidated; previously approved briefings are withdrawn until recalculation and fresh official approval.`
                : activePlan
                  ? `No independently approved ${selectedLang.toUpperCase()} communication artifact is available for plan ${activePlan.plan_id} (${selectedLang === "en" ? "requires official approval & publication verification" : "Assamese/Bodo localized public artifacts unavailable in current /api/v1"}).`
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
          <strong>Methodology &amp; Scope Separation (`C16`):</strong> The KPI
          strip below reports <strong>integrated application metrics</strong>{" "}
          computed dynamically from the active plan and measured HTTP execution
          timing; the comparison table reports{" "}
          <strong>standalone Engines B6 synthetic benchmarks</strong> from{" "}
          <span className="mono">data/benchmark_results.json</span>. Livestock
          feasibility % (<span className="mono">N/A per HO-INT-002</span>) and
          real-world casualty metrics are explicitly omitted.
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
                z.evacuation_feasible === false ||
                z.safety_margin_minutes === null ||
                z.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
                z.recommended_route_id === null ||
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
                    Integrated Conservation (Assigned + Unresolved = Total)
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
                    Integrated API Run &middot; Routes / Infeasible
                  </div>
                  <div className="tts-kpi__value tabular">
                    {availableRoutes}/{blockedRoutes} routes &middot;{" "}
                    {infeasibleZones} SIP &middot;{" "}
                    {lastScenarioLatencyMs !== null
                      ? `${lastScenarioLatencyMs} ms API`
                      : "Latency N/A"}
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
                <th>Standalone Planning Strategy (B6)</th>
                <th>Scenario Scope</th>
                <th>Feasible Assigned / Total</th>
                <th>Road Closure Violations</th>
                <th>Hazard Deadline Violations</th>
                <th>Shelter Capacity Violations</th>
                <th>Livestock Feasibility</th>
                <th>Measured Engine Latency</th>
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
