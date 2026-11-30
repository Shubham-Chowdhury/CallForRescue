import { useCallback, useEffect, useMemo, useState } from "react";
import type { DataSourceMode } from "./components/SimulationDisclaimerBanner";
import { SafetyAndApprovalCentre } from "./features/approvals/SafetyAndApprovalCentre";
import { ChiefConsole } from "./features/chief-console/ChiefConsole";
import { OperationsOverview } from "./features/command-center/OperationsOverview";
import { PlanPreviewPanel } from "./features/command-center/PlanPreviewPanel";
import { ScenarioLauncher } from "./features/command-center/ScenarioLauncher";
import { EvacuationView } from "./features/evacuation/EvacuationView";
import { EventsCommsAnalyticsView } from "./features/events/EventsCommsAnalyticsView";
import { HouseholdPortal } from "./features/household/HouseholdPortal";
import { OperationalMap } from "./features/operations-map/OperationalMap";
import { SheltersLivestockView } from "./features/shelters/SheltersLivestockView";
import { FieldOpsPortal } from "./features/volunteer/FieldOpsPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "./fixtures/districtMapFixture";
import { AppShell, type WorkspaceTab } from "./layouts/AppShell";
import {
  createOfflineStorage,
  type CachedApprovedPlan,
  type OfflineVillagePack,
  type QueuedFieldReport,
} from "./offline/indexedDbStore";
import type { TimeToSafetyApiClient } from "./services/apiClient";
import {
  FetchTimeToSafetyApiClient,
  TimeToSafetyApiError,
  type BackendExecutionMode,
} from "./services/httpApiClient";
import { FixtureMockApiClient } from "./services/mockApiClient";
import type { ChiefSseEvent, StreamIntegrityStatus } from "./services/sseClient";
import type {
  EvacuationPlanResponse,
  HealthResponse,
  OfficialApprovalRequest,
  ProviderType,
  ScenarioMetadata,
  ScenarioRunRequest,
} from "./types/contracts";

type CommandSubTab =
  | "overview"
  | "map"
  | "chief"
  | "evacuation"
  | "shelters"
  | "approvals"
  | "events";

const COMMAND_SUBTABS: { id: CommandSubTab; label: string }[] = [
  { id: "overview", label: "Operations & Launcher" },
  { id: "map", label: "Operational Map" },
  { id: "chief", label: "CHIEF Console" },
  { id: "evacuation", label: "Evacuation & Receipts" },
  { id: "shelters", label: "Shelters & Livestock" },
  { id: "approvals", label: "Safety & Approvals" },
  { id: "events", label: "Events, Comms & Analytics" },
];

const PLAN_MAX_AGE_MS = 30 * 60 * 1000;

export interface AppProps {
  initialDataSourceMode?: DataSourceMode;
  initialWorkspaceTab?: WorkspaceTab;
  initialCommandSubTab?: CommandSubTab;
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
  return {
    message: "Unexpected error communicating with Time-to-Safety service.",
  };
}

/**
 * Time-to-Safety V3.0 Unified Product Application (`PRD-103`, `PRD-301`, `PRD-302`).
 */
export function App({
  initialDataSourceMode = "mock",
  initialWorkspaceTab = "command",
  initialCommandSubTab = "overview",
  mockClient,
  liveClient,
  initialPlan = null,
}: AppProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialWorkspaceTab);
  const [commandSubTab, setCommandSubTab] =
    useState<CommandSubTab>(initialCommandSubTab);
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(
    initialDataSourceMode
  );
  const [backendExecutionMode, setBackendExecutionMode] =
    useState<BackendExecutionMode>("unknown");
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
  const [activePlanDigest, setActivePlanDigest] = useState<string | undefined>(
    undefined
  );
  const [liveEvents] = useState<ChiefSseEvent[]>([]);
  const [streamIntegrity] = useState<StreamIntegrityStatus>("IDLE");
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(true);
  const [isRunningScenario, setIsRunningScenario] = useState<boolean>(false);
  const [isSubmittingApproval, setIsSubmittingApproval] =
    useState<boolean>(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(
    null
  );
  const [approvalError, setApprovalError] = useState<{
    code?: string;
    message: string;
  } | null>(null);

  // Offline PWA & IndexedDB State
  const offlineStorage = useMemo(() => createOfflineStorage(), []);
  const [cachedPlan, setCachedPlan] = useState<CachedApprovedPlan | null>(null);
  const [villagePacks, setVillagePacks] = useState<OfflineVillagePack[]>([]);
  const [invalidatedPlanIds, setInvalidatedPlanIds] = useState<string[]>([]);
  const [queuedReports, setQueuedReports] = useState<QueuedFieldReport[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [isSyncingReports, setIsSyncingReports] = useState<boolean>(false);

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

  const isPlanExpired = useMemo(() => {
    if (!activePlan) return false;
    const createdMs = Date.parse(activePlan.created_at);
    if (Number.isNaN(createdMs)) return true;
    return Date.now() - createdMs > PLAN_MAX_AGE_MS;
  }, [activePlan]);

  const resolvePlanDigest = useCallback(
    (planId: string): string | undefined => {
      if (dataSourceMode === "mock" && defaultMockClient instanceof FixtureMockApiClient) {
        return defaultMockClient.getPlanDigest(planId);
      }
      if (dataSourceMode === "live" && defaultLiveClient instanceof FetchTimeToSafetyApiClient) {
        return defaultLiveClient.getCachedPlanDigest(planId);
      }
      return undefined;
    },
    [dataSourceMode, defaultMockClient, defaultLiveClient]
  );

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
      if (
        dataSourceMode === "live" &&
        defaultLiveClient instanceof FetchTimeToSafetyApiClient
      ) {
        setBackendExecutionMode(defaultLiveClient.getLastExecutionMode());
      } else {
        setBackendExecutionMode("unknown");
      }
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
      // Never silently fall back to fixture data when live mode fails.
      setError(normalizeError(err));
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [activeClient, dataSourceMode, defaultLiveClient, providerFilter]);

  useEffect(() => {
    void loadCatalogAndHealth();
  }, [loadCatalogAndHealth]);

  useEffect(() => {
    const hydrateOffline = async () => {
      const [plans, packs, reports, invalidated] = await Promise.all([
        offlineStorage.listApprovedPlans(),
        offlineStorage.listVillagePacks(),
        offlineStorage.listReports(),
        offlineStorage.listInvalidatedPlans(),
      ]);
      setCachedPlan(plans[0] ?? null);
      setVillagePacks(packs);
      setQueuedReports(reports);
      setInvalidatedPlanIds(invalidated.map((item) => item.plan_id));
    };
    void hydrateOffline();
  }, [offlineStorage]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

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
    setApprovalError(null);
    try {
      const plan = await activeClient.runScenario(request);
      setActivePlan(plan);
      setActivePlanDigest(resolvePlanDigest(plan.plan_id));
      if (
        dataSourceMode === "live" &&
        defaultLiveClient instanceof FetchTimeToSafetyApiClient
      ) {
        setBackendExecutionMode(defaultLiveClient.getLastExecutionMode());
      }
    } catch (err: unknown) {
      setError(normalizeError(err));
    } finally {
      setIsRunningScenario(false);
    }
  };

  const handleSubmitApproval = async (
    planId: string,
    payload: OfficialApprovalRequest,
    officialToken: string,
    expectedPlanDigest?: string
  ) => {
    setIsSubmittingApproval(true);
    setApprovalError(null);
    try {
      await activeClient.submitOfficialApproval(planId, payload, {
        officialToken,
        expectedPlanDigest,
      });
    } catch (err: unknown) {
      setApprovalError(normalizeError(err));
    } finally {
      // Always refresh authoritative backend plan state after every approval attempt.
      try {
        const refreshed = await activeClient.getPlan(planId);
        setActivePlan(refreshed);
        setActivePlanDigest(resolvePlanDigest(planId));
      } catch {
        // Keep current view if plan retrieval itself fails.
      }
      setIsSubmittingApproval(false);
    }
  };

  const handleCacheApprovedPlan = async () => {
    if (
      !activePlan ||
      activePlan.lifecycle_status !== "APPROVED_FOR_PUBLICATION" ||
      !activePlan.safety_verification.passed
    ) {
      return;
    }
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const sealedPlan = await offlineStorage.saveApprovedPlan({
      plan_id: activePlan.plan_id,
      plan_version: activePlan.contract_version,
      world_state_version: `ws-${activePlan.created_at}`,
      last_synced_at: now.toISOString(),
      expires_at: expiresAt,
      approval_status: activePlan.lifecycle_status,
      source_classification: activePlan.data_provenance,
      is_simulated: activePlan.is_simulated,
      payload: activePlan,
    });

    for (const zone of SYNTHETIC_DISTRICT_MAP_FIXTURE.zones) {
      await offlineStorage.saveVillagePack({
        pack_id: `PACK-${zone.zone_id}`,
        zone_id: zone.zone_id,
        village_name: zone.village_name,
        pack_version: "3.0.0-offline",
        bound_plan_id: activePlan.plan_id,
        bound_plan_version: activePlan.contract_version,
        last_synced_at: now.toISOString(),
        expires_at: expiresAt,
        public_shelters: SYNTHETIC_DISTRICT_MAP_FIXTURE.shelters
          .filter((s) => s.shelter_kind === "HUMAN")
          .map((s) => ({
            shelter_id: s.shelter_id,
            name: s.name,
            has_medical: s.has_medical_support,
          })),
        public_route_summaries: activePlan.route_assessments
          .filter((r) => r.zone_id === zone.zone_id && r.is_available)
          .map(
            (r) =>
              `${r.route_id} -> ${r.destination_shelter_id} (${r.estimated_transit_minutes}m)`
          ),
        approved_instructions_en:
          SYNTHETIC_DISTRICT_MAP_FIXTURE.alert_drafts[0]?.body ?? "",
        approved_instructions_as:
          SYNTHETIC_DISTRICT_MAP_FIXTURE.alert_drafts[1]?.body ?? "",
      });
    }

    const packs = await offlineStorage.listVillagePacks();
    setCachedPlan(sealedPlan);
    setVillagePacks(packs);
  };

  const handleClearOfflineData = async () => {
    await offlineStorage.clearAllOfflineData();
    setCachedPlan(null);
    setVillagePacks([]);
    setQueuedReports([]);
    setInvalidatedPlanIds([]);
  };

  const handleEnqueueReport = async (
    draft: Omit<
      QueuedFieldReport,
      | "sync_status"
      | "verification_state"
      | "created_at"
      | "last_attempt_at"
      | "conflict_reason"
    >
  ) => {
    const record: QueuedFieldReport = {
      ...draft,
      verification_state: "PENDING_VERIFICATION",
      sync_status: "QUEUED",
      created_at: new Date().toISOString(),
      last_attempt_at: null,
      conflict_reason: null,
    };
    await offlineStorage.enqueueReport(record);
    setQueuedReports(await offlineStorage.listReports());
  };

  const handleSyncReports = async () => {
    if (!isOnline) return;
    setIsSyncingReports(true);
    try {
      const current = await offlineStorage.listReports();
      for (const rep of current) {
        if (rep.sync_status === "SYNCED") continue;
        // Per Step 7: without a connected backend submission endpoint, reports MUST remain QUEUED.
        const updated: QueuedFieldReport = {
          ...rep,
          sync_status: "QUEUED",
          last_attempt_at: new Date().toISOString(),
          conflict_reason:
            "Field report submission endpoint not yet integrated; retained safely in offline queue.",
        };
        await offlineStorage.updateReport(updated);
      }
      setQueuedReports(await offlineStorage.listReports());
    } finally {
      setIsSyncingReports(false);
    }
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      dataSourceMode={dataSourceMode}
      backendExecutionMode={backendExecutionMode}
      onChangeDataSourceMode={(mode) => {
        setDataSourceMode(mode);
        setActivePlan(null);
        setActivePlanDigest(undefined);
        setApprovalError(null);
      }}
      health={health}
      activeProvenance={activePlan?.data_provenance}
      isSimulated={activePlan?.is_simulated ?? true}
      simulationNotice={activePlan?.simulation_notice ?? health?.simulation_notice}
    >
      {activeTab === "command" ? (
        <div className="tts-stack">
          <nav
            className="tts-chip-group"
            aria-label="District Command Centre sections"
          >
            {COMMAND_SUBTABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="tts-nav-tab"
                style={{
                  color:
                    commandSubTab === tab.id
                      ? "#ffffff"
                      : "var(--tts-text-primary)",
                  background:
                    commandSubTab === tab.id ? "var(--tts-info)" : "#ffffff",
                  borderColor: "var(--tts-border-strong)",
                }}
                aria-selected={commandSubTab === tab.id}
                onClick={() => setCommandSubTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {commandSubTab === "overview" ? (
            <div className="tts-stack">
              <OperationsOverview
                activePlan={activePlan}
                scenarios={scenarios}
                dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
                isMockMode={dataSourceMode === "mock"}
              />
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
                  onApplyDemoPreset={(preset) => {
                    setSelectedScenarioId(preset.scenarioId);
                    setSeverityMultiplier(preset.severityMultiplier);
                    setBlockedSegments(preset.blockedSegments);
                  }}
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
            </div>
          ) : null}

          {commandSubTab === "map" ? (
            <OperationalMap
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              activePlan={activePlan}
              isMockMode={dataSourceMode === "mock"}
            />
          ) : null}

          {commandSubTab === "chief" ? (
            <ChiefConsole
              activePlan={activePlan}
              liveEvents={liveEvents}
              streamIntegrity={streamIntegrity}
              isMockMode={dataSourceMode === "mock"}
            />
          ) : null}

          {commandSubTab === "evacuation" ? (
            <EvacuationView
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              activePlan={activePlan}
              isPlanExpired={isPlanExpired}
            />
          ) : null}

          {commandSubTab === "shelters" ? (
            <SheltersLivestockView
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              activePlan={activePlan}
            />
          ) : null}

          {commandSubTab === "approvals" ? (
            <SafetyAndApprovalCentre
              activePlan={activePlan}
              planDigest={activePlanDigest}
              isMockMode={dataSourceMode === "mock"}
              isInvalidated={
                activePlan !== null &&
                invalidatedPlanIds.includes(activePlan.plan_id)
              }
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              isPlanExpired={isPlanExpired}
              isSubmitting={isSubmittingApproval}
              error={approvalError}
              onSubmitApproval={(planId, payload, token, digest) => {
                void handleSubmitApproval(planId, payload, token, digest);
              }}
            />
          ) : null}

          {commandSubTab === "events" ? (
            <EventsCommsAnalyticsView
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              activePlan={activePlan}
            />
          ) : null}
        </div>
      ) : null}

      {activeTab === "household" ? (
        <HouseholdPortal
          activePlan={activePlan}
          cachedPlan={cachedPlan}
          villagePacks={villagePacks}
          invalidatedPlanIds={invalidatedPlanIds}
          dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
          isOnline={isOnline}
          onCacheApprovedPlan={() => {
            void handleCacheApprovedPlan();
          }}
          onClearOfflineData={() => {
            void handleClearOfflineData();
          }}
          onSubmitAssistanceRequest={(rep) => {
            void handleEnqueueReport(rep);
          }}
        />
      ) : null}

      {activeTab === "field" ? (
        <FieldOpsPortal
          dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
          reports={queuedReports}
          isOnline={isOnline}
          isSyncing={isSyncingReports}
          onEnqueueReport={(rep) => {
            void handleEnqueueReport(rep);
          }}
          onSyncReports={() => {
            void handleSyncReports();
          }}
        />
      ) : null}
    </AppShell>
  );
}
