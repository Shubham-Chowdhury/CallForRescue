import {
  AlertTriangle,
  Download,
  Home,
  Trash2,
  Volume2,
  WifiOff,
} from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import {
  evaluateHouseholdGuidanceEligibility,
  isRecordExpired,
  verifyPackIntegrity,
  type CachedApprovedPlan,
  type OfflineVillagePack,
  type QueuedFieldReport,
} from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface HouseholdPortalProps {
  activePlan: EvacuationPlanResponse | null;
  cachedPlan: CachedApprovedPlan | null;
  villagePacks: OfflineVillagePack[];
  invalidatedPlanIds?: string[];
  latestWorldStateVersion?: string | null;
  dataset: DistrictMapDataset;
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
 * Mobile-first, low-bandwidth Household Evacuation Application (`Step 3`).
 * Enforces strict 7-point guidance eligibility, zone-level labeling,
 * non-fallback on invalidated/superseded plans, and version-bound comms.
 */
export function HouseholdPortal({
  activePlan,
  cachedPlan,
  villagePacks,
  invalidatedPlanIds = [],
  latestWorldStateVersion = null,
  dataset,
  isOnline,
  onCacheApprovedPlan,
  onClearOfflineData,
  onSubmitAssistanceRequest,
}: HouseholdPortalProps) {
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string>(
    dataset.households[0]?.household_id ?? "HH-BAY-101"
  );
  const [language, setLanguage] = useState<"en" | "as" | "brx">("en");
  const [assistanceNote, setAssistanceNote] = useState<string>("");
  const [submittedConfirmation, setSubmittedConfirmation] = useState<string | null>(
    null
  );

  const selectedHousehold =
    dataset.households.find((h) => h.household_id === selectedHouseholdId) ??
    dataset.households[0];

  const eligibility = evaluateHouseholdGuidanceEligibility({
    livePlan: activePlan,
    cachedPlan,
    zoneId: selectedHousehold?.zone_id,
    invalidatedPlanIds,
    latestWorldStateVersion,
  });

  const liveCanCache =
    activePlan?.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    activePlan.safety_verification.passed &&
    activePlan.official_approval?.decision === "APPROVE" &&
    !invalidatedPlanIds.includes(activePlan.plan_id);

  const livestock = dataset.livestock_groups.find(
    (g) => g.zone_id === selectedHousehold?.zone_id
  );

  // Version-bound communication artifact check: drafts remain labeled DRAFT.
  const matchingComms = dataset.alert_drafts.find(
    (d) => d.language === language
  );
  const commsApprovedForActivePlan =
    eligibility.status === "ELIGIBLE" &&
    eligibility.plan !== null &&
    matchingComms !== undefined &&
    !isRecordExpired(matchingComms.expires_at);

  const validPacks = villagePacks.filter(
    (pack) =>
      verifyPackIntegrity(pack) &&
      !isRecordExpired(pack.expires_at) &&
      !invalidatedPlanIds.includes(pack.bound_plan_id)
  );

  const handleAssistanceSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedHousehold || !assistanceNote.trim()) return;
    const submissionId = `HH-ASSIST-${selectedHousehold.household_id}-${Date.now()}`;
    onSubmitAssistanceRequest({
      client_submission_id: submissionId,
      category: "HOUSEHOLD_ASSISTANCE",
      target_id: selectedHousehold.household_id,
      summary: assistanceNote.trim(),
      severity: "WARNING",
    });
    setSubmittedConfirmation(
      `Queued request ${submissionId} (PENDING_VERIFICATION — requires backend sync).`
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

      {/* Offline Sync & Tile Notice */}
      <div className="tts-callout" style={{ fontSize: "0.84rem" }}>
        <WifiOff size={14} aria-hidden="true" />{" "}
        <strong>Offline &amp; Map Boundary Notice:</strong> Offline guidance
        cannot reflect environmental changes occurring after the last
        synchronization. Public village packs exclude private household
        identifiers, and offline map tiles are not bundled in this prototype.
      </div>

      {/* Household Selector */}
      <div className="tts-form-row">
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="hh-portal-selector">
            Select Household Profile (Synthetic Directory)
          </label>
          <select
            id="hh-portal-selector"
            className="tts-select"
            value={selectedHouseholdId}
            onChange={(event) => setSelectedHouseholdId(event.target.value)}
          >
            {dataset.households.map((hh) => (
              <option key={hh.household_id} value={hh.household_id}>
                {hh.household_id} &mdash; {hh.village_name} ({hh.member_count}{" "}
                members)
              </option>
            ))}
          </select>
        </div>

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

      {/* Explicit Status Guards: EXPIRED / INVALIDATED / BLOCKED / UNAVAILABLE / UNKNOWN */}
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
                <LifecycleStatusBadge status={activePlan.lifecycle_status} />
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
              Allocation Scope: ZONE-LEVEL ASSIGNMENT ({selectedHousehold?.zone_id}) &middot;{" "}
              Plan Version: v{eligibility.plan!.contract_version}
              {eligibility.expiresAt ? ` · Expires: ${eligibility.expiresAt}` : ""}
            </div>
          </div>

          <div className="tts-kpi-strip">
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Shelter Assignment</div>
              <div className="tts-kpi__value mono">
                {eligibility.assignedShelter!.shelter_id}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Verified Zone Route</div>
              <div className="tts-kpi__value mono">
                {eligibility.assignedRoute!.route_id} (
                {eligibility.assignedRoute!.estimated_transit_minutes}m)
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Preparation Margin</div>
              <div className="tts-kpi__value tabular">
                {eligibility.zoneTts!.safety_margin_minutes.toFixed(1)} min
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Status</div>
              <div className="tts-kpi__value">
                <ZoneStatusBadge status={eligibility.zoneTts!.evacuation_status} />
              </div>
            </div>
          </div>

          <div className="tts-callout">
            <div>
              <strong>Registered Household Assistance Needs:</strong>{" "}
              {selectedHousehold && selectedHousehold.assistance_requirements.length > 0
                ? selectedHousehold.assistance_requirements.join(", ")
                : "None flagged"}
            </div>
            <div style={{ marginTop: "0.25rem" }}>
              <strong>Zone Livestock Guidance:</strong>{" "}
              {livestock
                ? `${livestock.animal_type} (${livestock.quantity} in zone) -> ${livestock.assigned_shelter_id ?? "UNRESOLVED"} (${livestock.transport_required})`
                : "No livestock group registered in zone."}
            </div>
          </div>
        </div>
      )}

      {/* Version-bound Multilingual Communication Artifact */}
      {matchingComms ? (
        <div className="tts-panel" style={{ background: "var(--tts-bg-subtle)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span
              className={`tts-badge ${
                commsApprovedForActivePlan
                  ? "tts-badge--verified"
                  : "tts-badge--warning"
              }`}
            >
              {commsApprovedForActivePlan
                ? `APPROVED GUIDANCE (${eligibility.plan?.plan_id})`
                : "DRAFT — NOT APPROVED FOR HOUSEHOLD GUIDANCE"}
            </span>
            <button
              type="button"
              className="tts-btn-secondary"
              disabled={!commsApprovedForActivePlan || !matchingComms.voice_available}
            >
              <Volume2 size={15} aria-hidden="true" />
              {commsApprovedForActivePlan && matchingComms.voice_available
                ? "Play Voice Guidance"
                : "Audio Disabled Until Approved"}
            </button>
          </div>
          {commsApprovedForActivePlan ? (
            <>
              <strong style={{ display: "block", marginTop: "0.45rem" }}>
                {matchingComms.headline}
              </strong>
              <p style={{ margin: "0.35rem 0 0" }}>{matchingComms.body}</p>
            </>
          ) : (
            <p style={{ margin: "0.45rem 0 0", color: "var(--tts-text-muted)" }}>
              Approved version-bound {matchingComms.language_label} instructions
              are currently unavailable because no valid approved plan is active.
            </p>
          )}
        </div>
      ) : null}

      {/* Offline Village Packs Summary */}
      <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
        <strong>Valid Offline Public Village Packs ({validPacks.length}):</strong>{" "}
        {validPacks.length > 0
          ? validPacks
              .map(
                (p) =>
                  `${p.village_name} (${p.pack_version}, plan ${p.bound_plan_id})`
              )
              .join(", ")
          : "None cached/valid (expired packs excluded; private household data excluded)."}
      </div>

      {/* Report Assistance Need */}
      <form className="tts-stack" onSubmit={handleAssistanceSubmit}>
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="hh-assist-note">
            Report New Assistance Requirement (Offline-Queued)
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
          Queue Assistance Request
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
