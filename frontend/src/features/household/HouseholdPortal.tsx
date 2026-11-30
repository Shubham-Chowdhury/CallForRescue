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
  isCachedPlanValidForGuidance,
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
  dataset: DistrictMapDataset;
  isOnline: boolean;
  onCacheApprovedPlan: () => void;
  onClearOfflineData: () => void;
  onSubmitAssistanceRequest: (report: Omit<QueuedFieldReport, "sync_status" | "verification_state" | "created_at" | "last_attempt_at" | "conflict_reason">) => void;
}

/**
 * Mobile-first, low-bandwidth Household Evacuation Application (`Part 5`).
 * Displays approved guidance ONLY; blocks expired or unapproved deadlines.
 */
export function HouseholdPortal({
  activePlan,
  cachedPlan,
  villagePacks,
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

  const liveIsApproved =
    activePlan?.lifecycle_status === "APPROVED_FOR_PUBLICATION";
  const cachedIsValid = isCachedPlanValidForGuidance(cachedPlan);
  const effectivePlan = liveIsApproved
    ? activePlan
    : cachedIsValid && cachedPlan
    ? cachedPlan.payload
    : null;

  const isCachedExpired =
    cachedPlan !== null && !isCachedPlanValidForGuidance(cachedPlan);

  const zoneTts = effectivePlan?.zone_tts_results.find(
    (z) => z.zone_id === selectedHousehold?.zone_id
  );
  const route = effectivePlan?.route_assessments.find(
    (r) =>
      r.route_id === zoneTts?.recommended_route_id ||
      r.zone_id === selectedHousehold?.zone_id
  );
  const allocation = effectivePlan?.shelter_allocations.find(
    (s) => s.zone_id === selectedHousehold?.zone_id
  );
  const livestock = dataset.livestock_groups.find(
    (g) => g.zone_id === selectedHousehold?.zone_id
  );
  const instructions = dataset.alert_drafts.find((d) => d.language === language);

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
      `Queued request ${submissionId} (PENDING_VERIFICATION).`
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
              {cachedPlan?.last_synced_at ?? "Not synced offline"}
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

      {/* Offline Sync Disclaimer */}
      <div className="tts-callout" style={{ fontSize: "0.84rem" }}>
        <WifiOff size={14} aria-hidden="true" />{" "}
        <strong>Offline Guidance Notice:</strong> Offline information cannot
        reflect environmental changes occurring after the last synchronization.
        Public village packs exclude private household identifiers.
      </div>

      {/* Household Selector */}
      <div className="tts-form-row">
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="hh-portal-selector">
            Select Household Profile (Synthetic Demo)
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
              disabled={!liveIsApproved}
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

      {/* Guardrail for Expired or Unapproved Plans */}
      {isCachedExpired ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />{" "}
          <strong>EXPIRED OFFLINE PLAN:</strong> Your cached evacuation plan
          expired at <span className="mono">{cachedPlan?.expires_at}</span>.
          Expired evacuation deadlines are hidden and must not be followed as
          current guidance. Reconnect to sync an approved update.
        </div>
      ) : null}

      {!effectivePlan ? (
        <>
          {activePlan ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <strong>No Approved Public Evacuation Order:</strong>
                <LifecycleStatusBadge status={activePlan.lifecycle_status} />
              </div>
              <p style={{ margin: "0.4rem 0 0" }}>
                Unapproved, blocked, or expired plans cannot be shown as valid
                household evacuation instructions. Authorize approval in Safety
                &amp; Approvals first.
              </p>
            </div>
          ) : (
            <EmptyState
              title="No approved evacuation plan cached"
              description="Approve a verified plan in the District Command Centre and save it for offline household access."
            />
          )}
        </>
      ) : (
        <div className="tts-stack">
          <div className="tts-callout tts-callout--verified">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
              <strong>
                Approved Evacuation Plan:{" "}
                <span className="mono">{effectivePlan.plan_id}</span>
              </strong>
              <LifecycleStatusBadge status={effectivePlan.lifecycle_status} />
            </div>
            {cachedPlan ? (
              <div className="mono" style={{ fontSize: "0.76rem", marginTop: "0.25rem" }}>
                World State: {cachedPlan.world_state_version} &middot; Expires:{" "}
                {cachedPlan.expires_at}
              </div>
            ) : null}
          </div>

          <div className="tts-kpi-strip">
            <div className="tts-kpi">
              <div className="tts-kpi__label">Assigned Shelter</div>
              <div className="tts-kpi__value mono">
                {allocation?.shelter_id ?? "CHECK SHELTER DESK"}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Saved Route</div>
              <div className="tts-kpi__value mono">
                {route?.route_id ?? "N/A"} ({route?.estimated_transit_minutes ?? "--"}m)
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Preparation Margin</div>
              <div className="tts-kpi__value tabular">
                {zoneTts ? `${zoneTts.safety_margin_minutes.toFixed(1)} min` : "N/A"}
              </div>
            </div>
            <div className="tts-kpi">
              <div className="tts-kpi__label">Zone Status</div>
              <div className="tts-kpi__value">
                {zoneTts ? (
                  <ZoneStatusBadge status={zoneTts.evacuation_status} />
                ) : (
                  "UNKNOWN"
                )}
              </div>
            </div>
          </div>

          <div className="tts-callout">
            <div>
              <strong>Assistance Needs Registered:</strong>{" "}
              {selectedHousehold && selectedHousehold.assistance_requirements.length > 0
                ? selectedHousehold.assistance_requirements.join(", ")
                : "None flagged"}
            </div>
            <div style={{ marginTop: "0.25rem" }}>
              <strong>Livestock Guidance:</strong>{" "}
              {livestock
                ? `${livestock.animal_type} (${livestock.quantity} in zone) -> ${livestock.assigned_shelter_id ?? "Pending shelter assignment"} (${livestock.transport_required})`
                : "No livestock group registered in zone."}
            </div>
          </div>

          {instructions ? (
            <div className="tts-panel" style={{ background: "var(--tts-bg-subtle)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <strong>{instructions.headline}</strong>
                <button
                  type="button"
                  className="tts-btn-secondary"
                  disabled={!instructions.voice_available}
                >
                  <Volume2 size={15} aria-hidden="true" />
                  {instructions.voice_available
                    ? "Play Voice Guidance"
                    : "Audio Unavailable"}
                </button>
              </div>
              <p style={{ margin: "0.45rem 0 0" }}>{instructions.body}</p>
            </div>
          ) : null}
        </div>
      )}

      {/* Offline Village Packs Summary */}
      <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
        <strong>Cached Public Village Packs ({villagePacks.length}):</strong>{" "}
        {villagePacks.length > 0
          ? villagePacks
              .map((p) => `${p.village_name} (${p.pack_version})`)
              .join(", ")
          : "None cached yet (private household data excluded)."}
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
