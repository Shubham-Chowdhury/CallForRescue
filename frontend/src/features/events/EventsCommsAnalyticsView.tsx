import { BarChart3, BellRing, MessageSquare, Volume2 } from "lucide-react";
import { useState } from "react";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface EventsCommsAnalyticsViewProps {
  dataset: DistrictMapDataset;
  activePlan: EvacuationPlanResponse | null;
}

/**
 * Combined Emergency Event Centre, Communication Centre (English / Assamese / Bodo),
 * and Benchmark Analytics (`PRD-301`).
 */
export function EventsCommsAnalyticsView({
  dataset,
  activePlan,
}: EventsCommsAnalyticsViewProps) {
  const [selectedLang, setSelectedLang] = useState<"en" | "as" | "brx">("en");
  const isApproved =
    activePlan?.lifecycle_status === "APPROVED_FOR_PUBLICATION";

  const visibleDrafts = dataset.alert_drafts.filter(
    (item) => item.language === selectedLang
  );

  return (
    <div className="tts-stack">
      {/* Emergency Event Centre */}
      <section className="tts-panel tts-stack" aria-label="Emergency event centre">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <BellRing size={18} aria-hidden="true" />
            Emergency Event Centre
          </h2>
          <span className="tts-badge tts-badge--warning">
            SIMULATION DEMO EVENTS ONLY
          </span>
        </div>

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
                    <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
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
      </section>

      {/* Communication Centre */}
      <section className="tts-panel tts-stack" aria-label="Communication centre">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <MessageSquare size={18} aria-hidden="true" />
            Communication &amp; Alert Drafts (EN / অসমীয়া / बड़ो)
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
          <strong>No Real Public Broadcasts:</strong> Drafts remain held until an
          authorized official approves the plan (`APPROVED_FOR_PUBLICATION`).
          Prototype does not dispatch live CAP/WEA/SMS alerts.
        </div>

        {visibleDrafts.map((draft) => (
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
              <span
                className={`tts-badge ${
                  isApproved ? "tts-badge--verified" : "tts-badge--warning"
                }`}
              >
                {isApproved ? "APPROVED FOR PUBLICATION" : "DRAFT — NOT PUBLISHED"}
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
                Targets: <span className="mono">{draft.target_zones.join(", ")}</span>{" "}
                &middot; Expires: <span className="mono">{draft.expires_at}</span>
              </span>
              <button
                type="button"
                className="tts-btn-secondary"
                disabled={!draft.voice_available}
              >
                <Volume2 size={14} aria-hidden="true" />
                {draft.voice_available
                  ? "Voice Preview (Fixture Stub)"
                  : "Voice Unavailable"}
              </button>
            </div>
          </article>
        ))}
      </section>

      {/* Analytics & Evaluation */}
      <section className="tts-panel tts-stack" aria-label="Simulation benchmark analytics">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <BarChart3 size={18} aria-hidden="true" />
            Analytics &amp; Benchmark Comparison
          </h2>
          <span className="tts-badge tts-badge--warning">
            SYNTHETIC BENCHMARK FIXTURE (NOT REAL-WORLD OUTCOMES)
          </span>
        </div>

        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Planning Strategy</th>
                <th>Feasible HH %</th>
                <th>Arrival Before Closure %</th>
                <th>Shelter Overflow</th>
                <th>Unassigned HH</th>
                <th>Livestock %</th>
                <th>Re-plan Latency</th>
                <th>Safety Failures</th>
              </tr>
            </thead>
            <tbody>
              {dataset.benchmarks.map((row) => (
                <tr key={row.strategy}>
                  <td>
                    <strong>{row.strategy}</strong>
                  </td>
                  <td className="tabular">{row.feasible_households_pct.toFixed(1)}%</td>
                  <td className="tabular">
                    {row.arrival_before_closure_pct.toFixed(1)}%
                  </td>
                  <td className="tabular">{row.shelter_overflow_count}</td>
                  <td className="tabular">{row.unassigned_households}</td>
                  <td className="tabular">{row.livestock_feasible_pct.toFixed(1)}%</td>
                  <td className="tabular">{row.replanning_latency_ms} ms</td>
                  <td className="tabular">{row.safety_failures}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
