import {
  Activity,
  BarChart3,
  BellRing,
  Bot,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  HardHat,
  Home,
  Layers,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  SimulationDisclaimerBanner,
  type DataSourceMode,
} from "../components/SimulationDisclaimerBanner";
import { LifecycleStatusBadge } from "../components/StatusBadge";
import type { BackendExecutionMode } from "../services/httpApiClient";
import {
  CONTRACT_VERSION,
  type DataProvenance,
  type EvacuationPlanResponse,
  type HealthResponse,
  type ScenarioMetadata,
} from "../types/contracts";

export type WorkspaceTab = "command" | "household" | "field";

export type CommandSubTab =
  | "overview"
  | "map"
  | "chief"
  | "evacuation"
  | "shelters"
  | "approvals"
  | "events"
  | "analytics";

export interface AppShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  commandSubTab?: CommandSubTab;
  onSelectCommandSubTab?: (sub: CommandSubTab) => void;
  dataSourceMode: DataSourceMode;
  backendExecutionMode?: BackendExecutionMode;
  onChangeDataSourceMode: (mode: DataSourceMode) => void;
  health: HealthResponse | null;
  scenarios?: ScenarioMetadata[];
  selectedScenarioId?: string;
  onSelectScenarioId?: (scenarioId: string) => void;
  activePlan?: EvacuationPlanResponse | null;
  isOnline?: boolean;
  fullBleedMain?: boolean;
  activeProvenance?: DataProvenance;
  isSimulated?: boolean;
  simulationNotice?: string;
  children: ReactNode;
}

const COMMAND_NAV_ITEMS: {
  id: CommandSubTab;
  label: string;
  icon: typeof Compass;
}[] = [
  { id: "overview", label: "Operations & Launcher", icon: Compass },
  { id: "map", label: "Operational Map", icon: Layers },
  { id: "chief", label: "CHIEF Console", icon: Bot },
  { id: "evacuation", label: "Evacuation & Receipts", icon: Clock },
  { id: "shelters", label: "Shelters & Livestock", icon: Building2 },
  { id: "approvals", label: "Safety & Approvals", icon: ShieldCheck },
  { id: "events", label: "Events, Comms & Analytics", icon: BellRing },
  { id: "analytics", label: "Impact Analytics", icon: BarChart3 },
];

/**
 * UI-00 Swiss Editorial Carbon Application Shell.
 * - Compact header: callforrescue. wordmark, scenario selector, provenance, connectivity, lifecycle.
 * - Collapsible left navigation rail preserving direct access to all existing modules.
 */
export function AppShell({
  activeTab,
  onSelectTab,
  commandSubTab = "overview",
  onSelectCommandSubTab,
  dataSourceMode,
  backendExecutionMode = "unknown",
  onChangeDataSourceMode,
  health,
  scenarios = [],
  selectedScenarioId = "",
  onSelectScenarioId,
  activePlan = null,
  isOnline = true,
  fullBleedMain = false,
  activeProvenance,
  isSimulated = true,
  simulationNotice,
  children,
}: AppShellProps) {
  const [railExpanded, setRailExpanded] = useState(false);
  const roleTheme =
    activeTab === "household"
      ? "citizen"
      : activeTab === "field"
        ? "field"
        : "command";

  return (
    <div
      className={`tts-app-shell tts-app-shell--${roleTheme}`}
      data-role-theme={roleTheme}
    >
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
        <div className="tts-topbar__left">
          <div className="tts-brand">
            <span className="tts-brand__mark" aria-hidden="true">
              <Activity size={24} strokeWidth={2.2} />
            </span>
            <div>
              <h1 className="tts-brand__title">
                <span>
                  callforrescue<span className="tts-brand__dot">.</span>
                </span>
                <span className="sr-only">
                  Time-to-Safety V3.0 — CallForRescue · v
                  {health?.contract_version ?? CONTRACT_VERSION}
                  {health ? ` · API ${health.status.toUpperCase()}` : ""}
                </span>
              </h1>
            </div>
            <span className={`tts-role-pill tts-role-pill--${roleTheme}`}>
              {roleTheme.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="tts-topbar__center">
          {scenarios.length > 0 && onSelectScenarioId ? (
            <label
              style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
            >
              <span className="sr-only">Active Scenario Selector</span>
              <select
                aria-label="Active Scenario Selector"
                className="tts-header-select"
                value={selectedScenarioId}
                onChange={(e) => onSelectScenarioId(e.target.value)}
              >
                {scenarios.map((sc) => (
                  <option key={sc.scenario_id} value={sc.scenario_id}>
                    {sc.scenario_id}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {activePlan ? (
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={Boolean(activePlan.invalidated_at)}
            />
          ) : (
            <span className="tts-header-chip">SIMULATION MODE</span>
          )}
        </div>

        <div className="tts-topbar__controls">
          <span
            className={`tts-header-chip ${
              isOnline ? "tts-header-chip--online" : "tts-header-chip--offline"
            }`}
          >
            {isOnline ? (
              <Wifi size={12} aria-hidden="true" />
            ) : (
              <WifiOff size={12} aria-hidden="true" />
            )}
            {isOnline ? "ONLINE" : "OFFLINE"}
          </span>

          <label
            htmlFor="tts-data-source-select"
            className="mono"
            style={{ fontSize: "0.7rem", color: "var(--tts-muted-grey)" }}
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
          <span className="tts-sim-mode-frame">SIMULATION MODE</span>
        </div>
      </header>

      <div className="tts-shell-body">
        <aside
          className={`tts-rail ${railExpanded ? "tts-rail--expanded" : ""}`}
          aria-label="Primary application navigation"
        >
          <div>
            <nav className="tts-rail__group" aria-label="Application workspaces">
              <button
                type="button"
                className="tts-rail__item"
                title="District Command Centre"
                aria-selected={activeTab === "command" && commandSubTab === "overview"}
                onClick={() => {
                  onSelectTab("command");
                  onSelectCommandSubTab?.("overview");
                }}
              >
                <Compass size={22} strokeWidth={1.65} aria-hidden="true" />
                <span className="tts-rail__label">District Command Centre</span>
              </button>

              {onSelectCommandSubTab
                ? COMMAND_NAV_ITEMS.filter((item) => item.id !== "overview").map(
                    (item) => {
                      const Icon = item.icon;
                      const isActive =
                        activeTab === "command" && commandSubTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="tts-rail__item"
                          title={item.label}
                          aria-selected={isActive}
                          onClick={() => {
                            onSelectTab("command");
                            onSelectCommandSubTab(item.id);
                          }}
                        >
                          <Icon size={22} strokeWidth={1.65} aria-hidden="true" />
                          <span className="tts-rail__label">{item.label}</span>
                        </button>
                      );
                    }
                  )
                : null}
            </nav>

            <div className="tts-rail__divider" role="separator" />

            <nav className="tts-rail__group" aria-label="Field and resident portals">
              <button
                type="button"
                className="tts-rail__item"
                title="Household Portal"
                aria-selected={activeTab === "household"}
                onClick={() => onSelectTab("household")}
              >
                <Home size={22} strokeWidth={1.65} aria-hidden="true" />
                <span className="tts-rail__label">Household Portal</span>
              </button>
              <button
                type="button"
                className="tts-rail__item"
                title="Field Operations"
                aria-selected={activeTab === "field"}
                onClick={() => onSelectTab("field")}
              >
                <HardHat size={22} strokeWidth={1.65} aria-hidden="true" />
                <span className="tts-rail__label">Field Operations</span>
              </button>
            </nav>
          </div>

          <button
            type="button"
            className="tts-rail__toggle"
            aria-expanded={railExpanded}
            aria-label={
              railExpanded ? "Collapse navigation rail" : "Expand navigation rail"
            }
            onClick={() => setRailExpanded((prev) => !prev)}
          >
            {railExpanded ? (
              <ChevronLeft size={16} aria-hidden="true" />
            ) : (
              <ChevronRight size={16} aria-hidden="true" />
            )}
          </button>
        </aside>

        <main
          id="main-workspace"
          className={`tts-main ${fullBleedMain ? "tts-main--bleed" : ""}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
