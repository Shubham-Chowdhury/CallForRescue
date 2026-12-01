import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Database,
  FileText,
  History,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Drawer } from "../../components/Drawer";
import { EmptyState, ErrorState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import type { DemoApprovalReview, FetchTimeToSafetyApiClient } from "../../services/httpApiClient";
import { DemoVoiceAlert, useDemoSession } from "./DemoVoiceAlert";
import type {
  AuthSessionResponse,
  EvacuationPlanResponse,
  OfficialApprovalRequest,
  OperationalEventRecord,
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
  officialAuthSession?: AuthSessionResponse | null;
  demoClient?: FetchTimeToSafetyApiClient;
  onApproveDemo?: (planId: string, review: DemoApprovalReview, csrf: string) => void;
  onAuthenticateOfficial?: (token: string) => Promise<void>;
  operationalEvents?: OperationalEventRecord[];
  approvedCommunicationsCount?: number;
  onReviewFullPlan?: () => void;
  onViewApprovedBriefing?: () => void;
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

type LifecycleStageState = "done" | "current" | "future" | "blocked";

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
  officialAuthSession = null,
  demoClient,
  onApproveDemo,
  onAuthenticateOfficial,
  operationalEvents = [],
  approvedCommunicationsCount = 0,
  onReviewFullPlan,
  onViewApprovedBriefing,
  onAdvanceWorldState,
  onSubmitApproval,
}: SafetyAndApprovalCentreProps) {
  const [officialToken, setOfficialToken] = useState<string>("demo-ic-token");
  const [officialId, setOfficialId] = useState<string>("OFF-IC-104");
  const [officialName, setOfficialName] = useState<string>("Capt. R. Nair");
  const [officialRole, setOfficialRole] = useState<string>("Incident Commander");
  const [rationale, setRationale] = useState<string>(
    "Approved for simulation following independent safety verification and review of evacuation constraints."
  );
  const [acknowledgesSimulation, setAcknowledgesSimulation] =
    useState<boolean>(true);
  const [confirmPublish, setConfirmPublish] = useState<boolean>(true);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState<boolean>(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = useState<boolean>(false);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [wsBlockedSegInput, setWsBlockedSegInput] = useState<string>(
    "SEG-DIRECT-ESCAPE-4"
  );
  const [isAdvancingWs, setIsAdvancingWs] = useState<boolean>(false);
  const relevantDemoClient = !isMockMode && activePlan?.is_simulated
    ? demoClient : undefined;
  const { session: demo, startPairing, pairing, pairingError } = useDemoSession(relevantDemoClient);

  // Sync verified backend official session identity when authenticated
  useEffect(() => {
    if (officialAuthSession?.authenticated) {
      if (officialAuthSession.official_id && !officialId) {
        setOfficialId(officialAuthSession.official_id);
      }
      if (officialAuthSession.official_name && !officialName) {
        setOfficialName(officialAuthSession.official_name);
      }
      if (officialAuthSession.official_role && !officialRole) {
        setOfficialRole(officialAuthSession.official_role);
      }
    }
  }, [officialAuthSession, officialId, officialName, officialRole]);

  const planMetrics = useMemo(() => {
    if (!activePlan) return null;
    const topology = getScenarioTopology(activePlan.scenario_id);
    const totalZones = activePlan.zone_tts_results.length;
    const feasibleZones = activePlan.zone_tts_results.filter(
      (z) =>
        z.evacuation_feasible !== false &&
        z.time_to_safety_minutes !== null &&
        z.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED"
    ).length;

    const zoneIds = Array.from(
      new Set([
        ...activePlan.zone_tts_results.map((z) => z.zone_id),
        ...activePlan.shelter_allocations.map((a) => a.zone_id),
      ])
    );

    let totalAssigned = 0;
    let totalUnresolved = 0;
    let totalPop = 0;
    let popKnown = true;

    for (const zId of zoneIds) {
      const allocs = activePlan.shelter_allocations.filter(
        (a) => a.zone_id === zId
      );
      const assigned = allocs.reduce((s, a) => s + a.assigned_population, 0);
      const unresolved = allocs.reduce(
        (m, a) => Math.max(m, a.unassigned_overflow),
        0
      );
      totalAssigned += assigned;
      totalUnresolved += unresolved;
      const topoZone = topology?.zones.find((z) => z.zone_id === zId);
      if (topoZone) {
        totalPop += topoZone.population;
      } else if (allocs.length > 0) {
        totalPop += assigned + unresolved;
      } else {
        popKnown = false;
      }
    }

    const assignedShelters = new Set(
      activePlan.shelter_allocations
        .filter((a) => a.assigned_population > 0 && a.shelter_id !== "NONE")
        .map((a) => a.shelter_id)
    ).size;

    const effectiveExpiresAt = planExpiresAt ?? activePlan.expires_at ?? null;
    let remainingValidityLabel = "Not supplied";
    if (effectiveExpiresAt) {
      const diffMs = Date.parse(effectiveExpiresAt) - Date.now();
      if (Number.isFinite(diffMs)) {
        if (diffMs <= 0) {
          remainingValidityLabel = "Expired";
        } else {
          const mins = Math.round(diffMs / 60_000);
          remainingValidityLabel =
            mins >= 60
              ? `${Math.floor(mins / 60)}h ${mins % 60}m remaining`
              : `${mins} min remaining`;
        }
      }
    }

    return {
      totalZones,
      feasibleZones,
      totalAssigned,
      totalUnresolved,
      affectedPopulation: popKnown ? totalPop : null,
      assignedShelters,
      effectiveExpiresAt,
      remainingValidityLabel,
    };
  }, [activePlan, planExpiresAt]);

  if (!activePlan || !planMetrics) {
    return (
      <section
        className="tts-appr-page"
        aria-label="Safety gate and approval centre"
      >
        <header className="tts-appr-header">
          <div>
            <h2 className="tts-appr-header__title">OFFICIAL APPROVAL</h2>
            <p className="tts-appr-header__sub">
              Review, authorize and publish verified evacuation plans.
            </p>
          </div>
        </header>
        <EmptyState
          title="No plan ready for official review"
          description="Run a scenario first to inspect AGT-07 safety verification and submit an authorized official decision."
        />
      </section>
    );
  }

  const safety = activePlan.safety_verification;
  const effectiveInvalidated = Boolean(
    isInvalidated || activePlan.invalidated_at
  );
  const isSafetyBlocked =
    activePlan.lifecycle_status === "SAFETY_CHECK_BLOCKED" || !safety.passed;
  const isApproved =
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    !effectiveInvalidated;
  const isRejected =
    activePlan.lifecycle_status === "REJECTED_BY_OFFICIAL";
  const isFinalized = isApproved || isRejected;

  const passedRulesCount = safety.invariant_results.filter(
    (r) => r.passed
  ).length;
  const totalRulesCount = safety.invariant_results.length;

  const canDecide =
    !isSafetyBlocked &&
    !isFinalized &&
    !isPlanExpired &&
    !effectiveInvalidated &&
    Boolean(planDigest) &&
    acknowledgesSimulation &&
    confirmPublish &&
    rationale.trim().length >= 10 &&
    officialToken.trim().length > 0 &&
    officialId.trim().length >= 3 &&
    officialName.trim().length >= 2 &&
    officialRole.trim().length >= 2 &&
    !isSubmitting;

  const demoEnrollment = (
    <>
      {demo?.pairing_code ? (
        <p>Waiting for local operator pairing. Code <strong className="mono">{demo.pairing_code}</strong>.</p>
      ) : (
        <button type="button" className="tts-evac-tab" disabled={pairing}
          onClick={() => void startPairing()}>
          {pairing ? "Starting session..." : "Prepare demo official session"}
        </button>
      )}
      {pairingError ? <p role="alert">{pairingError}</p> : null}
    </>
  );

  const handlePopulateMockIdentity = () => {
    if (!isMockMode) return;
    setOfficialToken("mock-only-official-ic-104");
    setOfficialId("OFF-IC-104");
    setOfficialName("Capt. R. Nair");
    setOfficialRole("Incident Commander");
  };

  const dispatchDecision = (decision: "APPROVE" | "REJECT") => {
    if (!canDecide || !planDigest) return;
    setConfirmDialogOpen(false);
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

  // Derive truthful 5-stage horizontal lifecycle indicator
  const lifecycleStages: Array<{
    label: string;
    detail?: string;
    state: LifecycleStageState;
  }> = (() => {
    const revLabel =
      typeof activePlan.plan_revision === "number"
        ? `Rev ${activePlan.plan_revision}`
        : undefined;

    if (isSafetyBlocked) {
      return [
        { label: "Draft", state: "done" },
        { label: "Computed", detail: revLabel, state: "done" },
        { label: "Safety Verified", detail: "BLOCKED", state: "blocked" },
        { label: "Official Approval", state: "future" },
        { label: "Published", state: "future" },
      ];
    }
    if (effectiveInvalidated) {
      return [
        { label: "Draft", state: "done" },
        { label: "Computed", detail: revLabel, state: "done" },
        { label: "Safety Verified", state: "done" },
        { label: "Official Approval", detail: "WITHDRAWN", state: "blocked" },
        { label: "Published", detail: "INVALIDATED", state: "blocked" },
      ];
    }
    if (isPlanExpired) {
      return [
        { label: "Draft", state: "done" },
        { label: "Computed", detail: revLabel, state: "done" },
        { label: "Safety Verified", state: "done" },
        { label: "Official Approval", detail: "EXPIRED", state: "blocked" },
        { label: "Published", state: "future" },
      ];
    }
    if (isRejected) {
      return [
        { label: "Draft", state: "done" },
        { label: "Computed", detail: revLabel, state: "done" },
        { label: "Safety Verified", state: "done" },
        { label: "Official Approval", detail: "REJECTED", state: "blocked" },
        { label: "Published", state: "future" },
      ];
    }
    if (isApproved) {
      return [
        { label: "Draft", state: "done" },
        { label: "Computed", detail: revLabel, state: "done" },
        { label: "Safety Verified", state: "done" },
        { label: "Official Approval", state: "done" },
        { label: "Published", detail: revLabel, state: "done" },
      ];
    }
    return [
      { label: "Draft", state: "done" },
      { label: "Computed", detail: revLabel, state: "done" },
      { label: "Safety Verified", state: "done" },
      { label: "Official Approval", detail: "Awaiting Decision", state: "current" },
      { label: "Published", state: "future" },
    ];
  })();

  return (
    <section
      className="tts-appr-page"
      aria-label="Official approval and safety verification"
    >
      {/* 1. Compact Editorial Header */}
      <header className="tts-appr-header">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              flexWrap: "wrap",
            }}
          >
            <h2 className="tts-appr-header__title">OFFICIAL APPROVAL</h2>
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={effectiveInvalidated}
            />
            {typeof activePlan.plan_revision === "number" ? (
              <span className="tts-badge tts-badge--neutral mono">
                REV {activePlan.plan_revision}
              </span>
            ) : null}
          </div>
          <p className="tts-appr-header__sub">
            Review, authorize and publish verified evacuation plans.
          </p>
        </div>

        <div className="tts-appr-header__actions">
          {onReviewFullPlan ? (
            <button
              type="button"
              className="tts-evac-tab"
              onClick={onReviewFullPlan}
            >
              <ClipboardList size={14} aria-hidden="true" />
              Review Full Plan
            </button>
          ) : null}
          <button
            type="button"
            className="tts-evac-tab"
            onClick={() => setAuditDrawerOpen(true)}
          >
            <History size={14} aria-hidden="true" />
            Audit History
          </button>
        </div>
      </header>

      {/* 2. Primary Split Workspace: 70% Official Approval / 30% Compact Safety Verification */}
      <div className="tts-appr-workspace">
        {/* LEFT 70% — OFFICIAL APPROVAL WORKSPACE */}
        <section
          className="tts-appr-main"
          aria-label="Official approval interface"
        >
          {/* Hard Block / Expiry / Invalidation Banners */}
          {isSafetyBlocked ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <strong>Approval Disabled (Safety Gate Blocked):</strong> Plans
              failing `AGT-07` cannot proceed to official approval. Backend
              enforces HTTP `409 SAFETY_GATE_BLOCKED`.
            </div>
          ) : null}

          {effectiveInvalidated ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <strong>Plan WITHDRAWN — Approval Disabled:</strong> World state
              changed; this plan was invalidated and its briefing is withdrawn.
              Recalculate a fresh plan before authorization.
            </div>
          ) : null}

          {effectiveInvalidated && activePlan.official_approval ? (
            <div className="tts-callout tts-callout--warning">
              <strong>
                Historical Official Approval Record (Archived — Withdrawn by
                World-State Invalidation):
              </strong>{" "}
              <span className="mono">
                {activePlan.official_approval.decision}
              </span>{" "}
              by {activePlan.official_approval.official_name} (
              {activePlan.official_approval.official_role}) at{" "}
              <span className="mono">
                {activePlan.official_approval.decided_at}
              </span>
            </div>
          ) : null}

          {isPlanExpired && !effectiveInvalidated ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <strong>Approval Disabled (Plan Expired / Stale):</strong> Plan
              validity window has elapsed. Re-run the scenario to generate a
              fresh plan before approval.
            </div>
          ) : null}

          {error ? (
            <ErrorState code={error.code} message={error.message} />
          ) : null}

          {/* SECTION A: PLAN REVIEW */}
          <div className="tts-appr-section">
            <div className="tts-appr-section__head">
              <h3 className="tts-appr-section__title">A. PLAN REVIEW</h3>
              {onReviewFullPlan ? (
                <button
                  type="button"
                  className="tts-appr-link-btn mono"
                  onClick={onReviewFullPlan}
                >
                  Review Full Plan <ArrowRight size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div className="tts-appr-review-grid">
              <div className="tts-appr-stat">
                <span className="tts-appr-stat__val">
                  {planMetrics.affectedPopulation !== null
                    ? planMetrics.affectedPopulation.toLocaleString()
                    : "N/A"}
                </span>
                <span className="tts-appr-stat__lbl">Affected Population</span>
              </div>

              <div className="tts-appr-stat">
                <span className="tts-appr-stat__val tts-appr-stat__val--green">
                  {planMetrics.feasibleZones} / {planMetrics.totalZones}
                </span>
                <span className="tts-appr-stat__lbl">
                  Feasible Assignments ({planMetrics.totalAssigned.toLocaleString()}{" "}
                  planned)
                </span>
              </div>

              <div className="tts-appr-stat">
                <span
                  className={`tts-appr-stat__val ${
                    planMetrics.totalUnresolved > 0
                      ? "tts-appr-stat__val--orange"
                      : "tts-appr-stat__val--green"
                  }`}
                >
                  {planMetrics.totalUnresolved.toLocaleString()}
                </span>
                <span className="tts-appr-stat__lbl">
                  Unresolved Population
                </span>
              </div>

              <div className="tts-appr-stat">
                <span className="tts-appr-stat__val">
                  {planMetrics.assignedShelters}
                </span>
                <span className="tts-appr-stat__lbl">Assigned Shelters</span>
              </div>

              <div className="tts-appr-stat">
                <span className="tts-appr-stat__val mono" style={{ fontSize: "1.1rem" }}>
                  {typeof activePlan.plan_revision === "number"
                    ? `Rev ${activePlan.plan_revision}`
                    : `v${activePlan.contract_version}`}
                </span>
                <span className="tts-appr-stat__lbl">Current Revision</span>
              </div>

              <div className="tts-appr-stat">
                <span
                  className="tts-appr-stat__val mono"
                  style={{
                    fontSize: "1rem",
                    color:
                      effectiveInvalidated || isPlanExpired
                        ? "var(--tts-signal-orange)"
                        : "var(--tts-safe-green)",
                  }}
                >
                  {effectiveInvalidated
                    ? "WITHDRAWN"
                    : isPlanExpired
                      ? "EXPIRED"
                      : planMetrics.remainingValidityLabel}
                </span>
                <span className="tts-appr-stat__lbl">
                  Plan Validity &amp; Expiry
                </span>
              </div>
            </div>

            {planMetrics.totalUnresolved > 0 ? (
              <div className="tts-appr-unresolved-banner">
                <AlertTriangle size={15} aria-hidden="true" />
                <span>
                  <strong>
                    {planMetrics.totalUnresolved.toLocaleString()} residents
                    remain unresolved
                  </strong>{" "}
                  under current road and shelter constraints (shelter-in-place
                  guidance applies to infeasible zones).
                </span>
              </div>
            ) : null}

            {/* Expandable Plan Evidence (hides hashes, digests & world-state details) */}
            <details className="tts-chief-acc">
              <summary>
                <Database size={14} aria-hidden="true" />
                Plan Evidence &amp; Technical Identifiers
              </summary>
              <div className="tts-chief-acc__body">
                <div className="tts-chief-kv-list">
                  <div className="tts-chief-kv">
                    <span>Plan ID</span>
                    <strong className="mono">{activePlan.plan_id}</strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Scenario ID</span>
                    <strong className="mono">{activePlan.scenario_id}</strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>World-State Version</span>
                    <strong className="mono">
                      {worldStateVersion ??
                        (typeof activePlan.world_state_version === "number"
                          ? String(activePlan.world_state_version)
                          : "Unavailable")}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Plan Digest (If-Match)</span>
                    <strong className="mono">
                      {planDigest ?? "Unavailable (refresh plan)"}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Created / Expires</span>
                    <strong className="mono">
                      {activePlan.created_at} ·{" "}
                      {planMetrics.effectiveExpiresAt ?? "Not supplied"}
                    </strong>
                  </div>
                </div>
                <div style={{ marginTop: "0.35rem" }}>
                  <strong>Executive Briefing Summary:</strong>{" "}
                  {effectiveInvalidated
                    ? `WITHDRAWN — Briefing for ${activePlan.plan_id} was invalidated by world-state change and cannot be used as current operational guidance.`
                    : activePlan.executive_briefing}
                </div>
              </div>
            </details>
          </div>

          {/* POST-APPROVAL PUBLISHED STATE */}
          {isApproved && activePlan.official_approval ? (
            <div
              className="tts-appr-published-card"
              role="region"
              aria-label="Published plan confirmation"
            >
              <div className="tts-appr-published-card__head">
                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                  <CheckCircle2
                    size={20}
                    aria-hidden="true"
                    style={{ color: "var(--tts-safe-green)" }}
                  />
                  <div>
                    <div className="tts-appr-published-card__title">
                      APPROVED FOR PUBLICATION
                    </div>
                    <div className="tts-appr-published-card__sub">
                      Authorized by {activePlan.official_approval.official_name} (
                      {activePlan.official_approval.official_role} ·{" "}
                      <span className="mono">
                        {activePlan.official_approval.official_id}
                      </span>
                      )
                    </div>
                  </div>
                </div>
                <span className="tts-chief-pill tts-chief-pill--green">
                  PUBLISHED
                </span>
              </div>

              <div className="tts-chief-kv-list">
                <div className="tts-chief-kv">
                  <span>Approval Timestamp</span>
                  <strong className="mono">
                    {activePlan.official_approval.decided_at}
                  </strong>
                </div>
                <div className="tts-chief-kv">
                  <span>Published Plan Revision</span>
                  <strong className="mono">
                    {typeof activePlan.plan_revision === "number"
                      ? `Rev ${activePlan.plan_revision}`
                      : activePlan.plan_id}
                  </strong>
                </div>
                <div className="tts-chief-kv">
                  <span>Remaining Validity</span>
                  <strong className="mono">
                    {planMetrics.remainingValidityLabel}
                  </strong>
                </div>
                <div className="tts-chief-kv">
                  <span>Communication Artifacts</span>
                  <strong>
                    {approvedCommunicationsCount > 0
                      ? `${approvedCommunicationsCount} approved briefing artifact(s) ready`
                      : "Approved briefing available in Events & Comms"}
                  </strong>
                </div>
                <div className="tts-chief-kv">
                  <span>Recorded Rationale</span>
                  <strong>{activePlan.official_approval.rationale}</strong>
                </div>
              </div>

              {demo?.enabled && relevantDemoClient && demo.csrf && !isPlanExpired ? (
                <DemoVoiceAlert
                  key={activePlan.plan_id}
                  client={relevantDemoClient}
                  plan={activePlan}
                  csrf={demo.csrf}
                />
              ) : demo?.enabled && !demo.csrf && !isPlanExpired ? (
                demoEnrollment
              ) : !demo?.enabled ? (
                <div className="tts-appr-telephony-note">
                  No SMS, voice calls, or external notifications have been
                  delivered automatically.
                </div>
              ) : null}

              <div className="tts-appr-published-card__actions">
                {onViewApprovedBriefing ? (
                  <button
                    type="button"
                    className="tts-appr-btn-approve"
                    onClick={onViewApprovedBriefing}
                  >
                    <FileText size={15} aria-hidden="true" />
                    View Approved Briefing
                  </button>
                ) : null}
                <button
                  type="button"
                  className="tts-evac-tab"
                  onClick={() => setAuditDrawerOpen(true)}
                >
                  <History size={14} aria-hidden="true" />
                  Audit Evidence
                </button>
              </div>
            </div>
          ) : demo?.enabled ? (
            <section className="tts-appr-section" aria-label="Demo official approval">
              <div className="tts-appr-section__head">
                <h3 className="tts-appr-section__title">Simulation approval</h3>
              </div>
              {demo.official && demo.csrf ? (
                <>
                  <div className="tts-appr-auth-badge-card">
                    <UserCheck size={18} aria-hidden="true" />
                    <div>
                      <strong>{demo.official.official_name}</strong>
                      <div>{demo.official.official_id} · {demo.official.official_role}</div>
                    </div>
                    <span className="tts-chief-pill tts-chief-pill--green">AUTHENTICATED</span>
                  </div>
                  <p>{demo.rationale}</p>
                  <p>{activePlan.executive_briefing}</p>
                  <p id="demo-approval-review">
                    By selecting Approve &amp; Publish, I confirm that I reviewed this
                    simulation plan, revision {activePlan.plan_revision}, including{" "}
                    {planMetrics.totalUnresolved.toLocaleString()} unresolved residents.
                    Independent safety verification {safety.passed ? "passed" : "failed"}.
                  </p>
                  <button
                    type="button"
                    className="tts-appr-btn-approve"
                    aria-describedby="demo-approval-review"
                    disabled={
                      !demo.official.can_approve || !planDigest || !activePlan.plan_revision ||
                      !activePlan.world_state_version || !onApproveDemo || isSubmitting || isSafetyBlocked ||
                      isPlanExpired || effectiveInvalidated ||
                      activePlan.lifecycle_status !== "PENDING_OFFICIAL_APPROVAL"
                    }
                    onClick={() => {
                      if (!demo.csrf || !planDigest || !activePlan.plan_revision || !activePlan.world_state_version) return;
                      onApproveDemo?.(activePlan.plan_id, {
                        plan_digest: planDigest,
                        plan_revision: activePlan.plan_revision,
                        world_state_version: activePlan.world_state_version,
                        unresolved_population: planMetrics.totalUnresolved,
                        reviewed_simulation: true,
                      }, demo.csrf);
                    }}
                  >
                    {isSubmitting ? "Publishing…" : "APPROVE & PUBLISH"}
                  </button>
                </>
              ) : demoEnrollment}
            </section>
          ) : (
            <>
              {/* SECTION B: APPROVING AUTHORITY */}
              <div className="tts-appr-section">
                <div className="tts-appr-section__head">
                  <h3 className="tts-appr-section__title">
                    B. APPROVING AUTHORITY
                  </h3>
                  {isMockMode ? (
                    <button
                      type="button"
                      className="tts-appr-link-btn mono"
                      onClick={handlePopulateMockIdentity}
                    >
                      Fill Isolated Local Mock Official (Mock Mode Only)
                    </button>
                  ) : null}
                </div>

                {officialAuthSession?.authenticated ? (
                  <div className="tts-appr-auth-badge-card">
                    <UserCheck
                      size={18}
                      aria-hidden="true"
                      style={{ color: "var(--tts-safe-green)" }}
                    />
                    <div style={{ flex: "1 1 auto" }}>
                      <strong>
                        {officialAuthSession.official_name ??
                          officialAuthSession.official_id}
                      </strong>{" "}
                      <span style={{ color: "var(--tts-muted-grey)" }}>
                        · {officialAuthSession.official_role}
                      </span>
                      <div className="mono" style={{ fontSize: "0.72rem", color: "var(--tts-muted-grey)" }}>
                        ID: {officialAuthSession.official_id}
                      </div>
                    </div>
                    <span className="tts-chief-pill tts-chief-pill--green">
                      {officialAuthSession.can_approve === false
                        ? "VIEW ONLY"
                        : "AUTHORIZED"}
                    </span>
                  </div>
                ) : null}

                <div className="tts-appr-auth-form">
                  <div className="tts-appr-token-row">
                    <div className="tts-form-group" style={{ flex: "1 1 260px" }}>
                      <label
                        className="tts-label"
                        htmlFor="approval-token-input"
                      >
                        Authenticated Official Credential (`X-Official-Token`)
                      </label>
                      <input
                        id="approval-token-input"
                        name="tts-official-token"
                        className="tts-input mono"
                        type="password"
                        autoComplete="new-password"
                        value={officialToken}
                        onChange={(e) => setOfficialToken(e.target.value)}
                        placeholder="Enter official authentication token"
                        required
                      />
                    </div>
                    {!isMockMode && onAuthenticateOfficial ? (
                      <button
                        type="button"
                        className="tts-evac-tab"
                        style={{ alignSelf: "flex-end", minHeight: "42px" }}
                        disabled={!officialToken.trim() || isAuthenticating}
                        onClick={async () => {
                          setIsAuthenticating(true);
                          try {
                            await onAuthenticateOfficial(officialToken.trim());
                          } finally {
                            setIsAuthenticating(false);
                          }
                        }}
                      >
                        <Lock size={13} aria-hidden="true" />
                        {isAuthenticating ? "Verifying..." : "Verify Credential"}
                      </button>
                    ) : null}
                  </div>

                  <div className="tts-appr-id-grid">
                    <div className="tts-form-group">
                      <label
                        className="tts-label"
                        htmlFor="approval-official-id"
                      >
                        Official ID
                      </label>
                      <input
                        id="approval-official-id"
                        name="tts-official-id"
                        className="tts-input mono"
                        type="text"
                        autoComplete="off"
                        value={officialId}
                        onChange={(e) => setOfficialId(e.target.value)}
                        placeholder="e.g. OFF-IC-104"
                        required
                      />
                    </div>

                    <div className="tts-form-group">
                      <label
                        className="tts-label"
                        htmlFor="approval-official-name"
                      >
                        Official Name
                      </label>
                      <input
                        id="approval-official-name"
                        name="tts-official-name"
                        className="tts-input"
                        type="text"
                        autoComplete="off"
                        value={officialName}
                        onChange={(e) => setOfficialName(e.target.value)}
                        placeholder="Authorized official full name"
                        required
                      />
                    </div>

                    <div className="tts-form-group">
                      <label
                        className="tts-label"
                        htmlFor="approval-official-role"
                      >
                        Official Role
                      </label>
                      <input
                        id="approval-official-role"
                        name="tts-official-role"
                        className="tts-input"
                        type="text"
                        autoComplete="off"
                        value={officialRole}
                        onChange={(e) => setOfficialRole(e.target.value)}
                        placeholder="e.g. Incident Commander"
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION C: OFFICIAL DECISION */}
              <div className="tts-appr-section">
                <div className="tts-appr-section__head">
                  <h3 className="tts-appr-section__title">
                    C. OFFICIAL DECISION
                  </h3>
                  <span className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-muted-grey)" }}>
                    {rationale.trim().length} / 500
                  </span>
                </div>

                <div className="tts-form-group">
                  <label
                    className="tts-label"
                    htmlFor="approval-rationale-input"
                  >
                    Auditable Decision Rationale (min 10 chars)
                  </label>
                  <textarea
                    id="approval-rationale-input"
                    className="tts-input"
                    rows={3}
                    maxLength={500}
                    minLength={10}
                    placeholder="Document verification of safety invariants, shelter readiness, and road conditions..."
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    required
                  />
                </div>

                <div className="tts-appr-checks">
                  <label className="tts-appr-check">
                    <input
                      type="checkbox"
                      checked={acknowledgesSimulation}
                      onChange={(e) =>
                        setAcknowledgesSimulation(e.target.checked)
                      }
                    />
                    <span>
                      I acknowledge this is a simulated/historical prototype
                      output (`acknowledges_simulation_prototype: true`).
                    </span>
                  </label>

                  <label className="tts-appr-check">
                    <input
                      type="checkbox"
                      checked={confirmPublish}
                      onChange={(e) => setConfirmPublish(e.target.checked)}
                    />
                    <span>
                      I confirm my authoritative decision: approval authorizes
                      the current verified plan and does not guarantee
                      successful evacuation.
                    </span>
                  </label>
                </div>

                <div className="tts-appr-decision-row">
                  <button
                    type="button"
                    className="tts-appr-btn-approve"
                    disabled={!canDecide}
                    onClick={() => setConfirmDialogOpen(true)}
                  >
                    <CheckCircle2 size={16} aria-hidden="true" />
                    <span>
                      <strong>APPROVE &amp; PUBLISH</strong>
                      <small>Authorize verified plan for publication</small>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="tts-appr-btn-reject"
                    disabled={!canDecide}
                    onClick={() => dispatchDecision("REJECT")}
                  >
                    <XCircle size={16} aria-hidden="true" />
                    <span>
                      <strong>REJECT / REQUEST REVISION</strong>
                      <small>Record rejection and require recalculation</small>
                    </span>
                  </button>
                </div>
              </div>
            </>
          )}

          {/* World-State Condition Update (collapsed technical control in integrated mode) */}
          {!isMockMode && onAdvanceWorldState ? (
            <details className="tts-chief-acc">
              <summary>
                <AlertTriangle size={14} aria-hidden="true" />
                World-State Condition Update (Invalidate Prior Plans)
              </summary>
              <div className="tts-chief-acc__body">
                <div className="tts-form-row" style={{ alignItems: "end" }}>
                  <div className="tts-form-group">
                    <label
                      className="tts-label"
                      htmlFor="ws-segment-advance-input"
                    >
                      Newly Blocked Road Segment
                    </label>
                    <input
                      id="ws-segment-advance-input"
                      className="tts-input mono"
                      type="text"
                      value={wsBlockedSegInput}
                      onChange={(e) => setWsBlockedSegInput(e.target.value)}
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
            </details>
          ) : null}
        </section>

        {/* RIGHT 30% — COMPACT SAFETY VERIFICATION PANEL */}
        <aside
          className="tts-appr-safety"
          aria-label="Independent safety gate panel"
        >
          <div className="tts-appr-safety__head">
            <span className="tts-chief-inspector__title">
              SAFETY VERIFICATION
            </span>
            <span className="tts-badge tts-badge--neutral mono">
              <Lock size={11} aria-hidden="true" />
              override_permitted: false
            </span>
          </div>

          <div
            className={`tts-appr-safety__verdict ${
              safety.passed
                ? "tts-appr-safety__verdict--pass"
                : "tts-appr-safety__verdict--fail"
            }`}
          >
            {safety.passed ? (
              <ShieldCheck
                size={28}
                aria-hidden="true"
                style={{ color: "var(--tts-safe-green)", flexShrink: 0 }}
              />
            ) : (
              <ShieldAlert
                size={28}
                aria-hidden="true"
                style={{ color: "var(--tts-signal-orange)", flexShrink: 0 }}
              />
            )}
            <div>
              <div className="tts-appr-safety__status">
                {safety.passed ? "PASSED" : "FAILED"}
              </div>
              <div className="mono tts-appr-safety__count">
                {passedRulesCount} / {totalRulesCount} safety checks passed
              </div>
            </div>
          </div>

          {safety.blocking_reasons.length > 0 ? (
            <div className="tts-callout tts-callout--critical" style={{ fontSize: "0.76rem" }}>
              <strong>Blocking Reasons:</strong>
              <ul style={{ margin: "0.35rem 0 0", paddingLeft: "1.1rem" }}>
                {safety.blocking_reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="tts-appr-safety__note">
            A passed safety gate is operationally mandatory but does not
            constitute official authorization or guarantee universal evacuation
            feasibility.
          </p>

          {/* Six Individual Invariants Inside Expandable Section */}
          <details className="tts-chief-acc">
            <summary>
              <ShieldCheck size={14} aria-hidden="true" />
              Safety Invariants ({passedRulesCount} / {totalRulesCount})
            </summary>
            <div className="tts-chief-acc__body">
              <div className="tts-chief-invariants">
                {safety.invariant_results.map((inv) => (
                  <div key={inv.rule_id} className="tts-chief-inv-row">
                    <div>
                      <div
                        className="mono"
                        style={{
                          fontSize: "0.73rem",
                          fontWeight: 600,
                          color: "var(--tts-warm-white)",
                        }}
                      >
                        {inv.rule_id} — {inv.rule_name}
                      </div>
                      <div
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--tts-muted-grey)",
                        }}
                      >
                        {inv.details}
                      </div>
                    </div>
                    <span
                      className={`tts-chief-pill ${
                        inv.passed
                          ? "tts-chief-pill--green"
                          : "tts-chief-pill--red"
                      }`}
                    >
                      {inv.passed ? "PASS" : "FAIL"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </details>
        </aside>
      </div>

      {/* 3. Slim Horizontal Plan Lifecycle Indicator */}
      <footer
        className="tts-appr-lifecycle"
        aria-label="Plan lifecycle status"
      >
        <span className="tts-appr-lifecycle__title">PLAN LIFECYCLE</span>
        <ol className="tts-appr-lifecycle__steps">
          {lifecycleStages.map((stage) => (
            <li
              key={stage.label}
              className={`tts-appr-stage tts-appr-stage--${stage.state}`}
            >
              <span className="tts-appr-stage__dot" aria-hidden="true" />
              <div className="tts-appr-stage__text">
                <strong>{stage.label}</strong>
                {stage.detail ? (
                  <span className="mono">{stage.detail}</span>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      </footer>

      {/* 4. Pre-Approval Confirmation Dialog */}
      {confirmDialogOpen ? (
        <div
          className="tts-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm official approval and publication"
        >
          <div className="tts-modal-card">
            <div className="tts-modal-card__head">
              <h3 className="tts-appr-section__title">
                CONFIRM OFFICIAL APPROVAL &amp; PUBLICATION
              </h3>
            </div>
            <p className="tts-modal-card__lead">
              Authorizing this decision publishes the current verified plan.
              Approval authorizes the current verified plan and does not
              guarantee successful evacuation.
            </p>
            <div className="tts-chief-kv-list">
              <div className="tts-chief-kv">
                <span>Plan ID / Revision</span>
                <strong className="mono">
                  {activePlan.plan_id}
                  {typeof activePlan.plan_revision === "number"
                    ? ` (Rev ${activePlan.plan_revision})`
                    : ""}
                </strong>
              </div>
              <div className="tts-chief-kv">
                <span>Affected Population</span>
                <strong className="mono">
                  {planMetrics.affectedPopulation !== null
                    ? planMetrics.affectedPopulation.toLocaleString()
                    : "N/A"}
                </strong>
              </div>
              <div className="tts-chief-kv">
                <span>Unresolved Residents</span>
                <strong
                  className="mono"
                  style={{
                    color:
                      planMetrics.totalUnresolved > 0
                        ? "var(--tts-signal-orange)"
                        : "var(--tts-safe-green)",
                  }}
                >
                  {planMetrics.totalUnresolved.toLocaleString()}
                </strong>
              </div>
              <div className="tts-chief-kv">
                <span>Plan Expiry</span>
                <strong className="mono">
                  {planMetrics.effectiveExpiresAt ?? "Not supplied"}
                </strong>
              </div>
            </div>
            <div className="tts-modal-card__actions">
              <button
                type="button"
                className="tts-evac-tab"
                onClick={() => setConfirmDialogOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="tts-appr-btn-approve"
                disabled={!canDecide}
                onClick={() => dispatchDecision("APPROVE")}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                Submit Official Approval
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 5. Audit History Drawer */}
      <Drawer
        open={auditDrawerOpen}
        title="Approval & Plan Audit History"
        subtitle={`${activePlan.plan_id} · ${activePlan.scenario_id}`}
        onClose={() => setAuditDrawerOpen(false)}
      >
        <div className="tts-stack">
          {activePlan.official_approval ? (
            <div className="tts-callout">
              <strong>
                {effectiveInvalidated
                  ? "Historical Official Approval (Withdrawn):"
                  : "Recorded Official Decision:"}
              </strong>
              <div className="mono" style={{ fontSize: "0.75rem", marginTop: "0.3rem" }}>
                {activePlan.official_approval.decision} ·{" "}
                {activePlan.official_approval.official_name} (
                {activePlan.official_approval.official_id}) ·{" "}
                {activePlan.official_approval.decided_at}
              </div>
              <div style={{ fontSize: "0.78rem", marginTop: "0.25rem" }}>
                Rationale: {activePlan.official_approval.rationale}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: "0.8rem", color: "var(--tts-muted-grey)" }}>
              No official decision recorded for this plan revision yet.
            </div>
          )}

          {effectiveInvalidated ? (
            <div className="tts-callout tts-callout--critical">
              <strong>Invalidation Event:</strong> Plan invalidated at{" "}
              <span className="mono">{activePlan.invalidated_at ?? "world-state update"}</span>.
            </div>
          ) : null}

          <div className="tts-chief-event-list mono">
            {operationalEvents.length === 0 ? (
              <div style={{ color: "var(--tts-muted-grey)" }}>
                No operational audit events recorded in this session.
              </div>
            ) : (
              operationalEvents.slice(0, 20).map((ev) => (
                <div key={ev.event_id} className="tts-chief-event-line">
                  <span>
                    #{ev.seq} {ev.event_type}
                  </span>
                  <span style={{ color: "var(--tts-muted-grey)" }}>
                    {ev.created_at}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </Drawer>
    </section>
  );
}
