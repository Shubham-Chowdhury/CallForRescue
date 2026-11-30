import {
  AlertTriangle,
  Download,
  Home,
  Trash2,
  Volume2,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import {
  evaluateHouseholdGuidanceEligibility,
  isRecordExpired,
  verifyPackIntegrity,
  verifyPlanIntegrity,
  type ApprovedCommunicationArtifact,
  type CachedApprovedPlan,
  type OfflineVillagePack,
  type QueuedFieldReport,
} from "../../offline/indexedDbStore";
import type { OfflineShellReadiness } from "../../offline/serviceWorkerRegistration";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
} from "../../utils/timingSemantics";

export interface HouseholdPortalProps {
  activePlan: EvacuationPlanResponse | null;
  livePlanRevision?: string | null;
  liveWorldStateVersion?: string | null;
  livePlanExpiresAt?: string | null;
  cachedPlan: CachedApprovedPlan | null;
  villagePacks: OfflineVillagePack[];
  approvedCommunications?: ApprovedCommunicationArtifact[];
  invalidatedPlanIds?: string[];
  latestWorldStateVersion?: string | null;
  offlineShellStatus?: OfflineShellReadiness | null;
  dataset: DistrictMapDataset | null;
  isMockMode: boolean;
  isOnline: boolean;
  onCacheApprovedPlan: () => void;
  onClearOfflineData: () => void;
  onSubmitAssistanceRequest: (
    report: Omit<
      QueuedFieldReport,
      | "sync_status"
      | "verification_state"
      | "created_at"
      | "last_attempt_at"
      | "conflict_reason"
    >
  ) => void;
}

/**
 * Mobile-first, low-bandwidth Household Evacuation Application (`Step 3` & `Step 4`).
 * Enforces authoritative expiry (with live page-open clock updates), plan revision,
 * server world-state version, positive shelter bounds, split-zone allocations,
 * negative-margin rejection, and independently approved communication artifacts.
 */
export function HouseholdPortal({
  activePlan,
  livePlanRevision = null,
  liveWorldStateVersion = null,
  livePlanExpiresAt = null,
  cachedPlan,
  villagePacks,
  approvedCommunications = [],
  invalidatedPlanIds = [],
  latestWorldStateVersion = null,
  offlineShellStatus = null,
  dataset,
  isMockMode,
  isOnline,
  onCacheApprovedPlan,
  onClearOfflineData,
  onSubmitAssistanceRequest,
}: HouseholdPortalProps) {
  const availableZones = activePlan
    ? activePlan.zone_tts_results.map((z) => z.zone_id)
    : dataset
    ? dataset.zones.map((z) => z.zone_id)
    : cachedPlan
    ? cachedPlan.payload.zone_tts_results.map((z) => z.zone_id)
    : [];

  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    availableZones[0] ?? ""
  );
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string>(
    dataset?.households[0]?.household_id ?? ""
  );
  const [language, setLanguage] = useState<"en" | "as" | "brx">("en");
  const [assistanceNote, setAssistanceNote] = useState<string>("");
  const [submittedConfirmation, setSubmittedConfirmation] = useState<string | null>(
    null
  );
  const [now, setNow] = useState<Date>(() => new Date());

  // Time-based expiry tick while the page remains open.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const selectedHousehold =
    isMockMode && dataset
      ? dataset.households.find((h) => h.household_id === selectedHouseholdId) ??
        dataset.households[0]
      : undefined;

  const effectiveZoneId =
    selectedHousehold?.zone_id ??
    (availableZones.includes(selectedZoneId)
      ? selectedZoneId
      : availableZones[0]);

  const eligibility = evaluateHouseholdGuidanceEligibility({
    livePlan: activePlan,
    livePlanRevision,
    liveWorldStateVersion,
    livePlanExpiresAt,
    cachedPlan,
    zoneId: effectiveZoneId,
    invalidatedPlanIds,
    latestWorldStateVersion,
    now,
  });

  const liveCanCache =
    activePlan !== null &&
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    activePlan.safety_verification.passed &&
    activePlan.official_approval?.decision === "APPROVE" &&
    !activePlan.invalidated_at &&
    Boolean(liveWorldStateVersion) &&
    Boolean(livePlanExpiresAt) &&
    !isRecordExpired(livePlanExpiresAt, now) &&
    !invalidatedPlanIds.includes(activePlan.plan_id);

  // Step 4: Require an independently approved, version-bound communication artifact.
  const matchingApprovedArtifact =
    eligibility.status === "ELIGIBLE" && eligibility.plan !== null
      ? approvedCommunications.find(
          (art) =>
            art.plan_id === eligibility.plan!.plan_id &&
            art.plan_revision === eligibility.planRevision &&
            art.world_state_version === eligibility.worldStateVersion &&
            art.language === language &&
            Boolean(art.approval_id) &&
            !isRecordExpired(art.expires_at, now)
        ) ?? null
      : null;

  const mockDraftPreview =
    isMockMode && dataset
      ? dataset.alert_drafts.find((d) => d.language === language) ?? null
      : null;

  const validPacks = villagePacks.filter(
    (pack) =>
      verifyPackIntegrity(pack) &&
      !isRecordExpired(pack.expires_at, now) &&
      !invalidatedPlanIds.includes(pack.bound_plan_id)
  );

  const hasValidCachedPlan =
    cachedPlan !== null &&
    verifyPlanIntegrity(cachedPlan) &&
    cachedPlan.approval_status === "APPROVED_FOR_PUBLICATION" &&
    !isRecordExpired(cachedPlan.expires_at, now) &&
    !invalidatedPlanIds.includes(cachedPlan.plan_id);

  const offlineReloadVerified =
    hasValidCachedPlan &&
    validPacks.length > 0 &&
    offlineShellStatus?.ready === true;

  const handleAssistanceSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = selectedHousehold?.household_id ?? effectiveZoneId;
    if (!target || !assistanceNote.trim()) return;
    const submissionId = `HH-ASSIST-${target}-${Date.now()}`;
    const scenarioId =
      activePlan?.scenario_id ?? cachedPlan?.payload.scenario_id;
    onSubmitAssistanceRequest({
      client_submission_id: submissionId,
      scenario_id: scenarioId,
      category: "HOUSEHOLD_ASSISTANCE",
      target_id: target,
      summary: assistanceNote.trim(),
      severity: "WARNING",
      submitted_by: selectedHousehold?.household_id ?? `hh-zone-${target}`,
    });
    setSubmittedConfirmation(
      isOnline
        ? `Submitted/queued assistance request ${submissionId} (${target}) — awaiting server persistence & official verification.`
        : `Offline queued request ${submissionId} — will sync automatically upon reconnection.`
    );
    setAssistanceNote("");
  };

  return (
    <section
      className="tts-panel tts-stack"
      style={{ maxWidth: "760px", margin: "0 auto" }}
      aria-label="Household evacuation application"
    >
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <Home size={18} aria-hidden="true" />
            Household Evacuation Portal
          </h2>
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
            Network: <strong>{isOnline ? "ONLINE" : "OFFLINE (CACHED MODE)"}</strong>{" "}
            &middot; Last Sync:{" "}
            <span className="mono">
              {eligibility.lastSyncedAt ?? "Not synced offline"}
            </span>
          </div>
        </div>
        <div className="tts-chip-group">
          {(
            [
              ["en", "English"],
              ["as", "অসমীয়া"],
              ["brx", "बड़ो"],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              className="tts-chip"
              aria-pressed={language === code}
              onClick={() => setLanguage(code)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        className={isOnline ? "tts-callout" : "tts-callout tts-callout--warning"}
        style={{ fontSize: "0.84rem" }}
      >
        <WifiOff size={14} aria-hidden="true" />{" "}
        <strong>Offline &amp; Map Boundary Notice:</strong> Offline guidance
        cannot reflect environmental changes or server plan invalidations
        occurring after the last synchronization until reconnection. Public
        village packs exclude private household identifiers, and offline map
        tiles are not bundled.
      </div>

      <div className="tts-form-row">
        {isMockMode && dataset ? (
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="hh-portal-selector">
              Select Household Profile (Synthetic Mock Directory)
            </label>
            <select
              id="hh-portal-selector"
              className="tts-select"
              value={selectedHousehold?.household_id ?? ""}
              onChange={(event) => setSelectedHouseholdId(event.target.value)}
            >
              {dataset.households.map((hh) => (
                <option key={hh.household_id} value={hh.household_id}>
                  {hh.household_id} &mdash; {hh.village_name} ({hh.zone_id})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="hh-zone-selector">
              Select Zone Assignment
            </label>
            <select
              id="hh-zone-selector"
              className="tts-select"
              value={effectiveZoneId ?? ""}
              onChange={(event) => setSelectedZoneId(event.target.value)}
              disabled={availableZones.length === 0}
            >
              {availableZones.length === 0 ? (
                <option value="">No zones available</option>
              ) : (
                availableZones.map((zId) => (
                  <option key={zId} value={zId}>
                    {zId}
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        <div className="tts-form-group" style={{ justifyContent: "flex-end" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="tts-btn-primary"
              disabled={!liveCanCache}
              onClick={onCacheApprovedPlan}
            >
              <Download size={15} aria-hidden="true" />
              Save Approved Plan Offline
            </button>
            <button
              type="button"
              className="tts-btn-secondary"
              onClick={onClearOfflineData}
            >
              <Trash2 size={14} aria-hidden="true" />
              Clear Local Cache
            </button>
          </div>
        </div>
      </div>

      {/* Explicit Status Guards */}
      {eligibility.status !== "ELIGIBLE" ? (
        eligibility.status === "UNKNOWN" ? (
          <EmptyState
            title="Guidance Status: UNKNOWN"
            description={eligibility.reason}
          />
        ) : (
          <div className="tts-callout tts-callout--critical" role="alert">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <AlertTriangle size={16} aria-hidden="true" />
              <strong>Guidance Status: {eligibility.status}</strong>
              {activePlan ? (
                <LifecycleStatusBadge
                  status={activePlan.lifecycle_status}
                  invalidated={
                    Boolean(activePlan.invalidated_at) ||
                    eligibility.status === "INVALIDATED"
                  }
                />
              ) : null}
            </div>
            <p style={{ margin: "0.4rem 0 0" }}>{eligibility.reason}</p>
          </div>
        )
      ) : (
        <div className="tts-stack">
          <div className="tts-callout tts-callout--verified">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
              <strong>
                Approved Zone-Level Guidance:{" "}
                <span className="mono">{eligibility.plan!.plan_id}</span>
              </strong>
              <LifecycleStatusBadge status={eligibility.plan!.lifecycle_status} />
            </div>
            <div className="mono" style={{ fontSize: "0.76rem", marginTop: "0.25rem" }}>
              Allocation Scope: ZONE-LEVEL ASSIGNMENT ({effectiveZoneId}) &middot;{" "}
              Plan Revision: {eligibility.planRevision} &middot; World State:{" "}
              {eligibility.worldStateVersion} &middot; Expires:{" "}
              {eligibility.expiresAt}
            </div>
          </div>

          {eligibility.hasSplitZoneAllocation ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <strong>SPLIT ZONE ALLOCATION — INDIVIDUAL GUIDANCE REQUIRED:</strong>{" "}
              Zone <span className="mono">{effectiveZoneId}</span> is split across{" "}
              {eligibility.assignedShelters.length} shelters. Do not assume one
              single route applies to all residents; follow your verified ward
              allocation below:
              <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.2rem" }}>
                {eligibility.splitShelterRoutes.map(({ allocation, route }) => (
                  <li key={allocation.shelter_id} className="mono">
                    {allocation.shelter_id} ({allocation.assigned_population}{" "}
                    people) &rarr;{" "}
                    {route
                      ? `${route.route_id} (${route.estimated_transit_minutes}m, verified available)`
                      : "INDIVIDUAL ROUTE GUIDANCE WITHHELD (no verified available route to this shelter)"}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="tts-kpi-strip">
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Shelter Allocation(s)</div>
              <div className="tts-kpi__value mono">
                {eligibility.assignedShelters
                  .map((s) => `${s.shelter_id} (${s.assigned_population})`)
                  .join(", ")}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Verified Zone Route</div>
              <div className="tts-kpi__value mono">
                {eligibility.assignedRoute
                  ? `${eligibility.assignedRoute.route_id} (${eligibility.assignedRoute.estimated_transit_minutes}m)`
                  : "INDIVIDUAL WARD ASSIGNMENT REQUIRED"}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">
                Zone Evacuation Margin (
                {eligibility.zoneTts
                  ? `Prep ${evaluateZoneTimingSemantics(
                      eligibility.zoneTts,
                      eligibility.plan!.route_assessments,
                      eligibility.plan!.shelter_allocations,
                      eligibility.plan!.division_assessments
                    ).preparationMinutes.toFixed(1)}m + Transit ${formatNullableMinutes(
                      eligibility.zoneTts.transit_minutes
                    )}`
                  : "T_impact - T_safety"}
                )
              </div>
              <div className="tts-kpi__value tabular">
                {formatNullableMinutes(eligibility.zoneTts?.safety_margin_minutes, {
                  signed: true,
                })}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Status</div>
              <div className="tts-kpi__value">
                <ZoneStatusBadge status={eligibility.zoneTts!.evacuation_status} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Version-bound Communication Artifact (Never auto-authorized from plan approval) */}
      <div className="tts-panel" style={{ background: "var(--tts-bg-subtle)" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
          }}
        >
          <span
            className={`tts-badge ${
              matchingApprovedArtifact
                ? "tts-badge--verified"
                : "tts-badge--warning"
            }`}
          >
            {matchingApprovedArtifact
              ? `APPROVED ARTIFACT (${matchingApprovedArtifact.artifact_id})`
              : "APPROVED COMMUNICATION ARTIFACT UNAVAILABLE"}
          </span>
          <button
            type="button"
            className="tts-btn-secondary"
            disabled={!matchingApprovedArtifact?.audio_url}
          >
            <Volume2 size={15} aria-hidden="true" />
            {matchingApprovedArtifact?.audio_url
              ? "Play Approved Audio"
              : "Voice Playback Disabled"}
          </button>
        </div>
        {matchingApprovedArtifact ? (
          <>
            <strong style={{ display: "block", marginTop: "0.45rem" }}>
              {matchingApprovedArtifact.headline}
            </strong>
            <p style={{ margin: "0.35rem 0 0" }}>
              {matchingApprovedArtifact.body}
            </p>
            <div className="mono" style={{ fontSize: "0.74rem", marginTop: "0.25rem" }}>
              Approval ID: {matchingApprovedArtifact.approval_id} &middot;
              World State: {matchingApprovedArtifact.world_state_version}
            </div>
            {matchingApprovedArtifact.audio_url ? (
              <audio
                controls
                preload="none"
                src={matchingApprovedArtifact.audio_url}
                aria-label={`Approved voice broadcast (${matchingApprovedArtifact.language})`}
                style={{ width: "100%", marginTop: "0.5rem" }}
              />
            ) : null}
          </>
        ) : mockDraftPreview ? (
          <div style={{ marginTop: "0.45rem" }}>
            <span className="tts-badge tts-badge--warning">
              DRAFT — NOT AUTHORIZED FOR HOUSEHOLD GUIDANCE
            </span>
            <p style={{ margin: "0.35rem 0 0", color: "var(--tts-text-muted)" }}>
              {mockDraftPreview.headline} (Drafts are never treated as approved
              guidance even after evacuation plan approval.)
            </p>
          </div>
        ) : (
          <p style={{ margin: "0.45rem 0 0", color: "var(--tts-text-muted)" }}>
            No independently approved communication artifact bound to this plan
            revision, world-state version, and language is available.
          </p>
        )}
      </div>

      <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
        <div>
          <strong>Valid Offline Public Village Packs ({validPacks.length}):</strong>{" "}
          {validPacks.length > 0
            ? validPacks
                .map(
                  (p) =>
                    `${p.village_name} (${p.pack_version}, rev ${p.bound_plan_revision})`
                )
                .join(", ")
            : "None cached/valid (private household data excluded)."}
        </div>
        {offlineShellStatus ? (
          <div style={{ marginTop: "0.4rem" }}>
            {offlineReloadVerified ? (
              <span className="tts-badge tts-badge--verified">
                OFFLINE PWA READY ({offlineShellStatus.cacheName ?? "SW"} &middot;{" "}
                {offlineShellStatus.cachedAssets.length} shell assets +{" "}
                {validPacks.length} village packs)
              </span>
            ) : !offlineShellStatus.ready ? (
              <span className="tts-badge tts-badge--critical">
                OFFLINE RELOAD NOT READY: {offlineShellStatus.reason}
              </span>
            ) : (
              <span className="tts-badge tts-badge--warning">
                SHELL CACHED ({offlineShellStatus.cacheName ?? "SW"}) &mdash;{" "}
                {hasValidCachedPlan && validPacks.length > 0
                  ? "Plan verified"
                  : "Save a valid approved plan offline before disconnecting"}
              </span>
            )}
          </div>
        ) : null}
      </div>

      <form className="tts-stack" onSubmit={handleAssistanceSubmit}>
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="hh-assist-note">
            Report New Assistance Requirement (Submits to `/api/v1/field-reports` Online; Queued Offline)
          </label>
          <input
            id="hh-assist-note"
            className="tts-input"
            type="text"
            placeholder="e.g. Need wheelchair van pickup or medical oxygen"
            value={assistanceNote}
            onChange={(event) => setAssistanceNote(event.target.value)}
          />
        </div>
        <button type="submit" className="tts-btn-primary">
          {isOnline
            ? "Submit Assistance Request"
            : "Queue Assistance Request Offline"}
        </button>
        {submittedConfirmation ? (
          <div className="tts-callout tts-callout--verified" role="status">
            {submittedConfirmation}
          </div>
        ) : null}
      </form>
    </section>
  );
}
