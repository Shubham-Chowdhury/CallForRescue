import { Compass, HardHat, Home, Shield } from "lucide-react";
import type { ReactNode } from "react";
import {
  SimulationDisclaimerBanner,
  type DataSourceMode,
} from "../components/SimulationDisclaimerBanner";
import type { BackendExecutionMode } from "../services/httpApiClient";
import {
  CONTRACT_VERSION,
  type DataProvenance,
  type HealthResponse,
} from "../types/contracts";

export type WorkspaceTab = "command" | "household" | "field";

export interface AppShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  dataSourceMode: DataSourceMode;
  backendExecutionMode?: BackendExecutionMode;
  onChangeDataSourceMode: (mode: DataSourceMode) => void;
  health: HealthResponse | null;
  activeProvenance?: DataProvenance;
  isSimulated?: boolean;
  simulationNotice?: string;
  children: ReactNode;
}

/**
 * Unified Time-to-Safety V3.0 application shell housing Command Centre,
 * Household Portal, and Field Operations views under shared provenance guardrails.
 */
export function AppShell({
  activeTab,
  onSelectTab,
  dataSourceMode,
  backendExecutionMode = "unknown",
  onChangeDataSourceMode,
  health,
  activeProvenance,
  isSimulated = true,
  simulationNotice,
  children,
}: AppShellProps) {
  return (
    <div className="tts-app-shell">
      <a className="skip-link" href="#main-workspace">
        Skip to operational workspace
      </a>

      <SimulationDisclaimerBanner
        notice={simulationNotice ?? health?.simulation_notice}
        isSimulated={isSimulated}
        dataSourceMode={dataSourceMode}
        backendExecutionMode={backendExecutionMode}
        dataProvenance={activeProvenance}
      />

      <header className="tts-topbar">
        <div className="tts-brand">
          <Shield size={24} color="#38bdf8" aria-hidden="true" />
          <div>
            <h1 className="tts-brand__title">
              Time-to-Safety V3.0 &mdash; CallForRescue
            </h1>
            <p className="tts-brand__subtitle">
              CHIEF Decision-Support Workbench &middot; Contract{" "}
              <span className="mono">{health?.contract_version ?? CONTRACT_VERSION}</span>
              {health ? ` · API ${health.status.toUpperCase()}` : ""}
            </p>
          </div>
        </div>

        <nav className="tts-nav-tabs" aria-label="Application workspaces">
          <button
            type="button"
            className="tts-nav-tab"
            aria-selected={activeTab === "command"}
            onClick={() => onSelectTab("command")}
          >
            <Compass size={15} aria-hidden="true" />
            District Command Centre
          </button>
          <button
            type="button"
            className="tts-nav-tab"
            aria-selected={activeTab === "household"}
            onClick={() => onSelectTab("household")}
          >
            <Home size={15} aria-hidden="true" />
            Household Portal
          </button>
          <button
            type="button"
            className="tts-nav-tab"
            aria-selected={activeTab === "field"}
            onClick={() => onSelectTab("field")}
          >
            <HardHat size={15} aria-hidden="true" />
            Field Operations
          </button>
        </nav>

        <div className="tts-topbar__controls">
          <label
            htmlFor="tts-data-source-select"
            style={{ fontSize: "0.78rem", color: "#cbd5e1" }}
          >
            Execution Mode
          </label>
          <select
            id="tts-data-source-select"
            className="tts-mode-select"
            value={dataSourceMode}
            onChange={(event) =>
              onChangeDataSourceMode(event.target.value as DataSourceMode)
            }
          >
            <option value="mock">Frontend Fixture Mock</option>
            <option value="live">Backend API (/api/v1)</option>
          </select>
        </div>
      </header>

      <main id="main-workspace" className="tts-main">
        {children}
      </main>
    </div>
  );
}
