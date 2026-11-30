import { ClipboardList, HardHat } from "lucide-react";

/**
 * Phase 01 Field Operations & Volunteer preview (`PRD-103`).
 * Offline IndexedDB report queuing and backend verification sync land in Phase 03+.
 */
export function FieldOpsPreview() {
  return (
    <section
      className="tts-panel tts-stack"
      aria-label="Field operations portal preview"
    >
      <div className="tts-panel__header">
        <h2 className="tts-panel__title">
          <HardHat size={18} aria-hidden="true" />
          Field Operations &amp; Shelter Staff (Phase 01 Preview)
        </h2>
        <span className="tts-badge tts-badge--warning">
          <ClipboardList size={12} aria-hidden="true" />
          Reports Require Verification
        </span>
      </div>

      <div className="tts-callout">
        <strong>Verification Policy:</strong> All citizen and volunteer
        submissions (road closures, bridge inundation, shelter occupancy
        updates, livestock incidents) enter the system as{" "}
        <span className="mono">PENDING_VERIFICATION</span> reports and never
        automatically override deterministic road graphs or shelter capacities.
      </div>

      <div className="tts-kpi-strip">
        <div className="tts-kpi">
          <div className="tts-kpi__label">Road Closure Reports</div>
          <div className="tts-kpi__value">Phase 03 Queue</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Shelter Check-In</div>
          <div className="tts-kpi__value">Phase 03 Sync</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Offline Queue State</div>
          <div className="tts-kpi__value">IndexedDB Pending</div>
        </div>
      </div>
    </section>
  );
}
