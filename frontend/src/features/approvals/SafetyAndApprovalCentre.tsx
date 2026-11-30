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
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  ApprovalDecision,
  EvacuationPlanResponse,
  OfficialApprovalRequest,
} from "../../types/contracts";

export interface SafetyAndApprovalCentreProps {
  activePlan: EvacuationPlanResponse | null;
  dataset: DistrictMapDataset;
  isPlanExpired: boolean;
  isSubmitting: boolean;
  error: { code?: string; message: string } | null;
  onSubmitApproval: (
    planId: string,
    payload: OfficialApprovalRequest,
    officialToken: string
  ) => void;
}

/**
 * Independent Safety Gate Panel (`SAFE-01`..`SAFE-06`) & Official Approval Centre (`Part 4`).
 * Frontend button restrictions mirror safety/freshness state for operator clarity;
 * backend authorization, freshness, and safety gates remain authoritative.
 */
export function SafetyAndApprovalCentre({
  activePlan,
  dataset,
  isPlanExpired,
  isSubmitting,
  error,
  onSubmitApproval,
}: SafetyAndApprovalCentreProps) {
  const [officialToken, setOfficialToken] = useState<string>(
    "dev-official-token-ic-104"
  );
  const [officialId, setOfficialId] = useState<string>("OFF-IC-104");
  const [officialName, setOfficialName] = useState<string>("Capt. R. Nair");
  const [officialRole, setOfficialRole] = useState<string>(
    "Incident Commander"
  );
  const [decision, setDecision] = useState<ApprovalDecision>("APPROVE");
  const [rationale, setRationale] = useState<string>(
    "Safety gate passed all six invariants and primary evacuation corridor capacity is confirmed."
  );
  const [acknowledgesSimulation, setAcknowledgesSimulation] =
    useState<boolean>(true);
  const [confirmPublish, setConfirmPublish] = useState<boolean>(false);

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
    acknowledgesSimulation &&
    confirmPublish &&
    rationale.trim().length >= 10 &&
    officialToken.trim().length > 0 &&
    !isSubmitting;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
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
      officialToken.trim()
    );
  };

  return (
    <div className="tts-grid-2col">
      {/* Left: Independent Safety Gate Panel */}
      <section className="tts-panel tts-stack" aria-label="Independent safety gate panel">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            {safety.passed ? (
              <ShieldCheck size={18} aria-hidden="true" />
            ) : (
              <ShieldAlert size={18} aria-hidden="true" />
            )}
            Independent Safety Gate (`AGT-07`)
          </h2>
          <span className="tts-badge tts-badge--neutral mono">
            <Lock size={12} aria-hidden="true" />
            override_permitted: false
          </span>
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

      {/* Right: Official Approval Interface */}
      <section className="tts-panel tts-stack" aria-label="Official approval interface">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <UserCheck size={18} aria-hidden="true" />
            Official Approval Review
          </h2>
          <LifecycleStatusBadge status={activePlan.lifecycle_status} />
        </div>

        <div className="tts-callout" style={{ fontSize: "0.84rem" }}>
          <div>
            <strong>Plan:</strong>{" "}
            <span className="mono">{activePlan.plan_id}</span> &middot;{" "}
            <strong>Contract:</strong>{" "}
            <span className="mono">v{activePlan.contract_version}</span> &middot;{" "}
            <strong>Provenance:</strong>{" "}
            <span className="mono">{activePlan.data_provenance}</span>
          </div>
          <div style={{ marginTop: "0.25rem" }}>
            <strong>Created:</strong>{" "}
            <span className="mono">{activePlan.created_at}</span> &middot;{" "}
            <strong>Freshness:</strong>{" "}
            {isPlanExpired ? (
              <span className="tts-badge tts-badge--critical">EXPIRED / STALE</span>
            ) : (
              <span className="tts-badge tts-badge--verified">VALID WINDOW</span>
            )}
          </div>
          <div style={{ marginTop: "0.35rem" }}>
            <strong>Alert Preview ({dataset.alert_drafts[0]?.language_label}):</strong>{" "}
            {dataset.alert_drafts[0]?.headline}
          </div>
        </div>

        {isBlocked ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Approval Disabled (Safety Gate Blocked):</strong> Plans
            failing `AGT-07` cannot proceed to official approval. Backend also
            enforces HTTP `409 SAFETY_GATE_BLOCKED`.
          </div>
        ) : null}

        {isPlanExpired ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Approval Disabled (Plan Expired / Stale):</strong> Re-run the
            scenario to generate a fresh plan before approval.
          </div>
        ) : null}

        {activePlan.official_approval ? (
          <div className="tts-callout tts-callout--verified">
            <strong>Recorded Official Decision:</strong>{" "}
            <span className="mono">
              {activePlan.official_approval.decision}
            </span>{" "}
            by {activePlan.official_approval.official_name} (
            {activePlan.official_approval.official_role}) at{" "}
            <span className="mono">
              {activePlan.official_approval.decided_at}
            </span>
            <div style={{ marginTop: "0.3rem" }}>
              Rationale: {activePlan.official_approval.rationale}
            </div>
          </div>
        ) : null}

        {error ? <ErrorState code={error.code} message={error.message} /> : null}

        <form className="tts-stack" onSubmit={handleSubmit}>
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="approval-token-input">
              Authenticated Official Token (`X-Official-Token`)
            </label>
            <input
              id="approval-token-input"
              className="tts-input mono"
              type="password"
              value={officialToken}
              onChange={(event) => setOfficialToken(event.target.value)}
              placeholder="dev-official-token-ic-104"
              required
            />
            <span style={{ fontSize: "0.75rem", color: "var(--tts-text-muted)" }}>
              Backend verifies token &amp; role independently (`401`/`403` on unauthorized tokens).
            </span>
          </div>

          <div className="tts-form-row">
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-official-id">
                Official ID
              </label>
              <input
                id="approval-official-id"
                className="tts-input mono"
                type="text"
                value={officialId}
                onChange={(event) => setOfficialId(event.target.value)}
                required
              />
            </div>

            <div className="tts-form-group">
              <label className="tts-label" htmlFor="approval-official-role">
                Official Role
              </label>
              <input
                id="approval-official-role"
                className="tts-input"
                type="text"
                value={officialRole}
                onChange={(event) => setOfficialRole(event.target.value)}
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
                className="tts-input"
                type="text"
                value={officialName}
                onChange={(event) => setOfficialName(event.target.value)}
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
  );
}
