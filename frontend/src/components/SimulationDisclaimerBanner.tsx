import { AlertTriangle, Database } from "lucide-react";
import type { BackendExecutionMode } from "../services/httpApiClient";
import type { DataProvenance } from "../types/contracts";

export type DataSourceMode = "mock" | "live";

export const CANONICAL_SIMULATION_NOTICE =
  "PROTOTYPE DECISION-SUPPORT OUTPUT: Generated from historical or simulated scenario data. Not a verified real-world emergency forecast. Requires independent safety verification and authorized human official approval before publication.";

export interface SimulationDisclaimerBannerProps {
  notice?: string;
  isSimulated?: boolean;
  dataSourceMode: DataSourceMode;
  backendExecutionMode?: BackendExecutionMode;
  dataProvenance?: DataProvenance;
}

/**
 * Persistent, non-dismissible prototype & provenance banner required across
 * all Time-to-Safety V3.0 screens (`PRD-103`, `SAFETY_POLICY.md`).
 * Visibly separates Frontend Fixture Mock, Fixture-Backed HTTP, and Live CHIEF.
 */
export function SimulationDisclaimerBanner({
  notice = CANONICAL_SIMULATION_NOTICE,
  isSimulated = true,
  dataSourceMode,
  backendExecutionMode = "unknown",
  dataProvenance,
}: SimulationDisclaimerBannerProps) {
  const modeLabel =
    dataSourceMode === "mock"
      ? "FRONTEND FIXTURE MOCK"
      : backendExecutionMode === "chief_orchestrated"
      ? "LIVE CHIEF ORCHESTRATION (/api/v1)"
      : backendExecutionMode === "fixture_backed"
      ? "HTTP FIXTURE-BACKED BACKEND (/api/v1)"
      : "BACKEND API (/api/v1)";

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
          {modeLabel}
        </span>
      </div>
    </div>
  );
}
