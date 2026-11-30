import { AlertTriangle, Database } from "lucide-react";
import type { DataProvenance } from "../types/contracts";

export type DataSourceMode = "mock" | "live";

export const CANONICAL_SIMULATION_NOTICE =
  "PROTOTYPE DECISION-SUPPORT OUTPUT: Generated from historical or simulated scenario data. Not a verified real-world emergency forecast. Requires independent safety verification and authorized human official approval before publication.";

export interface SimulationDisclaimerBannerProps {
  notice?: string;
  isSimulated?: boolean;
  dataSourceMode: DataSourceMode;
  dataProvenance?: DataProvenance;
}

/**
 * Persistent, non-dismissible prototype & provenance banner required across
 * all Time-to-Safety V3.0 screens (`PRD-103`, `SAFETY_POLICY.md`).
 */
export function SimulationDisclaimerBanner({
  notice = CANONICAL_SIMULATION_NOTICE,
  isSimulated = true,
  dataSourceMode,
  dataProvenance,
}: SimulationDisclaimerBannerProps) {
  return (
    <div className="tts-sim-banner" role="alert" aria-live="polite">
      <div className="tts-sim-banner__message">
        <AlertTriangle size={18} aria-hidden="true" />
        <span>
          <strong>PROTOTYPE DECISION-SUPPORT:</strong> {notice}
        </span>
      </div>
      <div className="tts-sim-banner__tags">
        <span className="tts-badge tts-badge--warning">
          {isSimulated ? "SIMULATED / REPLAY DATA" : "PROTOTYPE MODE"}
        </span>
        {dataProvenance ? (
          <span className="tts-badge tts-badge--neutral mono">
            provenance: {dataProvenance}
          </span>
        ) : null}
        <span className="tts-badge tts-badge--info">
          <Database size={12} aria-hidden="true" />
          {dataSourceMode === "mock" ? "FIXTURE MOCK ADAPTER" : "BACKEND API (/api/v1)"}
        </span>
      </div>
    </div>
  );
}
