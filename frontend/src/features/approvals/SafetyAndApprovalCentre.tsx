import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type {
  ApprovalDecision,
  EvacuationPlanResponse,
  OfficialApprovalRequest,
} from "../../types/contracts";

export interface SafetyAndApprovalCentreProps {
  activePlan: EvacuationPlanResponse | null;
  planDigest?: string | null;
  worldStateVersion?: string | null;
  planExpiresAt?: string | null;
  isMockMode: boolean;
  isInvalidated?: boolean;
  isPlanExpired: boolean;
  isSubmitting: boolean;
  error: { code?: string; message: string } | null;
  onAdvanceWorldState?: (
    scenarioId: string,
    blockedSegmentId: string,
    officialToken: string
  ) => Promise<void>;
  onSubmitApproval: (
    planId: string,
    payload: OfficialApprovalRequest,
    officialToken: string,
    expectedPlanDigest?: string
  ) => void;
}

/**
 * Independent Safety Gate Panel (`SAFE-01`..`SAFE-06`) & Official Approval Centre.
 * - Zero pre-populated privileged credentials in integrated mode.
 * - Requires server-issued `planDigest` (`If-Match`) and displays server-issued
 *   `worldStateVersion` / `planExpiresAt` without synthesizing client timestamps.
 */
export function SafetyAndApprovalCentre({
  activePlan,
  planDigest = null,
  worldStateVersion = null,
  planExpiresAt = null,
  isMockMode,
  isInvalidated = false,
  isPlanExpired,
  isSubmitting,
  error,
  onAdvanceWorldState,
  onSubmitApproval,
}: SafetyAndApprovalCentreProps) {
  const [officialToken, setOfficialToken] = useState<string>("");
  const [officialId, setOfficialId] = useState<string>("");
  const [officialName, setOfficialName] = useState<string>("");
  const [officialRole, setOfficialRole] = useState<string>("");
  const [decision, setDecision] = useState<ApprovalDecision>("APPROVE");
  const [rationale, setRationale] = useState<string>("");
  const [acknowledgesSimulation, setAcknowledgesSimulation] =
    useState<boolean>(false);
  const [confirmPublish, setConfirmPublish] = useState<boolean>(false);
  const [wsBlockedSegInput, setWsBlockedSegInput] = useState<string>(
    "SEG-DIRECT-ESCAPE-4"
  );
  const [isAdvancingWs, setIsAdvancingWs] = useState<boolean>(false);

  if (!activePlan) {
    return (
      <section className="tts-panel" aria-label="Safety gate and approval centre">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <ShieldCheck size={18} aria-hidden="true" />
            Safety Gate &amp; Official Approval Centre
          </h2>
        </div>
        <EmptyState
          title="No plan ready for safety review"
          description="Run a scenario first to inspect AGT-07 safety verification invariants and submit an authorized official decision."
        />
      </section>
    );
  }

  const safety = activePlan.safety_verification;
  const isBlocked =
    activePlan.lifecycle_status === "SAFETY_CHECK_BLOCKED" || !safety.passed;
  const isFinalized =
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" ||
    activePlan.lifecycle_status === "REJECTED_BY_OFFICIAL";

  const canSubmit =
    !isBlocked &&
    !isFinalized &&
    !isPlanExpired &&
    !isInvalidated &&
    Boolean(planDigest) &&
    acknowledgesSimulation &&
    confirmPublish &&
    rationale.trim().length >= 10 &&
    officialToken.trim().length > 0 &&
    officialId.trim().length >= 3 &&
    officialName.trim().length >= 2 &&
    officialRole.trim().length >= 2 &&
    !isSubmitting;

  const handlePopulateMockIdentity = () => {
    if (!isMockMode) return;
    setOfficialToken("mock-only-official-ic-104");
    setOfficialId("OFF-IC-104");
    setOfficialName("Capt. R. Nair");
    setOfficialRole("Incident Commander");
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || !planDigest) return;
    onSubmitApproval(
      activePlan.plan_id,
      {
        official_id: officialId.trim(),
        official_name: officialName.trim(),
        official_role: officialRole.trim(),
        decision,
        rationale: rationale.trim(),
        acknowledges_simulation_prototype: true,
      },
      officialToken.trim(),
      planDigest
    );
  };

  return (
    <div className="tts-stack">
      <div className="tts-page-hero">
        <div>
          <div className="tts-page-hero__eyebrow">
            COMMAND · NON-OVERRIDABLE SAFETY GATE &amp; HUMAN PUBLICATION AUTHORITY
          </div>
          <h2 className="tts-page-hero__title">
            {safety.passed ? (
              <ShieldCheck size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem", color: "var(--tts-safe-green)" }} />
            ) : (
              <ShieldAlert size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem", color: "var(--tts-signal-orange)" }} />
            )}
            Safety Verification &amp; Official Approval Centre
          </h2>
        </div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
          <LifecycleStatusBadge
            status={activePlan.lifecycle_status}
            invalidated={isInvalidated}
          />
          <span className="tts-badge tts-badge--neutral mono">
            <Lock size={12} aria-hidden="true" />
            override_permitted: false
          </span>
        </div>
      </div>

      <div className="tts-grid-2col">
      <section className="tts-panel tts-stack" aria-label="Independent safety gate panel">
        <div className="tts-panel__header">
          <h3 className="tts-panel__title">
            {safety.passed ? (
              <ShieldCheck size={18} aria-hidden="true" />
            ) : (
              <ShieldAlert size={18} aria-hidden="true" />
            )}
            Independent Safety Gate (`AGT-07`)
          </h3>
        </div>

        <div
          className={
            safety.passed
              ? "tts-callout tts-callout--verified"
              : "tts-callout tts-callout--critical"
          }
        >
          <strong>
            Verdict: {safety.passed ? "PASSED" : "BLOCKED"} (Report{" "}
            <span className="mono">{safety.report_id}</span>)
          </strong>
          {safety.blocking_reasons.length > 0 ? (
            <ul style={{ margin: "0.45rem 0 0", paddingLeft: "1.2rem" }}>
              {safety.blocking_reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: "0.35rem 0 0" }}>
              All six deterministic safety invariants (`SAFE-01`..`SAFE-06`) passed.
            </p>
          )}
        </div>

        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Rule</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {safety.invariant_results.map((inv) => (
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
      </section>

      <section className="tts-panel tts-stack" aria-label="Official approval interface">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <UserCheck size={18} aria-hidden="true" />
            Official Approval Review
          </h2>
          <LifecycleStatusBadge
            status={activePlan.lifecycle_status}
            invalidated={Boolean(isInvalidated || activePlan.invalidated_at)}
          />
        </div>

        <div className="tts-callout" style={{ fontSize: "0.84rem" }}>
          <div>
            <strong>Plan:</strong>{" "}
            <span className="mono">{activePlan.plan_id}</span> &middot;{" "}
            <strong>Contract:</strong>{" "}
            <span className="mono">v{activePlan.contract_version}</span> &middot;{" "}
            <strong>World State:</strong>{" "}
            <span className="mono">
              {worldStateVersion ?? "Unavailable (awaiting backend header)"}
            </span>
          </div>
          <div style={{ marginTop: "0.25rem" }}>
            <strong>Plan Digest (`If-Match`):</strong>{" "}
            <span className="mono">{planDigest ?? "Unavailable (refresh plan)"}</span>
          </div>
          <div style={{ marginTop: "0.25rem" }}>
            <strong>Created:</strong>{" "}
            <span className="mono">{activePlan.created_at}</span> &middot;{" "}
            <strong>Expires:</strong>{" "}
            <span className="mono">{planExpiresAt ?? "Not supplied"}</span> &middot;{" "}
            <strong>Status:</strong>{" "}
            {isInvalidated ? (
              <span className="tts-badge tts-badge--critical">INVALIDATED</span>
            ) : isPlanExpired ? (
              <span className="tts-badge tts-badge--critical">EXPIRED / STALE</span>
            ) : (
              <span className="tts-badge tts-badge--verified">VALID WINDOW</span>
            )}
          </div>
          <div style={{ marginTop: "0.35rem" }}>
            <strong>Executive Briefing Summary:</strong>{" "}
            {isInvalidated || activePlan.invalidated_at
              ? `WITHDRAWN — Briefing for ${activePlan.plan_id} was invalidated by world-state change and cannot be used as current operational guidance.`
              : activePlan.executive_briefing}
          </div>
        </div>

        {isBlocked ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Approval Disabled (Safety Gate Blocked):</strong> Plans
            failing `AGT-07` cannot proceed to official approval. Backend
            enforces HTTP `409 SAFETY_GATE_BLOCKED`.
          </div>
        ) : null}

        {isInvalidated ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Approval Disabled (Plan Invalidated):</strong> World state
            changed; this plan was invalidated and cannot be approved.
          </div>
        ) : null}

        {isPlanExpired ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Approval Disabled (Plan Expired / Stale):</strong> Re-run the
            scenario to generate a fresh plan before approval.
          </div>
        ) : null}

        {activePlan.official_approval ? (
          <div
            className={
              isInvalidated
                ? "tts-callout tts-callout--warning"
                : "tts-callout tts-callout--verified"
            }
          >
            <strong>
              {isInvalidated
                ? "Historical Official Approval Record (Archived — Withdrawn by World-State Invalidation):"
                : "Authoritative Official Record:"}
            </strong>{" "}
            <span className="mono">
              {activePlan.official_approval.decision}
            </span>{" "}
            by {activePlan.official_approval.official_name} (
            {activePlan.official_approval.official_role}) at{" "}
            <span className="mono">
              {activePlan.official_approval.decided_at}
            </span>
            <div className="mono" style={{ fontSize: "0.76rem", marginTop: "0.2rem" }}>
              Digest: {activePlan.official_approval.plan_digest}
            </div>
            <div style={{ marginTop: "0.3rem" }}>
              Rationale: {activePlan.official_approval.rationale}
            </div>
          </div>
        ) : null}

        {!isMockMode && onAdvanceWorldState ? (
          <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
            <strong>World-State Condition Update (`POST /api/v1/scenarios/.../world-state`):</strong>
            <div className="tts-form-row" style={{ marginTop: "0.35rem", alignItems: "end" }}>
              <div className="tts-form-group">
                <label className="tts-label" htmlFor="ws-segment-advance-input">
                  Newly Blocked Road Segment
                </label>
                <input
                  id="ws-segment-advance-input"
                  className="tts-input mono"
                  type="text"
                  value={wsBlockedSegInput}
                  onChange={(event) => setWsBlockedSegInput(event.target.value)}
                />
              </div>
              <button
                type="button"
                className="tts-btn-secondary"
                disabled={
                  !officialToken.trim() ||
                  !wsBlockedSegInput.trim() ||
                  isAdvancingWs
                }
                onClick={async () => {
                  setIsAdvancingWs(true);
                  try {
                    await onAdvanceWorldState(
                      activePlan.scenario_id,
                      wsBlockedSegInput.trim(),
                      officialToken.trim()
                    );
                  } finally {
                    setIsAdvancingWs(false);
                  }
                }}
              >
                {isAdvancingWs
                  ? "Advancing World State..."
                  : "Advance World State (Invalidate Prior Plans)"}
              </button>
            </div>
          </div>
        ) : null}

        {error ? <ErrorState code={error.code} message={error.message} /> : null}

        {isMockMode ? (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="tts-btn-secondary"
              onClick={handlePopulateMockIdentity}
            >
              Fill Isolated Local Mock Official (Mock Mode Only)
            </button>
          </div>
        ) : null}

        <form className="tts-stack" onSubmit={handleSubmit} autoComplete="off">
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="approval-token-input">
              Authenticated Official Credential (`X-Official-Token`)
            </label>
            <input
              id="approval-token-input"
              name="tts-official-token"
              className="tts-input mono"
              type="password"
              autoComplete="new-password"
              value={officialToken}
              onChange={(event) => setOfficialToken(event.target.value)}
              placeholder="Enter official authentication token"
              required
            />
            <span style={{ fontSize: "0.75rem", color: "var(--tts-text-muted)" }}>
              Backend verifies token &amp; derives official identity (`401`/`403` on unauthorized credentials).
            </span>
          </div>

          <div className="tts-form-row">
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-official-id">
                Official ID
              </label>
              <input
                id="approval-official-id"
                name="tts-official-id"
                className="tts-input mono"
                type="text"
                autoComplete="off"
                value={officialId}
                onChange={(event) => setOfficialId(event.target.value)}
                placeholder="e.g. OFF-IC-104"
                required
              />
            </div>

            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-official-role">
                Official Role
              </label>
              <input
                id="approval-official-role"
                name="tts-official-role"
                className="tts-input"
                type="text"
                autoComplete="off"
                value={officialRole}
                onChange={(event) => setOfficialRole(event.target.value)}
                placeholder="e.g. Incident Commander"
                required
              />
            </div>
          </div>

          <div className="tts-form-row">
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-official-name">
                Official Name
              </label>
              <input
                id="approval-official-name"
                name="tts-official-name"
                className="tts-input"
                type="text"
                autoComplete="off"
                value={officialName}
                onChange={(event) => setOfficialName(event.target.value)}
                placeholder="Authorized official full name"
                required
              />
            </div>

            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-decision-select">
                Official Decision
              </label>
              <select
                id="approval-decision-select"
                className="tts-select"
                value={decision}
                onChange={(event) =>
                  setDecision(event.target.value as ApprovalDecision)
                }
              >
                <option value="APPROVE">APPROVE FOR PUBLICATION</option>
                <option value="REJECT">REJECT PLAN</option>
              </select>
            </div>
          </div>

          <div className="tts-form-group">
            <label className="tts-label" htmlFor="approval-rationale-input">
              Auditable Decision Rationale (min 10 chars)
            </label>
            <textarea
              id="approval-rationale-input"
              className="tts-input"
              rows={3}
              minLength={10}
              placeholder="Document verification of safety invariants, shelter readiness, and road conditions..."
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
              required
            />
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.84rem" }}>
            <input
              type="checkbox"
              checked={acknowledgesSimulation}
              onChange={(event) =>
                setAcknowledgesSimulation(event.target.checked)
              }
            />
            <span>
              I acknowledge this is a simulated/historical prototype output
              (`acknowledges_simulation_prototype: true`).
            </span>
          </label>

          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.84rem" }}>
            <input
              type="checkbox"
              checked={confirmPublish}
              onChange={(event) => setConfirmPublish(event.target.checked)}
            />
            <span>
              I confirm my authoritative decision (`{decision}`) for{" "}
              <span className="mono">{activePlan.plan_id}</span>.
            </span>
          </label>

          <button
            type="submit"
            className="tts-btn-primary"
            disabled={!canSubmit}
          >
            {isSubmitting
              ? "Submitting Authoritative Decision..."
              : decision === "APPROVE"
              ? "Submit Official Approval"
              : "Submit Official Rejection"}
          </button>
        </form>
      </section>
      </div>
    </div>
  );
}
