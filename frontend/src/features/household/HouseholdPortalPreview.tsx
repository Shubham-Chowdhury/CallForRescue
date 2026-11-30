import { Home, Volume2, WifiOff } from "lucide-react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface HouseholdPortalPreviewProps {
  plan: EvacuationPlanResponse | null;
}

/**
 * Phase 01 mobile-first Household Application preview (`PRD-103`).
 * Full offline IndexedDB village pack & approved-only enforcement lands in Phase 03+.
 */
export function HouseholdPortalPreview({ plan }: HouseholdPortalPreviewProps) {
  const isApproved = plan?.lifecycle_status === "APPROVED_FOR_PUBLICATION";
  const primaryZone = plan?.zone_tts_results[0] ?? null;
  const primaryShelter = plan?.shelter_allocations[0] ?? null;

  return (
    <section
      className="tts-panel tts-stack"
      aria-label="Household evacuation portal preview"
    >
      <div className="tts-panel__header">
        <h2 className="tts-panel__title">
          <Home size={18} aria-hidden="true" />
          Household Evacuation Portal (Phase 01 Preview)
        </h2>
        <span className="tts-badge tts-badge--info">
          <WifiOff size={12} aria-hidden="true" />
          PWA Offline Shell Pending
        </span>
      </div>

      <div className="tts-callout">
        <strong>Official Publication Guardrail:</strong> Households only receive
        evacuation deadlines once an authorized human official transitions a
        safety-verified plan to <span className="mono">APPROVED_FOR_PUBLICATION</span>.
        Regional scripts (English, অসমীয়া / Assamese, बड़ो / Bodo) are supported
        by the design typography.
      </div>

      {!plan ? (
        <EmptyState
          title="No active simulation plan selected"
          description="Launch a scenario in the District Command Centre tab to preview how verified or blocked plans appear to households."
        />
      ) : (
        <div className="tts-stack">
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <span>Current Plan Lifecycle:</span>
            <LifecycleStatusBadge status={plan.lifecycle_status} />
          </div>

          {!isApproved ? (
            <div className="tts-callout tts-callout--critical" role="alert">
              <strong>No Approved Public Evacuation Order:</strong> This plan is{" "}
              <span className="mono">{plan.lifecycle_status}</span>. Unapproved or
              safety-blocked drafts must never be broadcast as valid evacuation
              deadlines.
            </div>
          ) : (
            <div className="tts-callout tts-callout--verified">
              <strong>Approved Guidance Active:</strong> Follow official shelter
              routing below. Check synchronization timestamp for updates.
            </div>
          )}

          {primaryZone && primaryShelter ? (
            <div className="tts-kpi-strip">
              <div className="tts-kpi">
                <div className="tts-kpi__label">Zone</div>
                <div className="tts-kpi__value mono">{primaryZone.zone_id}</div>
              </div>
              <div className="tts-kpi">
                <div className="tts-kpi__label">Assigned Shelter</div>
                <div className="tts-kpi__value mono">{primaryShelter.shelter_id}</div>
              </div>
              <div className="tts-kpi">
                <div className="tts-kpi__label">Safety Margin</div>
                <div className="tts-kpi__value tabular">
                  {primaryZone.safety_margin_minutes.toFixed(1)} min
                </div>
              </div>
              <div className="tts-kpi">
                <div className="tts-kpi__label">Status</div>
                <div className="tts-kpi__value">
                  <ZoneStatusBadge status={primaryZone.evacuation_status} />
                </div>
              </div>
            </div>
          ) : null}

          <button type="button" className="tts-btn-secondary" disabled>
            <Volume2 size={15} aria-hidden="true" />
            Voice Guidance Playback (Phase 03 Communication Integration)
          </button>
        </div>
      )}
    </section>
  );
}
