import {
  CheckCircle2,
  ClipboardList,
  HardHat,
  Lock,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState } from "../../components/StatePanels";
import type {
  FieldReportCategory,
  QueuedFieldReport,
} from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  AuthSessionResponse,
  BackendFieldReport,
} from "../../types/contracts";

export interface FieldOpsPortalProps {
  dataset: DistrictMapDataset | null;
  reports: QueuedFieldReport[];
  serverReports?: BackendFieldReport[];
  activeScenarioId?: string;
  isMockMode?: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  officialAuthSession?: AuthSessionResponse | null;
  verifyingReportId?: string | null;
  verifyError?: { code?: string; message: string } | null;
  onAuthenticateOfficial?: (token: string) => Promise<void>;
  onRefreshServerReports?: () => void;
  onVerifyServerReport?: (
    reportId: string,
    decision: "VERIFIED" | "REJECTED",
    notes: string,
    officialToken: string
  ) => Promise<void>;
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

const BACKEND_SUPPORTED_CATEGORIES = new Set<FieldReportCategory>([
  "ROAD_CLOSURE",
  "HOUSEHOLD_ASSISTANCE",
  "SHELTER_OCCUPANCY",
]);

/**
 * Mobile-first Field Operations & Shelter Staff Portal (`C11`).
 * - Idempotent offline queue (`client_submission_id`) with automatic sync on reconnect.
 * - Integrates `POST /api/v1/field-reports`, `GET /api/v1/field-reports`, and
 *   `POST /api/v1/field-reports/{report_id}/verify`.
 * - Enforces PII redaction on private `ASSISTANCE_REQUEST` records when caller lacks
 *   an authorized official session (`GET /api/v1/auth/session`).
 */
export function FieldOpsPortal({
  dataset,
  reports,
  serverReports = [],
  activeScenarioId = "",
  isMockMode = false,
  isOnline,
  isSyncing,
  officialAuthSession = null,
  verifyingReportId = null,
  verifyError = null,
  onAuthenticateOfficial,
  onRefreshServerReports,
  onVerifyServerReport,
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
  const [submittedBy, setSubmittedBy] = useState<string>("vol-field-unit-01");
  const [summary, setSummary] = useState<string>("");
  const [attachmentLabel, setAttachmentLabel] = useState<string>("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [officialToken, setOfficialToken] = useState<string>("");
  const [verifyNotes, setVerifyNotes] = useState<string>("");
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);

  const isAuthorizedOfficial = Boolean(
    officialAuthSession?.authenticated && officialAuthSession?.can_approve
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!summary.trim()) return;
    const submissionId =
      idempotencyKey.trim() ||
      `FLD-${category}-${targetId.trim() || "GEN"}-${Date.now()}`;
    onEnqueueReport({
      client_submission_id: submissionId,
      scenario_id: activeScenarioId || undefined,
      category,
      target_id: targetId.trim(),
      summary: summary.trim(),
      severity,
      submitted_by: submittedBy.trim() || "vol-field-unit-01",
      attachment_label: attachmentLabel.trim() || undefined,
    });
    setSummary("");
    setAttachmentLabel("");
    setIdempotencyKey("");
  };

  const handleAuthCheck = async () => {
    if (!onAuthenticateOfficial || !officialToken.trim()) return;
    setIsAuthenticating(true);
    try {
      await onAuthenticateOfficial(officialToken.trim());
    } finally {
      setIsAuthenticating(false);
    }
  };

  return (
    <section
      className="tts-field-shell"
      aria-label="Field operations and volunteer portal"
    >
      <div className="tts-field-header">
        <div>
          <div
            className="mono"
            style={{
              fontSize: "0.72rem",
              letterSpacing: "0.14em",
              color: "var(--tts-signal-orange)",
              fontWeight: 600,
            }}
          >
            FIELD OPERATIONS · TOUCH-FIRST REPORTING
          </div>
          <h2
            className="tts-field-header__title"
            style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.2rem" }}
          >
            <HardHat size={22} aria-hidden="true" />
            Field Operations &amp; Shelter Staff Portal
          </h2>
          <div
            className="mono"
            style={{ fontSize: "0.78rem", color: "var(--tts-text-secondary)", marginTop: "0.3rem" }}
          >
            Connectivity:{" "}
            <strong
              style={{
                color: isOnline
                  ? "var(--tts-safe-green)"
                  : "var(--tts-signal-orange)",
              }}
            >
              {isOnline ? "ONLINE" : "OFFLINE (QUEUING LOCALLY)"}
            </strong>{" "}
            &middot; Local Queue: {reports.length} &middot; Server Reports:{" "}
            {serverReports.length}
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {!isMockMode && onRefreshServerReports ? (
            <button
              type="button"
              className="tts-btn-secondary"
              disabled={!isOnline}
              onClick={onRefreshServerReports}
              style={{ minHeight: "48px" }}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Refresh Server Reports
            </button>
          ) : null}
          <button
            type="button"
            className="tts-btn-secondary"
            disabled={!isOnline || isSyncing || reports.length === 0}
            onClick={onSyncReports}
            style={{ minHeight: "48px", borderColor: "var(--tts-signal-orange)" }}
          >
            <RefreshCw size={15} aria-hidden="true" />
            {isSyncing ? "Syncing Queue..." : "Sync Pending Reports"}
          </button>
        </div>
      </div>

      <div className="tts-callout">
        <strong>Verification &amp; Sync Policy:</strong> Submissions enter as{" "}
        <span className="mono">PENDING_VERIFICATION</span> and never alter road
        conditions or capacities directly. Only an authorized official&apos;s{" "}
        <span className="mono">VERIFIED</span> decision on a{" "}
        <span className="mono">ROAD_CLOSURE</span> advances world state and
        invalidates prior plans. Queued reports sync automatically upon
        reconnection using idempotent{" "}
        <span className="mono">client_submission_id</span> keys.
      </div>

      <form className="tts-card tts-stack" onSubmit={handleSubmit}>
        {/* Rugged Touch-First Category Quick-Select */}
        <div>
          <div className="tts-label" style={{ marginBottom: "0.45rem" }}>
            Quick Report Category (Touch-First)
          </div>
          <div className="tts-field-cat-grid" role="group" aria-label="Quick report category">
            {(
              [
                ["ROAD_CLOSURE", "Road Closure"],
                ["SHELTER_OCCUPANCY", "Shelter Check-In"],
                ["HOUSEHOLD_ASSISTANCE", "Assistance"],
                ["INFRASTRUCTURE_DAMAGE", "Infra Damage"],
              ] as const
            ).map(([catKey, label]) => (
              <button
                key={catKey}
                type="button"
                className="tts-field-cat-btn"
                aria-pressed={category === catKey}
                onClick={() => setCategory(catKey)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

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
              style={{ minHeight: "50px" }}
            >
              <option value="ROAD_CLOSURE">
                Road Closure Report (ROAD_CLOSURE)
              </option>
              <option value="HOUSEHOLD_ASSISTANCE">
                Household Assistance Request (ASSISTANCE_REQUEST)
              </option>
              <option value="SHELTER_OCCUPANCY">
                Shelter Check-In Report (SHELTER_CHECKIN)
              </option>
              <option value="INFRASTRUCTURE_DAMAGE">
                Infrastructure Damage Report (Local Queue Only)
              </option>
              <option value="LIVESTOCK_INCIDENT">
                Livestock Incident Report (Local Queue Only)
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
              placeholder="e.g. SEG-DIRECT-ESCAPE-4 or SHLT-HIGH-GROUND-01"
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              style={{ minHeight: "50px", fontSize: "0.95rem" }}
              required
            />
          </div>
        </div>

        {!BACKEND_SUPPORTED_CATEGORIES.has(category) ? (
          <div className="tts-callout tts-callout--warning">
            Category <span className="mono">{category}</span> is not exposed on{" "}
            <span className="mono">/api/v1/field-reports</span> (which supports{" "}
            <span className="mono">ROAD_CLOSURE</span>,{" "}
            <span className="mono">ASSISTANCE_REQUEST</span>, and{" "}
            <span className="mono">SHELTER_CHECKIN</span>) and will stay queued
            locally only.
          </div>
        ) : null}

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
            <label className="tts-label" htmlFor="field-submitter-input">
              Submitted By (Reporter ID)
            </label>
            <input
              id="field-submitter-input"
              className="tts-input mono"
              type="text"
              value={submittedBy}
              onChange={(event) => setSubmittedBy(event.target.value)}
              required
            />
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

        <button type="submit" className="tts-btn-primary tts-field-cta">
          <UploadCloud size={18} aria-hidden="true" />
          Queue Offline Field Report
        </button>
      </form>

      <div>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.94rem" }}>
          <ClipboardList size={15} aria-hidden="true" /> Local Submission Queue &amp;
          Sync Status ({reports.length})
        </h3>
        {reports.length === 0 ? (
          <EmptyState
            title="No field reports in local queue"
            description="Submit a road closure, shelter check-in, or assistance request above to verify online submission or offline queuing."
          />
        ) : (
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Submission / Server ID</th>
                  <th>Category / Target</th>
                  <th>Summary</th>
                  <th>Sync State</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((rep) => (
                  <tr key={rep.client_submission_id}>
                    <td className="mono">
                      {rep.client_submission_id}
                      {rep.server_report_id ? (
                        <div style={{ fontSize: "0.74rem", color: "var(--tts-verified)" }}>
                          Ack: {rep.server_report_id}
                        </div>
                      ) : null}
                    </td>
                    <td className="mono">
                      {rep.category}
                      <div style={{ fontSize: "0.74rem" }}>{rep.target_id}</div>
                    </td>
                    <td>
                      {rep.summary}
                      {rep.conflict_reason ? (
                        <div style={{ color: "var(--tts-critical)", fontSize: "0.78rem" }}>
                          Note: {rep.conflict_reason}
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
                      <span
                        className={`tts-badge ${
                          rep.verification_state === "VERIFIED"
                            ? "tts-badge--verified"
                            : rep.verification_state === "REJECTED"
                              ? "tts-badge--critical"
                              : "tts-badge--warning"
                        }`}
                      >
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

      {!isMockMode ? (
        <section
          className="tts-panel tts-stack"
          style={{ background: "var(--tts-bg-subtle)" }}
          aria-label="Official field report verification queue"
        >
          <div className="tts-panel__header">
            <h3 className="tts-panel__title" style={{ fontSize: "0.94rem" }}>
              <ShieldCheck size={16} aria-hidden="true" />
              Backend Field Operations Registry &amp; Official Verification (`/api/v1/field-reports`)
            </h3>
            <span
              className={`tts-badge ${
                isAuthorizedOfficial ? "tts-badge--verified" : "tts-badge--neutral"
              }`}
            >
              <Lock size={12} aria-hidden="true" />
              {isAuthorizedOfficial
                ? `AUTHORIZED: ${officialAuthSession?.official_id} (${officialAuthSession?.official_role})`
                : "PUBLIC VIEW (ASSISTANCE PII REDACTED)"}
            </span>
          </div>

          <div className="tts-form-row" style={{ alignItems: "end" }}>
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="field-official-token-input">
                Official Credential (`X-Official-Token`) for Verification / Assistance Access
              </label>
              <input
                id="field-official-token-input"
                name="tts-field-official-token"
                className="tts-input mono"
                type="password"
                autoComplete="new-password"
                placeholder="Enter authorized official token"
                value={officialToken}
                onChange={(event) => setOfficialToken(event.target.value)}
              />
            </div>
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="field-verify-notes-input">
                Official Verification Notes
              </label>
              <input
                id="field-verify-notes-input"
                className="tts-input"
                type="text"
                placeholder="Verification / rejection rationale"
                value={verifyNotes}
                onChange={(event) => setVerifyNotes(event.target.value)}
              />
            </div>
            <button
              type="button"
              className="tts-btn-secondary"
              disabled={!isOnline || !officialToken.trim() || isAuthenticating}
              onClick={() => {
                void handleAuthCheck();
              }}
            >
              {isAuthenticating ? "Checking..." : "Authenticate Official"}
            </button>
          </div>

          {verifyError ? (
            <ErrorState code={verifyError.code} message={verifyError.message} />
          ) : null}

          {serverReports.length === 0 ? (
            <EmptyState
              title="No persisted backend field reports"
              description="Submit a field report above while online (or sync a queued report) to view persisted backend records."
            />
          ) : (
            <div className="tts-table-wrap">
              <table className="tts-table">
                <thead>
                  <tr>
                    <th>Report ID / Client Key</th>
                    <th>Type &amp; Target</th>
                    <th>Summary &amp; Submitter</th>
                    <th>Status</th>
                    <th>Official Action</th>
                  </tr>
                </thead>
                <tbody>
                  {serverReports.map((rep) => {
                    const isPrivateAssistance =
                      rep.report_type === "ASSISTANCE_REQUEST";
                    const redacted = isPrivateAssistance && !isAuthorizedOfficial;
                    const isPending =
                      rep.verification_status === "PENDING_VERIFICATION";
                    const canAct =
                      isOnline &&
                      isPending &&
                      officialToken.trim().length > 0 &&
                      isAuthorizedOfficial &&
                      verifyingReportId !== rep.report_id &&
                      Boolean(onVerifyServerReport);

                    return (
                      <tr key={rep.report_id}>
                        <td className="mono">
                          {rep.report_id}
                          <div style={{ fontSize: "0.72rem", color: "var(--tts-text-muted)" }}>
                            {rep.client_submission_id}
                          </div>
                        </td>
                        <td className="mono">
                          {rep.report_type}
                          <div style={{ fontSize: "0.74rem" }}>
                            {redacted
                              ? "[REDACTED — Official Auth Required]"
                              : rep.target_id}
                          </div>
                        </td>
                        <td>
                          {redacted
                            ? "[REDACTED PRIVATE ASSISTANCE DETAILS — Authenticate as authorized official to view]"
                            : rep.summary}
                          <div style={{ fontSize: "0.74rem", color: "var(--tts-text-muted)" }}>
                            By:{" "}
                            <span className="mono">
                              {redacted ? "redacted-household" : rep.submitted_by}
                            </span>{" "}
                            &middot; {rep.created_at}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`tts-badge ${
                              rep.verification_status === "VERIFIED"
                                ? "tts-badge--verified"
                                : rep.verification_status === "REJECTED"
                                  ? "tts-badge--critical"
                                  : "tts-badge--warning"
                            }`}
                          >
                            {rep.verification_status}
                          </span>
                          {rep.verified_by ? (
                            <div style={{ fontSize: "0.72rem", marginTop: "0.2rem" }}>
                              by {rep.verified_by}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {isPending ? (
                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="tts-btn-primary"
                                disabled={!canAct}
                                onClick={() =>
                                  void onVerifyServerReport?.(
                                    rep.report_id,
                                    "VERIFIED",
                                    verifyNotes.trim() || "Verified by official.",
                                    officialToken.trim()
                                  )
                                }
                              >
                                <CheckCircle2 size={13} aria-hidden="true" />
                                Verify
                              </button>
                              <button
                                type="button"
                                className="tts-btn-secondary"
                                disabled={!canAct}
                                onClick={() =>
                                  void onVerifyServerReport?.(
                                    rep.report_id,
                                    "REJECTED",
                                    verifyNotes.trim() || "Rejected by official.",
                                    officialToken.trim()
                                  )
                                }
                              >
                                <XCircle size={13} aria-hidden="true" />
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="mono" style={{ fontSize: "0.76rem" }}>
                              Finalized
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}
