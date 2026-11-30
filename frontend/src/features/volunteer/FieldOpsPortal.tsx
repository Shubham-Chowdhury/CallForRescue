import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Construction,
  HardHat,
  HeartPulse,
  Lock,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "../../components/StatePanels";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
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

type HistoryCategoryFilter = "ALL" | FieldReportCategory;
type HistoryStatusFilter = "ALL" | "PENDING" | "SUBMITTED" | "FAILED";

function resolveReportStatusBadge(
  rep: QueuedFieldReport,
  isOnline: boolean
): { label: string; rawStatus: string; tone: "green" | "orange" | "muted" } {
  if (rep.verification_state === "VERIFIED") {
    return { label: "VERIFIED", rawStatus: "VERIFIED", tone: "green" };
  }
  if (rep.sync_status === "SYNCED") {
    return { label: "SUBMITTED", rawStatus: "SYNCED", tone: "green" };
  }
  if (rep.sync_status === "SYNCING") {
    return { label: "SYNCHRONIZING", rawStatus: "SYNCING", tone: "orange" };
  }
  if (rep.sync_status === "FAILED" || rep.sync_status === "CONFLICT") {
    return { label: "FAILED", rawStatus: rep.sync_status, tone: "orange" };
  }
  if (isOnline) {
    return { label: "PENDING SYNC", rawStatus: "QUEUED", tone: "orange" };
  }
  return { label: "SAVED LOCALLY", rawStatus: "QUEUED", tone: "muted" };
}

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
  const topology = useMemo(
    () => getScenarioTopology(activeScenarioId),
    [activeScenarioId]
  );

  const availableZones = useMemo(() => {
    if (topology) return topology.zones.map((z) => z.zone_id);
    if (dataset) return dataset.zones.map((z) => z.zone_id);
    return [];
  }, [topology, dataset]);

  const availableSegments = useMemo(() => {
    if (topology) return topology.road_segments.map((s) => s.segment_id);
    if (dataset) return dataset.road_segments.map((s) => s.segment_id);
    return [];
  }, [topology, dataset]);

  const availableShelters = useMemo(() => {
    if (topology) {
      return topology.shelters.map((s) => ({
        id: s.shelter_id,
        label: `${s.shelter_id} — ${s.name}`,
      }));
    }
    if (dataset) {
      return dataset.shelters
        .filter((s) => s.shelter_kind === "HUMAN")
        .map((s) => ({ id: s.shelter_id, label: `${s.shelter_id} — ${s.name}` }));
    }
    return [];
  }, [topology, dataset]);

  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    availableZones[0] ?? ""
  );
  const [category, setCategory] = useState<FieldReportCategory>("ROAD_CLOSURE");
  const [targetId, setTargetId] = useState<string>(availableSegments[0] ?? "");
  const [severity, setSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">(
    "CRITICAL"
  );
  const [summary, setSummary] = useState<string>("");
  const [catFilter, setCatFilter] = useState<HistoryCategoryFilter>("ALL");
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>("ALL");
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [officialToken, setOfficialToken] = useState<string>("");
  const [verifyNotes, setVerifyNotes] = useState<string>("");
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);

  const isAuthorizedOfficial = Boolean(
    officialAuthSession?.authenticated && officialAuthSession?.can_approve
  );

  const handleSelectCategory = (next: FieldReportCategory) => {
    setCategory(next);
    if (next === "ROAD_CLOSURE" && availableSegments.length > 0) {
      setTargetId(availableSegments[0]);
      setSeverity("CRITICAL");
    } else if (next === "SHELTER_OCCUPANCY" && availableShelters.length > 0) {
      setTargetId(availableShelters[0].id);
      setSeverity("INFO");
    } else if (next === "HOUSEHOLD_ASSISTANCE") {
      setTargetId(selectedZoneId || availableZones[0] || "");
      setSeverity("WARNING");
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!summary.trim()) return;
    const targetClean = targetId.trim() || selectedZoneId || "GENERAL";
    const submissionId = `FLD-${category}-${targetClean}-${Date.now()}`;
    onEnqueueReport({
      client_submission_id: submissionId,
      scenario_id: activeScenarioId || undefined,
      category,
      target_id: targetClean,
      summary: summary.trim(),
      severity,
      submitted_by: "vol-field-unit-01",
    });
    setSummary("");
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

  const queueCounts = useMemo(() => {
    let pending = 0;
    let submitted = 0;
    let failed = 0;
    for (const r of reports) {
      if (r.sync_status === "SYNCED") submitted += 1;
      else if (r.sync_status === "FAILED" || r.sync_status === "CONFLICT")
        failed += 1;
      else pending += 1;
    }
    return { pending, submitted, failed };
  }, [reports]);

  const filteredLocalReports = useMemo(() => {
    return reports.filter((r) => {
      if (catFilter !== "ALL" && r.category !== catFilter) return false;
      if (
        statusFilter === "PENDING" &&
        r.sync_status !== "QUEUED" &&
        r.sync_status !== "SYNCING"
      ) {
        return false;
      }
      if (statusFilter === "SUBMITTED" && r.sync_status !== "SYNCED") {
        return false;
      }
      if (
        statusFilter === "FAILED" &&
        r.sync_status !== "FAILED" &&
        r.sync_status !== "CONFLICT"
      ) {
        return false;
      }
      return true;
    });
  }, [reports, catFilter, statusFilter]);

  const targetSuggestions =
    category === "ROAD_CLOSURE"
      ? availableSegments
      : category === "SHELTER_OCCUPANCY"
        ? availableShelters.map((s) => s.id)
        : availableZones;

  return (
    <section
      className="tts-fld-page"
      aria-label="Field operations and volunteer portal"
    >
      {/* 1. Rugged Mobile-First Context Bar */}
      <header className="tts-fld-header">
        <div>
          <div className="tts-fld-header__eyebrow mono">
            FIELD APP · RUGGED OFFLINE REPORTING
          </div>
          <h2 className="tts-fld-header__title">
            <HardHat
              size={20}
              aria-hidden="true"
              style={{ verticalAlign: "-3px", marginRight: "0.45rem" }}
            />
            FIELD OPERATIONS
            <span className="sr-only">
              {" "}— Field Operations &amp; Shelter Staff Portal
            </span>
          </h2>
        </div>

        <div className="tts-fld-conn-strip">
          <span
            className={`tts-chief-pill ${
              isOnline ? "tts-chief-pill--green" : "tts-chief-pill--red"
            }`}
          >
            {isOnline ? (
              <>
                <Wifi size={12} aria-hidden="true" /> ONLINE
              </>
            ) : (
              <>
                <WifiOff size={12} aria-hidden="true" /> OFFLINE (QUEUING LOCALLY)
              </>
            )}
          </span>
          <span className="tts-badge tts-badge--neutral mono">
            SCENARIO: {activeScenarioId || "ACTIVE"}
          </span>
          {availableZones.length > 0 ? (
            <select
              aria-label="Operational zone"
              className="tts-fld-zone-select mono"
              value={selectedZoneId}
              onChange={(e) => setSelectedZoneId(e.target.value)}
            >
              {availableZones.map((z) => (
                <option key={z} value={z}>
                  ZONE: {z}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </header>

      {/* 2. Rugged Two-Column Desktop / Single-Column Mobile Workspace */}
      <div className="tts-fld-workspace">
        {/* PRIMARY REPORTING DECK */}
        <div className="tts-fld-main">
          {/* Three Immediate One-Tap Primary Actions */}
          <div
            className="tts-fld-actions"
            role="group"
            aria-label="Primary field reporting actions"
          >
            <button
              type="button"
              className={`tts-fld-action-btn ${
                category === "ROAD_CLOSURE"
                  ? "tts-fld-action-btn--active-orange"
                  : ""
              }`}
              aria-pressed={category === "ROAD_CLOSURE"}
              onClick={() => handleSelectCategory("ROAD_CLOSURE")}
            >
              <Construction size={20} aria-hidden="true" />
              <span>
                <strong>REPORT ROAD CLOSURE</strong>
                <small>Blocked, flooded, or unsafe road segment</small>
              </span>
            </button>

            <button
              type="button"
              className={`tts-fld-action-btn ${
                category === "HOUSEHOLD_ASSISTANCE"
                  ? "tts-fld-action-btn--active-orange"
                  : ""
              }`}
              aria-pressed={category === "HOUSEHOLD_ASSISTANCE"}
              onClick={() => handleSelectCategory("HOUSEHOLD_ASSISTANCE")}
            >
              <HeartPulse size={20} aria-hidden="true" />
              <span>
                <strong>REPORT ASSISTANCE NEEDED</strong>
                <small>Residents needing medical or mobility help</small>
              </span>
            </button>

            <button
              type="button"
              className={`tts-fld-action-btn ${
                category === "SHELTER_OCCUPANCY"
                  ? "tts-fld-action-btn--active-orange"
                  : ""
              }`}
              aria-pressed={category === "SHELTER_OCCUPANCY"}
              onClick={() => handleSelectCategory("SHELTER_OCCUPANCY")}
            >
              <Building2 size={20} aria-hidden="true" />
              <span>
                <strong>SHELTER CHECK-IN</strong>
                <small>Record arrivals (separate from planned allocation)</small>
              </span>
            </button>
          </div>

          {/* Focused Rapid Reporting Form */}
          <form className="tts-fld-form" onSubmit={handleSubmit}>
            <div className="tts-fld-form__head">
              <strong className="mono">
                {category === "ROAD_CLOSURE"
                  ? "ROAD CLOSURE REPORT"
                  : category === "SHELTER_OCCUPANCY"
                    ? "SHELTER CHECK-IN REPORT"
                    : "ASSISTANCE NEEDED REPORT"}
              </strong>
              <span className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-muted-grey)" }}>
                {summary.trim().length} / 240
              </span>
            </div>

            <div className="tts-form-group">
              <label className="tts-label" htmlFor="field-target-input">
                Target Segment / Shelter / Household ID
              </label>
              <input
                id="field-target-input"
                className="tts-input mono tts-fld-input"
                type="text"
                list="field-target-options"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder={
                  category === "ROAD_CLOSURE"
                    ? "Select or enter road segment ID"
                    : category === "SHELTER_OCCUPANCY"
                      ? "Select or enter shelter ID"
                      : "Enter zone or household reference"
                }
                required
              />
              <datalist id="field-target-options">
                {targetSuggestions.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>

              {targetSuggestions.length > 0 ? (
                <div className="tts-fld-quick-chips">
                  {targetSuggestions.slice(0, 6).map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`tts-fld-chip mono ${
                        targetId === item ? "tts-fld-chip--active" : ""
                      }`}
                      onClick={() => setTargetId(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="tts-form-group">
              <label className="tts-label" htmlFor="field-summary-input">
                Field Observation Summary
              </label>
              <textarea
                id="field-summary-input"
                className="tts-input tts-fld-input"
                rows={3}
                maxLength={240}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={
                  category === "ROAD_CLOSURE"
                    ? "Describe blockage, water level, or structural damage..."
                    : category === "SHELTER_OCCUPANCY"
                      ? "Record reported arrivals count and shelter desk status..."
                      : "Describe assistance need without exposing unnecessary private PII..."
                }
                required
              />
            </div>

            <div className="tts-fld-sev-row">
              <span className="tts-label">Severity</span>
              <div className="tts-fld-sev-group" role="group" aria-label="Report severity">
                {(["INFO", "WARNING", "CRITICAL"] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`tts-fld-sev-btn mono ${
                      severity === lvl ? "tts-fld-sev-btn--active" : ""
                    }`}
                    onClick={() => setSeverity(lvl)}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="tts-fld-notice">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                <strong>FIELD REPORT (PENDING_VERIFICATION):</strong>{" "}
                {category === "ROAD_CLOSURE"
                  ? "Submitted road observations await official verification and do not automatically alter the authoritative evacuation plan."
                  : category === "SHELTER_OCCUPANCY"
                    ? "Reported arrivals are recorded separately from planned allocations and officially verified occupancy."
                    : "Submitting an assistance report does not confirm that rescue personnel have been dispatched."}
              </span>
            </div>

            <button type="submit" className="tts-fld-submit-btn">
              <UploadCloud size={18} aria-hidden="true" />
              Queue Offline Field Report
            </button>
          </form>
        </div>

        {/* SYNC QUEUE, HISTORY & OFFICIAL VERIFICATION COLUMN */}
        <div className="tts-fld-side">
          {/* Compact Offline Sync Status Bar */}
          <section
            className="tts-fld-panel"
            aria-label="Offline synchronization queue"
          >
            <div className="tts-fld-panel__head">
              <div>
                <h3 className="tts-evac-panel-title">SYNC QUEUE &amp; HISTORY</h3>
                <span className="tts-evac-panel-sub mono">
                  IndexedDB idempotent queue · Voice calls deferred
                </span>
              </div>
              <button
                type="button"
                className="tts-fld-sync-btn mono"
                disabled={!isOnline || isSyncing || reports.length === 0}
                onClick={onSyncReports}
              >
                <RefreshCw
                  size={13}
                  aria-hidden="true"
                  className={isSyncing ? "tts-spin" : ""}
                />
                {isSyncing ? "SYNCING..." : "SYNC NOW"}
              </button>
            </div>

            <div className="tts-fld-sync-counts">
              <div className="tts-fld-count">
                <strong style={{ color: "var(--tts-signal-orange)" }}>
                  {queueCounts.pending}
                </strong>
                <span>PENDING</span>
              </div>
              <div className="tts-fld-count">
                <strong style={{ color: "var(--tts-safe-green)" }}>
                  {queueCounts.submitted}
                </strong>
                <span>SUBMITTED</span>
              </div>
              <div className="tts-fld-count">
                <strong
                  style={{
                    color:
                      queueCounts.failed > 0
                        ? "var(--tts-signal-orange)"
                        : "var(--tts-muted-grey)",
                  }}
                >
                  {queueCounts.failed}
                </strong>
                <span>FAILED</span>
              </div>
            </div>

            {/* Filters */}
            <div className="tts-fld-filters">
              <select
                aria-label="Filter report type"
                className="tts-fld-filter-sel mono"
                value={catFilter}
                onChange={(e) =>
                  setCatFilter(e.target.value as HistoryCategoryFilter)
                }
              >
                <option value="ALL">All Types</option>
                <option value="ROAD_CLOSURE">Road Closure</option>
                <option value="HOUSEHOLD_ASSISTANCE">Assistance</option>
                <option value="SHELTER_OCCUPANCY">Shelter Check-In</option>
              </select>

              <select
                aria-label="Filter report status"
                className="tts-fld-filter-sel mono"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as HistoryStatusFilter)
                }
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending / Local</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="FAILED">Failed</option>
              </select>
            </div>

            {filteredLocalReports.length === 0 ? (
              <EmptyState
                title="No queued field reports"
                description="Use the three reporting actions to queue observations offline or submit online."
              />
            ) : (
              <div className="tts-fld-list">
                {filteredLocalReports.map((rep) => {
                  const badge = resolveReportStatusBadge(rep, isOnline);
                  const isOpen = expandedReportId === rep.client_submission_id;
                  const isFailed =
                    rep.sync_status === "FAILED" ||
                    rep.sync_status === "CONFLICT";
                  return (
                    <div
                      key={rep.client_submission_id}
                      className="tts-fld-item"
                    >
                      <button
                        type="button"
                        className="tts-fld-item__btn"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedReportId(
                            isOpen ? null : rep.client_submission_id
                          )
                        }
                      >
                        <div className="tts-fld-item__main">
                          <div className="mono tts-fld-item__meta">
                            {rep.category} · {rep.target_id}
                          </div>
                          <strong>{rep.summary}</strong>
                        </div>
                        <div className="tts-fld-item__right">
                          <span
                            className={`tts-chief-pill tts-chief-pill--${badge.tone}`}
                          >
                            {badge.label}
                          </span>
                          <span className="sr-only">{badge.rawStatus}</span>
                          {isOpen ? (
                            <ChevronUp size={14} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={14} aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {isFailed ? (
                        <div className="tts-fld-item__retry">
                          <span className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-signal-orange)" }}>
                            {rep.conflict_reason ?? "Sync failed — retained locally"}
                          </span>
                          <button
                            type="button"
                            className="tts-fld-sync-btn mono"
                            disabled={!isOnline || isSyncing}
                            onClick={onSyncReports}
                          >
                            RETRY
                          </button>
                        </div>
                      ) : null}

                      {isOpen ? (
                        <div className="tts-fld-item__details mono">
                          <div>Submission ID: {rep.client_submission_id}</div>
                          <div>Sync Status: {rep.sync_status}</div>
                          <div>Verification: {rep.verification_state}</div>
                          <div>Recorded: {rep.created_at}</div>
                          {rep.server_report_id ? (
                            <div>Server Report: {rep.server_report_id}</div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Official Field Report Verification Queue (Preserved C11 PII Redaction & Verification) */}
          {!isMockMode ? (
            <section
              className="tts-fld-panel"
              aria-label="Official field report verification queue"
            >
              <div className="tts-fld-panel__head">
                <div>
                  <h3 className="tts-evac-panel-title">
                    <ShieldCheck
                      size={15}
                      aria-hidden="true"
                      style={{ verticalAlign: "-2px", marginRight: "0.35rem" }}
                    />
                    OFFICIAL VERIFICATION QUEUE
                  </h3>
                  <span className="tts-evac-panel-sub">
                    Private assistance details remain redacted until an official
                    authenticates.
                  </span>
                </div>
                {onRefreshServerReports ? (
                  <button
                    type="button"
                    className="tts-fld-chip mono"
                    disabled={!isOnline}
                    onClick={onRefreshServerReports}
                  >
                    Refresh
                  </button>
                ) : null}
              </div>

              {verifyError ? (
                <ErrorState
                  code={verifyError.code}
                  message={verifyError.message}
                />
              ) : null}

              <div className="tts-fld-auth-row">
                <div className="tts-form-group" style={{ flex: "1 1 180px" }}>
                  <label className="tts-label" htmlFor="field-official-token">
                    Official Credential
                  </label>
                  <input
                    id="field-official-token"
                    className="tts-input mono"
                    type="password"
                    autoComplete="new-password"
                    value={officialToken}
                    onChange={(e) => setOfficialToken(e.target.value)}
                    placeholder="Enter official token"
                  />
                </div>
                <button
                  type="button"
                  className="tts-fld-sync-btn mono"
                  style={{ alignSelf: "flex-end", minHeight: "42px" }}
                  disabled={!officialToken.trim() || isAuthenticating}
                  onClick={() => void handleAuthCheck()}
                >
                  <Lock size={12} aria-hidden="true" />
                  {isAuthenticating ? "Checking..." : "Authenticate Official"}
                </button>
              </div>

              {isAuthorizedOfficial ? (
                <div className="tts-form-group">
                  <label className="tts-label" htmlFor="field-verify-notes">
                    Official Verification Notes
                  </label>
                  <input
                    id="field-verify-notes"
                    className="tts-input"
                    type="text"
                    value={verifyNotes}
                    onChange={(e) => setVerifyNotes(e.target.value)}
                    placeholder="Verification rationale (advances world state on road closures)"
                  />
                </div>
              ) : null}

              {serverReports.length === 0 ? (
                <EmptyState
                  title="No server field reports recorded"
                  description="Synchronized field reports appear here for official review."
                />
              ) : (
                <div className="tts-table-wrap">
                  <table className="tts-table">
                    <thead>
                      <tr>
                        <th>Report</th>
                        <th>Summary</th>
                        <th>Status / Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {serverReports.map((rep) => {
                        const isPrivateAssistance =
                          rep.report_type === "ASSISTANCE_REQUEST";
                        const canSeeDetails =
                          !isPrivateAssistance || isAuthorizedOfficial;
                        return (
                          <tr key={rep.report_id}>
                            <td className="mono" style={{ fontSize: "0.72rem" }}>
                              <strong>{rep.report_id}</strong>
                              <div>{rep.report_type}</div>
                              <div>{rep.target_id}</div>
                              <div style={{ color: "var(--tts-muted-grey)" }}>
                                {canSeeDetails
                                  ? rep.submitted_by
                                  : "redacted-household"}
                              </div>
                            </td>
                            <td style={{ fontSize: "0.78rem" }}>
                              {canSeeDetails ? (
                                rep.summary
                              ) : (
                                <span
                                  className="mono"
                                  style={{ color: "var(--tts-signal-orange)" }}
                                >
                                  REDACTED PRIVATE ASSISTANCE DETAILS
                                </span>
                              )}
                            </td>
                            <td>
                              <span className="tts-badge tts-badge--neutral mono">
                                {rep.verification_status}
                              </span>
                              {isAuthorizedOfficial &&
                              rep.verification_status === "PENDING_VERIFICATION" &&
                              onVerifyServerReport ? (
                                <div
                                  style={{
                                    display: "flex",
                                    gap: "0.35rem",
                                    marginTop: "0.35rem",
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="tts-fld-chip mono"
                                    disabled={verifyingReportId === rep.report_id}
                                    onClick={() =>
                                      void onVerifyServerReport(
                                        rep.report_id,
                                        "VERIFIED",
                                        verifyNotes.trim() ||
                                          "Verified by official.",
                                        officialToken.trim()
                                      )
                                    }
                                  >
                                    <CheckCircle2 size={12} aria-hidden="true" />{" "}
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    className="tts-fld-chip mono"
                                    disabled={verifyingReportId === rep.report_id}
                                    onClick={() =>
                                      void onVerifyServerReport(
                                        rep.report_id,
                                        "REJECTED",
                                        verifyNotes.trim() ||
                                          "Rejected by official.",
                                        officialToken.trim()
                                      )
                                    }
                                  >
                                    <XCircle size={12} aria-hidden="true" />{" "}
                                    Reject
                                  </button>
                                </div>
                              ) : null}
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
        </div>
      </div>
    </section>
  );
}
