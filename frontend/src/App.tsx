import { useCallback, useEffect, useMemo, useState } from "react";
import type { DataSourceMode } from "./components/SimulationDisclaimerBanner";
import { PlanPreviewPanel } from "./features/command-center/PlanPreviewPanel";
import { ScenarioLauncher } from "./features/command-center/ScenarioLauncher";
import { HouseholdPortalPreview } from "./features/household/HouseholdPortalPreview";
import { FieldOpsPreview } from "./features/volunteer/FieldOpsPreview";
import { AppShell, type WorkspaceTab } from "./layouts/AppShell";
import type { TimeToSafetyApiClient } from "./services/apiClient";
import {
  FetchTimeToSafetyApiClient,
  TimeToSafetyApiError,
} from "./services/httpApiClient";
import { FixtureMockApiClient } from "./services/mockApiClient";
import type {
  EvacuationPlanResponse,
  HealthResponse,
  ProviderType,
  ScenarioMetadata,
  ScenarioRunRequest,
} from "./types/contracts";

export interface AppProps {
  initialDataSourceMode?: DataSourceMode;
  mockClient?: TimeToSafetyApiClient;
  liveClient?: TimeToSafetyApiClient;
  initialPlan?: EvacuationPlanResponse | null;
}

function normalizeError(error: unknown): { code?: string; message: string } {
  if (error instanceof TimeToSafetyApiError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { message: error.message };
  }
  return { message: "Unexpected error communicating with Time-to-Safety service." };
}

/**
 * Time-to-Safety V3.0 Phase 01 Product Shell (`PRD-103`).
 */
export function App({
  initialDataSourceMode = "mock",
  mockClient,
  liveClient,
  initialPlan = null,
}: AppProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("command");
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(
    initialDataSourceMode
  );
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioMetadata[]>([]);
  const [providerFilter, setProviderFilter] = useState<ProviderType | "ALL">(
    "ALL"
  );
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>("");
  const [requestedBy, setRequestedBy] = useState<string>("eoc-analyst-01");
  const [severityMultiplier, setSeverityMultiplier] = useState<number>(1.0);
  const [safetyBufferMinutes, setSafetyBufferMinutes] = useState<number>(10.0);
  const [blockedSegments, setBlockedSegments] = useState<string[]>([
    "SEG-BRIDGE-SOUTH",
  ]);
  const [activePlan, setActivePlan] = useState<EvacuationPlanResponse | null>(
    initialPlan
  );
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(true);
  const [isRunningScenario, setIsRunningScenario] = useState<boolean>(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(
    null
  );

  const defaultMockClient = useMemo(
    () => mockClient ?? new FixtureMockApiClient(),
    [mockClient]
  );
  const defaultLiveClient = useMemo(
    () => liveClient ?? new FetchTimeToSafetyApiClient(),
    [liveClient]
  );

  const activeClient =
    dataSourceMode === "mock" ? defaultMockClient : defaultLiveClient;

  const loadCatalogAndHealth = useCallback(async () => {
    setIsLoadingCatalog(true);
    setError(null);
    try {
      const [healthPayload, catalogPayload] = await Promise.all([
        activeClient.getHealth(),
        activeClient.listScenarios(
          providerFilter === "ALL" ? undefined : providerFilter
        ),
      ]);
      setHealth(healthPayload);
      setScenarios(catalogPayload.scenarios);
      setSelectedScenarioId((prev) => {
        if (
          prev &&
          catalogPayload.scenarios.some((item) => item.scenario_id === prev)
        ) {
          return prev;
        }
        return catalogPayload.scenarios[0]?.scenario_id ?? "";
      });
    } catch (err: unknown) {
      setError(normalizeError(err));
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [activeClient, providerFilter]);

  useEffect(() => {
    void loadCatalogAndHealth();
  }, [loadCatalogAndHealth]);

  const handleToggleBlockedSegment = (segmentId: string) => {
    setBlockedSegments((prev) =>
      prev.includes(segmentId)
        ? prev.filter((item) => item !== segmentId)
        : [...prev, segmentId]
    );
  };

  const handleLaunchScenario = async (request: ScenarioRunRequest) => {
    setIsRunningScenario(true);
    setError(null);
    try {
      const plan = await activeClient.runScenario(request);
      setActivePlan(plan);
    } catch (err: unknown) {
      setError(normalizeError(err));
    } finally {
      setIsRunningScenario(false);
    }
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      dataSourceMode={dataSourceMode}
      onChangeDataSourceMode={setDataSourceMode}
      health={health}
      activeProvenance={activePlan?.data_provenance}
      isSimulated={activePlan?.is_simulated ?? true}
      simulationNotice={activePlan?.simulation_notice ?? health?.simulation_notice}
    >
      {activeTab === "command" ? (
        <div className="tts-grid-2col">
          <ScenarioLauncher
            scenarios={scenarios}
            providerFilter={providerFilter}
            onChangeProviderFilter={setProviderFilter}
            selectedScenarioId={selectedScenarioId}
            onSelectScenarioId={setSelectedScenarioId}
            requestedBy={requestedBy}
            onChangeRequestedBy={setRequestedBy}
            severityMultiplier={severityMultiplier}
            onChangeSeverityMultiplier={setSeverityMultiplier}
            safetyBufferMinutes={safetyBufferMinutes}
            onChangeSafetyBufferMinutes={setSafetyBufferMinutes}
            blockedSegments={blockedSegments}
            onToggleBlockedSegment={handleToggleBlockedSegment}
            isLoadingCatalog={isLoadingCatalog}
            isRunningScenario={isRunningScenario}
            error={error}
            onReloadCatalog={() => {
              void loadCatalogAndHealth();
            }}
            onLaunchScenario={(req) => {
              void handleLaunchScenario(req);
            }}
          />
          <PlanPreviewPanel plan={activePlan} />
        </div>
      ) : null}

      {activeTab === "household" ? (
        <HouseholdPortalPreview plan={activePlan} />
      ) : null}

      {activeTab === "field" ? <FieldOpsPreview /> : null}
    </AppShell>
  );
}
