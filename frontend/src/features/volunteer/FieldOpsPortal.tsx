import {
  ClipboardList,
  HardHat,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import type {
  FieldReportCategory,
  QueuedFieldReport,
} from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";

export interface FieldOpsPortalProps {
  dataset: DistrictMapDataset | null;
  reports: QueuedFieldReport[];
  isOnline: boolean;
  isSyncing: boolean;
  onEnqueueReport: (
    report: Omit<
      QueuedFieldReport,
      | "sync_status"
      | "verification_state"
      | "created_at"
      | "last_attempt_at"
      | "conflict_reason"
    >
  ) => void;
  onSyncReports: () => void;
}

/**
 * Mobile-first Field Operations & Shelter Staff Portal (`Part 5` + `Part 6`).
 * All submitted observations enter as `PENDING_VERIFICATION` and never
 * silently mutate authoritative deterministic graphs or shelter capacities.
 */
export function FieldOpsPortal({
  dataset,
  reports,
  isOnline,
  isSyncing,
  onEnqueueReport,
  onSyncReports,
}: FieldOpsPortalProps) {
  const [category, setCategory] = useState<FieldReportCategory>("ROAD_CLOSURE");
  const [targetId, setTargetId] = useState<string>(
    dataset?.road_segments[0]?.segment_id ?? ""
  );
  const [severity, setSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">(
    "CRITICAL"
  );
  const [summary, setSummary] = useState<string>("");
  const [attachmentLabel, setAttachmentLabel] = useState<string>("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!summary.trim()) return;
    const submissionId =
      idempotencyKey.trim() ||
      `FLD-${category}-${targetId}-${Date.now()}`;
    onEnqueueReport({
      client_submission_id: submissionId,
      category,
      target_id: targetId.trim(),
      summary: summary.trim(),
      severity,
      attachment_label: attachmentLabel.trim() || undefined,
    });
    setSummary("");
    setAttachmentLabel("");
    setIdempotencyKey("");
  };

  return (
    <section
      className="tts-panel tts-stack"
      style={{ maxWidth: "860px", margin: "0 auto" }}
      aria-label="Field operations and volunteer portal"
    >
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <HardHat size={18} aria-hidden="true" />
            Field Operations &amp; Shelter Staff Portal
          </h2>
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
            Connectivity:{" "}
            <strong>{isOnline ? "ONLINE" : "OFFLINE (QUEUING LOCALLY)"}</strong>{" "}
            &middot; Queued Reports: {reports.length}
          </div>
        </div>
        <button
          type="button"
          className="tts-btn-secondary"
          disabled={!isOnline || isSyncing || reports.length === 0}
          onClick={onSyncReports}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {isSyncing ? "Syncing Queue..." : "Sync Pending Reports"}
        </button>
      </div>

      <div className="tts-callout">
        <strong>Verification &amp; Sync Policy:</strong> Citizen and volunteer
        submissions enter as <span className="mono">PENDING_VERIFICATION</span>{" "}
        reports in local IndexedDB (`QUEUED`) and require server verification
        before modifying road graphs or shelter capacities. No field-report
        submission endpoint is currently exposed on <span className="mono">/api/v1</span>,
        so retry attempts keep reports safely queued (`QUEUED`, never marked
        synced or delivered). Duplicate{" "}
        <span className="mono">client_submission_id</span> values are
        deduplicated automatically.
      </div>

      <form className="tts-stack" onSubmit={handleSubmit}>
        <div className="tts-form-row">
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="field-category-select">
              Report Category
            </label>
            <select
              id="field-category-select"
              className="tts-select"
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as FieldReportCategory)
              }
            >
              <option value="ROAD_CLOSURE">Road Closure Report</option>
              <option value="INFRASTRUCTURE_DAMAGE">
                Infrastructure Damage Report
              </option>
              <option value="HOUSEHOLD_ASSISTANCE">
                Household Assistance Request
              </option>
              <option value="SHELTER_OCCUPANCY">
                Shelter Check-In / Occupancy Update
              </option>
              <option value="LIVESTOCK_INCIDENT">
                Livestock Incident Report
              </option>
            </select>
          </div>

          <div className="tts-form-group">
            <label className="tts-label" htmlFor="field-target-input">
              Target Segment / Shelter / Household ID
            </label>
            <input
              id="field-target-input"
              className="tts-input mono"
              type="text"
              placeholder="e.g. SEG-DIRECT-ESCAPE-4"
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              required
            />
          </div>
        </div>

        <div className="tts-form-row">
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="field-severity-select">
              Severity
            </label>
            <select
              id="field-severity-select"
              className="tts-select"
              value={severity}
              onChange={(event) =>
                setSeverity(event.target.value as "INFO" | "WARNING" | "CRITICAL")
              }
            >
              <option value="CRITICAL">CRITICAL</option>
              <option value="WARNING">WARNING</option>
              <option value="INFO">INFO</option>
            </select>
          </div>

          <div className="tts-form-group">
            <label className="tts-label" htmlFor="field-attachment-input">
              Optional Evidence Attachment Label
            </label>
            <input
              id="field-attachment-input"
              className="tts-input"
              type="text"
              placeholder="e.g. bridge-water-gauge-photo.jpg"
              value={attachmentLabel}
              onChange={(event) => setAttachmentLabel(event.target.value)}
            />
          </div>
        </div>

        <div className="tts-form-group">
          <label className="tts-label" htmlFor="field-summary-input">
            Field Observation Summary
          </label>
          <textarea
            id="field-summary-input"
            className="tts-input"
            rows={2}
            placeholder="Describe water depth, shelter intake count, or road blockage..."
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            required
          />
        </div>

        <div className="tts-form-group">
          <label className="tts-label" htmlFor="field-idempotency-input">
            Optional Stable Client Submission ID (for deduplication tests)
          </label>
          <input
            id="field-idempotency-input"
            className="tts-input mono"
            type="text"
            placeholder="Auto-generated if blank"
            value={idempotencyKey}
            onChange={(event) => setIdempotencyKey(event.target.value)}
          />
        </div>

        <button type="submit" className="tts-btn-primary">
          <UploadCloud size={16} aria-hidden="true" />
          Queue Offline Field Report
        </button>
      </form>

      <div>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.94rem" }}>
          <ClipboardList size={15} aria-hidden="true" /> Offline Report Queue &amp;
          Verification Status
        </h3>
        {reports.length === 0 ? (
          <EmptyState
            title="No field reports queued"
            description="Submit a road closure, shelter check-in, or livestock incident above to test offline queuing and sync status."
          />
        ) : (
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Submission ID</th>
                  <th>Category / Target</th>
                  <th>Summary</th>
                  <th>Sync State</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((rep) => (
                  <tr key={rep.client_submission_id}>
                    <td className="mono">{rep.client_submission_id}</td>
                    <td className="mono">
                      {rep.category}
                      <div style={{ fontSize: "0.74rem" }}>{rep.target_id}</div>
                    </td>
                    <td>
                      {rep.summary}
                      {rep.conflict_reason ? (
                        <div style={{ color: "var(--tts-critical)", fontSize: "0.78rem" }}>
                          Conflict: {rep.conflict_reason}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={`tts-badge ${
                          rep.sync_status === "SYNCED"
                            ? "tts-badge--verified"
                            : rep.sync_status === "CONFLICT" ||
                              rep.sync_status === "FAILED"
                            ? "tts-badge--critical"
                            : "tts-badge--warning"
                        }`}
                      >
                        {rep.sync_status}
                      </span>
                    </td>
                    <td>
                      <span className="tts-badge tts-badge--warning">
                        {rep.verification_state}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
