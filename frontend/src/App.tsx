import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DataSourceMode } from "./components/SimulationDisclaimerBanner";
import { ImpactAnalyticsView } from "./features/analytics/ImpactAnalyticsView";
import { SafetyAndApprovalCentre } from "./features/approvals/SafetyAndApprovalCentre";
import { ChiefConsole } from "./features/chief-console/ChiefConsole";
import { CommandCentreWorkspace } from "./features/command-center/CommandCentreWorkspace";
import { EvacuationView } from "./features/evacuation/EvacuationView";
import { EventsCommsAnalyticsView } from "./features/events/EventsCommsAnalyticsView";
import { HouseholdPortal } from "./features/household/HouseholdPortal";
import { OperationalMap } from "./features/operations-map/OperationalMap";
import { SheltersLivestockView } from "./features/shelters/SheltersLivestockView";
import { FieldOpsPortal } from "./features/volunteer/FieldOpsPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "./fixtures/districtMapFixture";
import { getScenarioTopology } from "./fixtures/scenarioTopologies";
import {
  AppShell,
  type CommandSubTab,
  type WorkspaceTab,
} from "./layouts/AppShell";
import {
  createOfflineStorage,
  isRecordExpired,
  type ApprovedCommunicationArtifact,
  type CachedApprovedPlan,
  type OfflineVillagePack,
  type QueuedFieldReport,
} from "./offline/indexedDbStore";
import {
  verifyOfflineShellReadiness,
  type OfflineShellReadiness,
} from "./offline/serviceWorkerRegistration";
import type { TimeToSafetyApiClient } from "./services/apiClient";
import {
  FetchTimeToSafetyApiClient,
  TimeToSafetyApiError,
  type BackendExecutionMode,
  type DemoApprovalReview,
} from "./services/httpApiClient";
import { FixtureMockApiClient } from "./services/mockApiClient";
import {
  ChiefSseSubscriber,
  OperationalEventStreamSubscriber,
  type ChiefExecutionEvent,
  type StreamIntegrityStatus,
} from "./services/sseClient";
import type {
  AuthSessionResponse,
  BackendFieldReport,
  BackendFieldReportType,
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  HealthResponse,
  OfficialApprovalRequest,
  OperationalEventRecord,
  ProviderType,
  ScenarioMetadata,
  ScenarioRunRequest,
} from "./types/contracts";

function mapCategoryToBackendReportType(
  category: QueuedFieldReport["category"]
): BackendFieldReportType | null {
  if (category === "ROAD_CLOSURE") return "ROAD_CLOSURE";
  if (category === "HOUSEHOLD_ASSISTANCE") return "ASSISTANCE_REQUEST";
  if (category === "SHELTER_OCCUPANCY") return "SHELTER_CHECKIN";
  return null;
}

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
 * - Strictly isolates `dataSourceMode === "mock"` (`SYNTHETIC_DISTRICT_MAP_FIXTURE`)
 *   from integrated backend mode (`dataset = null`).
 * - Manages `ChiefSseSubscriber` lifecycle for live CHIEF execution events.
 */
const STORAGE_MODE_KEY = "tts_data_source_mode";

function resolveInitialDataSourceMode(
  explicitMode?: DataSourceMode
): DataSourceMode {
  if (explicitMode) return explicitMode;
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(STORAGE_MODE_KEY);
      if (saved === "live" || saved === "mock") {
        return saved;
      }
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    }
  }
  return import.meta.env.VITE_DEFAULT_DATA_SOURCE_MODE === "live" ? "live" : "mock";
}

export function App({
  initialDataSourceMode,
  initialWorkspaceTab = "command",
  initialCommandSubTab = "overview",
  mockClient,
  liveClient,
  initialPlan = null,
}: AppProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialWorkspaceTab);
  const [commandSubTab, setCommandSubTab] =
    useState<CommandSubTab>(initialCommandSubTab);
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(() =>
    resolveInitialDataSourceMode(initialDataSourceMode)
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
  const [segmentClosureTimes, setSegmentClosureTimes] = useState<
    Record<string, number>
  >({});
  const [activePlan, setActivePlan] = useState<EvacuationPlanResponse | null>(
    initialPlan
  );
  const [previousPlan, setPreviousPlan] =
    useState<EvacuationPlanResponse | null>(null);
  const [activePlanDigest, setActivePlanDigest] = useState<string | null>(null);
  const [activeWorldStateVersion, setActiveWorldStateVersion] = useState<
    string | null
  >(null);
  const [activePlanExpiresAt, setActivePlanExpiresAt] = useState<string | null>(
    null
  );
  const [activeExecutionId, setActiveExecutionId] = useState<string | null>(
    null
  );
  const [liveEvents, setLiveEvents] = useState<ChiefExecutionEvent[]>([]);
  const [streamIntegrity, setStreamIntegrity] =
    useState<StreamIntegrityStatus>("IDLE");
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
  const [now, setNow] = useState<Date>(() => new Date());

  // Offline PWA & IndexedDB State
  const offlineStorage = useMemo(() => createOfflineStorage(), []);
  const [cachedPlan, setCachedPlan] = useState<CachedApprovedPlan | null>(null);
  const [villagePacks, setVillagePacks] = useState<OfflineVillagePack[]>([]);
  const [invalidatedPlanIds, setInvalidatedPlanIds] = useState<string[]>([]);
  const [queuedReports, setQueuedReports] = useState<QueuedFieldReport[]>([]);
  const [approvedBriefings, setApprovedBriefings] = useState<
    ApprovedCommunicationArtifact[]
  >([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [isSyncingReports, setIsSyncingReports] = useState<boolean>(false);
  const [offlineShellStatus, setOfflineShellStatus] =
    useState<OfflineShellReadiness | null>(null);
  const [operationalEvents, setOperationalEvents] = useState<
    OperationalEventRecord[]
  >([]);
  const [operationalStreamMode, setOperationalStreamMode] = useState<
    "persisted_replay" | "live_stream" | "disconnected"
  >("disconnected");
  const [serverFieldReports, setServerFieldReports] = useState<
    BackendFieldReport[]
  >([]);
  const [officialAuthSession, setOfficialAuthSession] =
    useState<AuthSessionResponse | null>(null);
  const [verifyingReportId, setVerifyingReportId] = useState<string | null>(
    null
  );
  const [verifyFieldReportError, setVerifyFieldReportError] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [lastScenarioLatencyMs, setLastScenarioLatencyMs] = useState<
    number | null
  >(null);
  const [executionStatus, setExecutionStatus] =
    useState<ExecutionStatusResponse | null>(null);
  const isSyncInFlightRef = useRef<boolean>(false);

  const defaultMockClient = useMemo(
    () => mockClient ?? new FixtureMockApiClient(),
    [mockClient]
  );
  const defaultLiveClient = useMemo(
    () => liveClient ?? new FetchTimeToSafetyApiClient(),
    [liveClient]
  );

  const isMockMode = dataSourceMode === "mock";
  const activeClient = isMockMode ? defaultMockClient : defaultLiveClient;
  const activeDataset = isMockMode ? SYNTHETIC_DISTRICT_MAP_FIXTURE : null;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const isPlanExpired = useMemo(() => {
    if (!activePlan || !activePlanExpiresAt) return false;
    return isRecordExpired(activePlanExpiresAt, now);
  }, [activePlan, activePlanExpiresAt, now]);

  const syncMetadataForPlan = useCallback(
    (planId: string) => {
      if (isMockMode && defaultMockClient instanceof FixtureMockApiClient) {
        const meta = defaultMockClient.getMockPlanMetadata(planId);
        setActivePlanDigest(meta.planDigest);
        setActiveWorldStateVersion(meta.worldStateVersion);
        setActivePlanExpiresAt(meta.expiresAt);
        setActiveExecutionId(null);
        return;
      }
      if (!isMockMode && defaultLiveClient instanceof FetchTimeToSafetyApiClient) {
        const meta = defaultLiveClient.getPlanMetadata(planId);
        setActivePlanDigest(meta.planDigest);
        setActiveWorldStateVersion(meta.worldStateVersion);
        setActivePlanExpiresAt(meta.expiresAt);
        setActiveExecutionId(meta.executionId);
      }
    },
    [isMockMode, defaultMockClient, defaultLiveClient]
  );

  const activePlanId = activePlan?.plan_id ?? null;
  const activePlanIdRef = useRef<string | null>(activePlanId);
  const planGenerationRef = useRef<number>(0);
  useEffect(() => {
    activePlanIdRef.current = activePlanId;
  }, [activePlanId]);

  // Live SSE Subscription Lifecycle (Task 4): connects in live mode when executionId exists,
  // depends only on activeExecutionId (not activePlan object) so plan refreshes don't recreate streams,
  // deduplicates events by event_id, and triggers authoritative getPlan() refresh on resync.
  useEffect(() => {
    if (
      isMockMode ||
      !activeExecutionId ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      setStreamIntegrity("IDLE");
      setExecutionStatus(null);
      return;
    }

    let cancelled = false;
    void defaultLiveClient
      .getExecutionStatus(activeExecutionId)
      .then((statusResp) => {
        if (!cancelled) {
          setExecutionStatus(statusResp);
        }
      })
      .catch(() => {
        // Leave executionStatus optional if server hasn't retained in-memory execution record after restart.
      });

    const eventsUrl = defaultLiveClient.getExecutionEventsUrl(activeExecutionId);
    const subscriber = new ChiefSseSubscriber(eventsUrl, activeExecutionId, {
      onEvent: (evt) => {
        setLiveEvents((prev) => {
          if (prev.some((existing) => existing.event_id === evt.event_id)) {
            return prev;
          }
          return [...prev.slice(-499), evt];
        });
      },
      onIntegrityChange: setStreamIntegrity,
      onPlanInvalidated: (evt) => {
        const planIdToInvalidate = activePlanIdRef.current ?? evt.execution_id;
        void offlineStorage
          .markPlanInvalidated(
            planIdToInvalidate,
            "Invalidated by backend SSE event."
          )
          .then(async () => {
            const list = await offlineStorage.listInvalidatedPlans();
            setInvalidatedPlanIds(list.map((item) => item.plan_id));
          });
      },
      onResyncRequired: () => {
        const planIdToRefresh = activePlanIdRef.current;
        const capturedGen = planGenerationRef.current;
        if (!planIdToRefresh) return;
        void defaultLiveClient
          .getPlan(planIdToRefresh)
          .then((fresh) => {
            if (planGenerationRef.current !== capturedGen) return;
            setActivePlan(fresh);
            syncMetadataForPlan(fresh.plan_id);
          })
          .catch(() => {
            // Preserve existing error surface on resync failure.
          });
      },
    });

    subscriber.connect();
    return () => {
      cancelled = true;
      subscriber.disconnect();
    };
  }, [
    isMockMode,
    activeExecutionId,
    defaultLiveClient,
    offlineStorage,
    syncMetadataForPlan,
  ]);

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
        !isMockMode &&
        defaultLiveClient instanceof FetchTimeToSafetyApiClient
      ) {
        setBackendExecutionMode(defaultLiveClient.getLastExecutionMode());
        setLastScenarioLatencyMs(defaultLiveClient.getLastScenarioLatencyMs());
        await refreshOperationalEvents();
        await refreshServerFieldReports();
      } else {
        setLastScenarioLatencyMs(null);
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
      setError(normalizeError(err));
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [activeClient, isMockMode, defaultLiveClient, providerFilter]);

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
    if (isOnline && scenarios.length === 0 && !isLoadingCatalog) {
      void loadCatalogAndHealth();
    }
  }, [isOnline, scenarios.length, isLoadingCatalog, loadCatalogAndHealth]);

  const refreshOfflineShellStatus = useCallback(async () => {
    const status = await verifyOfflineShellReadiness();
    setOfflineShellStatus(status);
    return status;
  }, []);

  useEffect(() => {
    void refreshOfflineShellStatus();
    if (
      typeof navigator === "undefined" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }
    const handleControllerChange = () => {
      void refreshOfflineShellStatus();
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange
    );
    return () => {
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        handleControllerChange
      );
    };
  }, [refreshOfflineShellStatus]);

  useEffect(() => {
    if (activeTab === "household") {
      void refreshOfflineShellStatus();
    }
  }, [activeTab, refreshOfflineShellStatus]);

  const refreshServerFieldReports = useCallback(async () => {
    if (
      isMockMode ||
      !isOnline ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      return;
    }
    try {
      const scenarioFilter =
        activePlan?.scenario_id || selectedScenarioId || undefined;
      const resp = await defaultLiveClient.listFieldReports({
        scenarioId: scenarioFilter,
      });
      setServerFieldReports(resp.reports);
    } catch {
      // Preserve current registry on transient errors.
    }
  }, [isMockMode, isOnline, defaultLiveClient, activePlan?.scenario_id, selectedScenarioId]);

  const refreshOperationalEvents = useCallback(async () => {
    if (
      isMockMode ||
      !isOnline ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      return;
    }
    try {
      const scenarioFilter =
        activePlan?.scenario_id || selectedScenarioId || undefined;
      const resp = await defaultLiveClient.listOperationalEvents({
        scenarioId: scenarioFilter,
        limit: 100,
      });
      setOperationalEvents(resp.events);
      if (resp.stream_mode === "persisted_replay") {
        setOperationalStreamMode("persisted_replay");
      }
    } catch {
      // Preserve existing events cleanly.
    }
  }, [isMockMode, isOnline, defaultLiveClient, activePlan?.scenario_id, selectedScenarioId]);

  const cachedPlanId = cachedPlan?.plan_id ?? null;

  useEffect(() => {
    if (isMockMode || !isOnline || activePlanIdRef.current ||
        !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)) return;
    const planId = new URLSearchParams(window.location.search).get("demoPlan");
    if (!planId || !/^PLAN-CHIEF-[A-F0-9]{10}$/.test(planId)) return;

    const generation = planGenerationRef.current;
    let active = true;
    void (async () => {
      try {
        const demo = await defaultLiveClient.getDemoSession(false);
        if (!demo.enabled) return;
        const plan = await defaultLiveClient.getPlan(planId);
        const isExpired =
          typeof plan.expires_at === "string" &&
          Number.isFinite(Date.parse(plan.expires_at)) &&
          Date.parse(plan.expires_at) <= Date.now();
        if (
          !active ||
          activePlanIdRef.current ||
          planGenerationRef.current !== generation ||
          !plan.is_simulated ||
          Boolean(plan.invalidated_at) ||
          isExpired
        ) {
          if (Boolean(plan.invalidated_at) || isExpired) {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete("demoPlan");
            window.history.replaceState({}, "", cleanUrl.toString());
          }
          return;
        }
        setActivePlan(plan);
        setSelectedScenarioId(plan.scenario_id);
        setCommandSubTab("approvals");
        syncMetadataForPlan(plan.plan_id);
      } catch {
        // The regular scenario workspace remains available if the saved plan cannot be loaded.
      }
    })();
    return () => { active = false; };
  }, [isMockMode, isOnline, defaultLiveClient, syncMetadataForPlan]);

  const refreshActivePlanAuthoritative = useCallback(async () => {
    if (isMockMode || !isOnline) return;
    const capturedGen = planGenerationRef.current;
    const planId = activePlanIdRef.current;
    if (planId) {
      try {
        const fresh = await defaultLiveClient.getPlan(planId);
        if (planGenerationRef.current !== capturedGen) return;
        setActivePlan(fresh);
        syncMetadataForPlan(fresh.plan_id);
        if (fresh.invalidated_at) {
          setApprovedBriefings([]);
          await offlineStorage.markPlanInvalidated(
            fresh.plan_id,
            `Invalidated by server at ${fresh.invalidated_at}.`
          );
          const list = await offlineStorage.listInvalidatedPlans();
          setInvalidatedPlanIds(list.map((item) => item.plan_id));
        } else if (
          fresh.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
          defaultLiveClient instanceof FetchTimeToSafetyApiClient
        ) {
          try {
            const briefing = await defaultLiveClient.getApprovedBriefing(
              fresh.plan_id
            );
            if (!briefing.approved_for_publication) {
              setApprovedBriefings([]);
            }
          } catch {
            // Keep existing check clean.
          }
        }
      } catch {
        // Preserve existing state if backend is momentarily unreachable.
      }
    }
    if (cachedPlanId && cachedPlanId !== planId) {
      try {
        const freshCached = await defaultLiveClient.getPlan(cachedPlanId);
        if (!planId && planGenerationRef.current === capturedGen) {
          setActivePlan(freshCached);
          syncMetadataForPlan(freshCached.plan_id);
        }
        if (
          freshCached.invalidated_at ||
          freshCached.lifecycle_status !== "APPROVED_FOR_PUBLICATION"
        ) {
          setApprovedBriefings([]);
          await offlineStorage.markPlanInvalidated(
            cachedPlanId,
            freshCached.invalidated_at
              ? `Invalidated by server at ${freshCached.invalidated_at}.`
              : `No longer approved (${freshCached.lifecycle_status}).`
          );
          const list = await offlineStorage.listInvalidatedPlans();
          setInvalidatedPlanIds(list.map((item) => item.plan_id));
        }
      } catch {
        // Ignore transient lookup issues on stale cache IDs.
      }
    }
  }, [
    isMockMode,
    isOnline,
    cachedPlanId,
    defaultLiveClient,
    syncMetadataForPlan,
    offlineStorage,
  ]);

  useEffect(() => {
    if (
      activeTab === "household" ||
      (activeTab === "command" &&
        (commandSubTab === "approvals" || commandSubTab === "events"))
    ) {
      void refreshActivePlanAuthoritative();
    }
    if (activeTab === "field" && !isMockMode && isOnline) {
      void refreshServerFieldReports();
    }
    if (
      activeTab === "command" &&
      (commandSubTab === "events" || commandSubTab === "chief") &&
      !isMockMode &&
      isOnline
    ) {
      void refreshOperationalEvents();
    }
  }, [
    activeTab,
    commandSubTab,
    isMockMode,
    isOnline,
    refreshActivePlanAuthoritative,
    refreshServerFieldReports,
    refreshOperationalEvents,
  ]);

  // Persisted Operational Events SSE stream (/api/v1/events/stream) in live online mode (`C12` + `C15`).
  useEffect(() => {
    if (
      isMockMode ||
      !isOnline ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      setOperationalStreamMode("disconnected");
      return;
    }
    const scenarioFilter =
      activePlan?.scenario_id || selectedScenarioId || undefined;
    const url = defaultLiveClient.getOperationalEventsStreamUrl(scenarioFilter);
    const sub = new OperationalEventStreamSubscriber(url, 0, {
      onEvent: (evt) => {
        setOperationalEvents((prev) => {
          if (prev.some((item) => item.event_id === evt.event_id)) {
            return prev;
          }
          return [...prev, evt].sort((a, b) => a.seq - b.seq).slice(-200);
        });
      },
      onInvalidationDetected: () => {
        void refreshActivePlanAuthoritative();
        void refreshServerFieldReports();
      },
      onStreamModeChange: setOperationalStreamMode,
    });
    sub.connect();
    return () => {
      sub.disconnect();
    };
  }, [
    isMockMode,
    isOnline,
    activePlan?.scenario_id,
    selectedScenarioId,
    defaultLiveClient,
    refreshActivePlanAuthoritative,
    refreshServerFieldReports,
  ]);

  const handleSyncReports = useCallback(async () => {
    if (!isOnline || isSyncInFlightRef.current) return;
    isSyncInFlightRef.current = true;
    setIsSyncingReports(true);
    try {
      const current = await offlineStorage.listReports();
      if (
        isMockMode ||
        !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
      ) {
        for (const rep of current) {
          if (rep.sync_status === "SYNCED") continue;
          await offlineStorage.updateReport({
            ...rep,
            sync_status: "QUEUED",
            last_attempt_at: new Date().toISOString(),
            conflict_reason:
              "Mock mode active; switch to integrated /api/v1 backend to sync.",
          });
        }
        setQueuedReports(await offlineStorage.listReports());
        return;
      }

      const fallbackScenarioId =
        activePlan?.scenario_id ||
        selectedScenarioId ||
        "coastal-cyclone-hist-01";
      for (const rep of current) {
        if (rep.sync_status === "SYNCED") continue;
        const backendType = mapCategoryToBackendReportType(rep.category);
        if (!backendType) {
          await offlineStorage.updateReport({
            ...rep,
            sync_status: "QUEUED",
            last_attempt_at: new Date().toISOString(),
            conflict_reason: `Category ${rep.category} is not supported on /api/v1/field-reports; kept in local queue.`,
          });
          continue;
        }
        try {
          const resp = await defaultLiveClient.submitFieldReport({
            client_submission_id: rep.client_submission_id,
            scenario_id: rep.scenario_id || fallbackScenarioId,
            report_type: backendType,
            target_id: rep.target_id,
            summary: rep.summary,
            submitted_by: rep.submitted_by || "field-responder",
          });
          await offlineStorage.updateReport({
            ...rep,
            server_report_id: resp.report.report_id,
            verification_state: resp.report.verification_status,
            verified_by: resp.report.verified_by,
            verified_at: resp.report.verified_at,
            verification_notes: resp.report.verification_notes,
            sync_status: "SYNCED",
            last_attempt_at: new Date().toISOString(),
            conflict_reason: null,
          });
        } catch (err: unknown) {
          await offlineStorage.updateReport({
            ...rep,
            sync_status: "FAILED",
            last_attempt_at: new Date().toISOString(),
            conflict_reason: normalizeError(err).message,
          });
        }
      }
      setQueuedReports(await offlineStorage.listReports());
      await refreshServerFieldReports();
      await refreshOperationalEvents();
    } finally {
      isSyncInFlightRef.current = false;
      setIsSyncingReports(false);
    }
  }, [
    isOnline,
    isMockMode,
    defaultLiveClient,
    offlineStorage,
    activePlan?.scenario_id,
    selectedScenarioId,
    refreshServerFieldReports,
    refreshOperationalEvents,
  ]);

  useEffect(() => {
    if (
      !isMockMode &&
      isOnline &&
      queuedReports.some(
        (r) =>
          (r.sync_status === "QUEUED" || r.sync_status === "FAILED") &&
          mapCategoryToBackendReportType(r.category) !== null
      )
    ) {
      void handleSyncReports();
    }
  }, [isMockMode, isOnline, queuedReports, handleSyncReports]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      setIsOnline(true);
      void refreshActivePlanAuthoritative();
      void refreshOfflineShellStatus();
      void handleSyncReports();
      void refreshOperationalEvents();
    };
    const handleOffline = () => setIsOnline(false);
    const handleFocus = () => {
      void refreshActivePlanAuthoritative();
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
    };
  }, [
    refreshActivePlanAuthoritative,
    refreshOfflineShellStatus,
    handleSyncReports,
    refreshOperationalEvents,
  ]);

  const handleToggleBlockedSegment = (segmentId: string) => {
    setBlockedSegments((prev) =>
      prev.includes(segmentId)
        ? prev.filter((item) => item !== segmentId)
        : [...prev, segmentId]
    );
  };

  const handleChangeSegmentClosureTime = (
    segmentId: string,
    closureMinutes: number | null
  ) => {
    setSegmentClosureTimes((prev) => {
      const next = { ...prev };
      if (
        closureMinutes === null ||
        !Number.isFinite(closureMinutes) ||
        closureMinutes < 0
      ) {
        delete next[segmentId];
      } else {
        next[segmentId] = closureMinutes;
      }
      return next;
    });
  };

  const handleLaunchScenario = async (request: ScenarioRunRequest) => {
    const launchGeneration = ++planGenerationRef.current;
    const baselineForCompare =
      activePlan &&
      activePlan.scenario_id === request.scenario_id &&
      !activePlan.invalidated_at
        ? activePlan
        : previousPlan && previousPlan.scenario_id === request.scenario_id
          ? previousPlan
          : null;
    setIsRunningScenario(true);
    setError(null);
    setApprovalError(null);
    setActiveExecutionId(null);
    setLiveEvents([]);
    setApprovedBriefings([]);
    try {
      const plan = await activeClient.runScenario(request);
      if (planGenerationRef.current !== launchGeneration) return;
      setPreviousPlan(
        baselineForCompare && baselineForCompare.plan_id !== plan.plan_id
          ? baselineForCompare
          : null
      );
      setActivePlan(plan);
      syncMetadataForPlan(plan.plan_id);
      if (
        !isMockMode &&
        defaultLiveClient instanceof FetchTimeToSafetyApiClient
      ) {
        setBackendExecutionMode(defaultLiveClient.getLastExecutionMode());
        setLastScenarioLatencyMs(defaultLiveClient.getLastScenarioLatencyMs());
        await refreshOperationalEvents();
        await refreshServerFieldReports();
      } else {
        setLastScenarioLatencyMs(null);
      }
    } catch (err: unknown) {
      setError(normalizeError(err));
    } finally {
      setIsRunningScenario(false);
    }
  };

  const handleSubmitApproval = async (
    planId: string,
    payload: OfficialApprovalRequest | null,
    officialToken: string,
    expectedPlanDigest?: string,
    demoAction?: { review: DemoApprovalReview; csrf: string }
  ) => {
    setIsSubmittingApproval(true);
    setApprovalError(null);
    const parsedWsVersion =
      activeWorldStateVersion && /^\d+$/.test(activeWorldStateVersion)
        ? Number.parseInt(activeWorldStateVersion, 10)
        : activePlan?.world_state_version ?? null;
    const enrichedPayload: OfficialApprovalRequest | null = payload ? {
      ...payload,
      ...(parsedWsVersion !== null
        ? { expected_world_state_version: parsedWsVersion }
        : {}),
      ...(activePlan?.plan_revision !== undefined
        ? { expected_plan_revision: activePlan.plan_revision }
        : {}),
    } : null;
    try {
      if (demoAction && !isMockMode && defaultLiveClient instanceof FetchTimeToSafetyApiClient) {
        await defaultLiveClient.approveDemoPlan(planId, demoAction.review, demoAction.csrf);
      } else if (enrichedPayload) {
        await activeClient.submitOfficialApproval(planId, enrichedPayload, {
          officialToken,
          expectedPlanDigest,
        });
      }
    } catch (err: unknown) {
      setApprovalError(normalizeError(err));
    } finally {
      try {
        const refreshed = await activeClient.getPlan(planId);
        setActivePlan(refreshed);
        syncMetadataForPlan(planId);
        if (
          refreshed.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
          !isMockMode &&
          activeClient instanceof FetchTimeToSafetyApiClient
        ) {
          try {
            const briefing = await activeClient.getApprovedBriefing(planId);
            if (
              briefing.approved_for_publication &&
              briefing.briefing_label === "APPROVED_FOR_PUBLICATION"
            ) {
              setApprovedBriefings([
                {
                  artifact_id: `BRIEF-${briefing.plan_id}-REV${briefing.plan_revision}`,
                  plan_id: briefing.plan_id,
                  plan_revision:
                    refreshed.official_approval?.plan_digest ??
                    String(briefing.plan_revision),
                  world_state_version: String(briefing.world_state_version),
                  language: "en",
                  language_label: "English (Verified Backend Briefing)",
                  approval_id:
                    refreshed.official_approval?.approval_id ?? "VERIFIED",
                  approved_by_role:
                    refreshed.official_approval?.official_role ??
                    "Authorized Official",
                  expires_at:
                    refreshed.expires_at ??
                    new Date(Date.now() + 30 * 60_000).toISOString(),
                  headline: `Approved Official Briefing (${briefing.plan_id})`,
                  body: briefing.executive_briefing,
                  audio_url: null,
                },
              ]);
            }
          } catch {
            // Briefing stays withheld unless backend explicitly verifies publication readiness.
          }
        }
        if (!isMockMode && defaultLiveClient instanceof FetchTimeToSafetyApiClient) {
          await refreshOperationalEvents();
        }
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
      !activePlan.safety_verification.passed ||
      !activePlan.official_approval ||
      Boolean(activePlan.invalidated_at) ||
      invalidatedPlanIds.includes(activePlan.plan_id) ||
      !activeWorldStateVersion ||
      !activePlanExpiresAt
    ) {
      return;
    }
    const nowIso = new Date().toISOString();
    const sealedPlan = await offlineStorage.saveApprovedPlan({
      plan_id: activePlan.plan_id,
      plan_revision: activePlan.official_approval.plan_digest,
      world_state_version: activeWorldStateVersion,
      last_synced_at: nowIso,
      expires_at: activePlanExpiresAt,
      approval_status: activePlan.lifecycle_status,
      source_classification: activePlan.data_provenance,
      is_simulated: activePlan.is_simulated,
      payload: activePlan,
    });

    for (const zone of activePlan.zone_tts_results) {
      const zoneMeta = activeDataset?.zones.find(
        (z) => z.zone_id === zone.zone_id
      );
      const scenarioZoneMeta = getScenarioTopology(
        activePlan.scenario_id
      )?.zones.find((z) => z.zone_id === zone.zone_id);
      const zoneAllocatedShelters = activePlan.shelter_allocations.filter(
        (s) => s.zone_id === zone.zone_id && s.assigned_population > 0
      );
      const zoneAllocatedShelterIds = new Set(
        zoneAllocatedShelters.map((s) => s.shelter_id)
      );
      await offlineStorage.saveVillagePack({
        pack_id: `PACK-${zone.zone_id}`,
        zone_id: zone.zone_id,
        village_name:
          zoneMeta?.village_name ?? scenarioZoneMeta?.name ?? zone.zone_id,
        pack_version: "3.0.0-offline",
        bound_plan_id: activePlan.plan_id,
        bound_plan_revision: activePlan.official_approval.plan_digest,
        bound_world_state_version: activeWorldStateVersion,
        last_synced_at: nowIso,
        expires_at: activePlanExpiresAt,
        public_shelters: zoneAllocatedShelters.map((s) => ({
          shelter_id: s.shelter_id,
          name: s.shelter_id,
          has_medical: false,
        })),
        public_route_summaries:
          zone.evacuation_feasible === false || zone.recommended_route_id === null
            ? []
            : zoneAllocatedShelters.length > 1
              ? activePlan.route_assessments
                .filter(
                  (r) =>
                    r.zone_id === zone.zone_id &&
                    r.is_available &&
                    r.blocked_segments.length === 0 &&
                    zoneAllocatedShelterIds.has(r.destination_shelter_id)
                )
                .map(
                  (r) =>
                    `${r.route_id} -> ${r.destination_shelter_id} (${r.estimated_transit_minutes}m)`
                )
              : activePlan.route_assessments
                .filter(
                  (r) =>
                    r.zone_id === zone.zone_id &&
                    r.route_id === zone.recommended_route_id &&
                    r.is_available &&
                    r.blocked_segments.length === 0
                )
                .map(
                  (r) =>
                    `${r.route_id} -> ${r.destination_shelter_id} (${r.estimated_transit_minutes}m)`
                ),
      });
    }

    const packs = await offlineStorage.listVillagePacks();
    setCachedPlan(sealedPlan);
    setVillagePacks(packs);
    await refreshOfflineShellStatus();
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
      scenario_id:
        draft.scenario_id ||
        activePlan?.scenario_id ||
        selectedScenarioId ||
        undefined,
      verification_state: "PENDING_VERIFICATION",
      sync_status: "QUEUED",
      created_at: new Date().toISOString(),
      last_attempt_at: null,
      conflict_reason: null,
    };
    await offlineStorage.enqueueReport(record);
    setQueuedReports(await offlineStorage.listReports());
    if (!isMockMode && isOnline) {
      void handleSyncReports();
    }
  };

  const handleAuthenticateOfficial = async (token: string) => {
    if (
      isMockMode ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      return;
    }
    setVerifyFieldReportError(null);
    try {
      const session = await defaultLiveClient.getAuthSession(token);
      setOfficialAuthSession(session);
      if (!session.authenticated) {
        setVerifyFieldReportError({
          code: "UNAUTHORIZED_OFFICIAL",
          message: "Invalid official credential token.",
        });
      }
    } catch (err: unknown) {
      setVerifyFieldReportError(normalizeError(err));
    }
  };

  const handleVerifyServerReport = async (
    reportId: string,
    decision: "VERIFIED" | "REJECTED",
    notes: string,
    officialToken: string
  ) => {
    if (
      isMockMode ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      return;
    }
    setVerifyingReportId(reportId);
    setVerifyFieldReportError(null);
    try {
      const resp = await defaultLiveClient.verifyFieldReport(
        reportId,
        { decision, notes },
        { officialToken }
      );
      const localReports = await offlineStorage.listReports();
      const matchingLocal = localReports.find(
        (r) =>
          r.server_report_id === reportId ||
          r.client_submission_id === resp.report.client_submission_id
      );
      if (matchingLocal) {
        await offlineStorage.updateReport({
          ...matchingLocal,
          server_report_id: resp.report.report_id,
          verification_state: resp.report.verification_status,
          verified_by: resp.report.verified_by,
          verified_at: resp.report.verified_at,
          verification_notes: resp.report.verification_notes,
        });
        setQueuedReports(await offlineStorage.listReports());
      }
      await refreshServerFieldReports();
      await refreshOperationalEvents();
      if (decision === "VERIFIED" && resp.report.report_type === "ROAD_CLOSURE") {
        await refreshActivePlanAuthoritative();
      }
    } catch (err: unknown) {
      setVerifyFieldReportError(normalizeError(err));
    } finally {
      setVerifyingReportId(null);
    }
  };

  const handleAdvanceWorldState = async (
    scenarioId: string,
    blockedSegmentId: string,
    officialToken: string
  ) => {
    if (
      isMockMode ||
      !(defaultLiveClient instanceof FetchTimeToSafetyApiClient)
    ) {
      return;
    }
    setApprovalError(null);
    try {
      await defaultLiveClient.advanceWorldState(
        scenarioId,
        { newly_blocked_segments: [blockedSegmentId] },
        { officialToken }
      );
      await refreshActivePlanAuthoritative();
      await refreshOperationalEvents();
    } catch (err: unknown) {
      setApprovalError(normalizeError(err));
    }
  };

  const isFullBleedCommandView =
    activeTab === "command" && commandSubTab === "overview";

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      commandSubTab={commandSubTab}
      onSelectCommandSubTab={setCommandSubTab}
      dataSourceMode={dataSourceMode}
      backendExecutionMode={backendExecutionMode}
      onChangeDataSourceMode={(mode) => {
        setDataSourceMode(mode);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(STORAGE_MODE_KEY, mode);
          } catch {
            // Ignore storage access errors.
          }
        }
        setActivePlan(null);
        setActivePlanDigest(null);
        setActiveWorldStateVersion(null);
        setActivePlanExpiresAt(null);
        setActiveExecutionId(null);
        setLiveEvents([]);
        setOperationalEvents([]);
        setOperationalStreamMode("disconnected");
        setServerFieldReports([]);
        setOfficialAuthSession(null);
        setVerifyFieldReportError(null);
        setLastScenarioLatencyMs(null);
        setExecutionStatus(null);
        setApprovedBriefings([]);
        setBlockedSegments(mode === "mock" ? ["SEG-BRIDGE-SOUTH"] : []);
        setSegmentClosureTimes({});
        setPreviousPlan(null);
        setApprovalError(null);
      }}
      health={health}
      scenarios={scenarios}
      selectedScenarioId={selectedScenarioId}
      onSelectScenarioId={setSelectedScenarioId}
      activePlan={activePlan}
      isOnline={isOnline}
      fullBleedMain={isFullBleedCommandView}
      activeProvenance={activePlan?.data_provenance}
      isSimulated={activePlan?.is_simulated ?? true}
      simulationNotice={
        activePlan?.simulation_notice ?? health?.simulation_notice
      }
    >
      {activeTab === "command" ? (
        commandSubTab === "overview" ? (
          <CommandCentreWorkspace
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
            segmentClosureTimes={segmentClosureTimes}
            onChangeSegmentClosureTime={handleChangeSegmentClosureTime}
            onApplyDemoPreset={(preset) => {
              setSelectedScenarioId(preset.scenarioId);
              setSeverityMultiplier(preset.severityMultiplier);
              if (preset.safetyBufferMinutes !== undefined) {
                setSafetyBufferMinutes(preset.safetyBufferMinutes);
              }
              setBlockedSegments(preset.blockedSegments);
              setSegmentClosureTimes(preset.segmentClosureTimes ?? {});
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
            activePlan={activePlan}
            previousPlan={previousPlan}
            executionStatus={executionStatus}
            operationalEvents={operationalEvents}
            activeExecutionId={activeExecutionId}
            dataset={activeDataset}
            isMockMode={isMockMode}
            isOnline={isOnline}
            offlineShellStatus={offlineShellStatus}
            hasValidCachedPlan={
              cachedPlan !== null &&
              !invalidatedPlanIds.includes(cachedPlan.plan_id) &&
              !isRecordExpired(cachedPlan.expires_at, now)
            }
            onEnqueueReport={(rep) => {
              void handleEnqueueReport(rep);
            }}
          />
        ) : (
        <div className="tts-stack">

          {commandSubTab === "map" ? (
            <OperationalMap
              dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
              activePlan={activePlan}
              scheduledClosures={segmentClosureTimes}
              scenarios={scenarios}
              selectedScenarioId={selectedScenarioId}
              onSelectScenarioId={setSelectedScenarioId}
              isMockMode={isMockMode}
            />
          ) : null}

          {commandSubTab === "chief" ? (
            <ChiefConsole
              activePlan={activePlan}
              liveEvents={liveEvents}
              operationalEvents={operationalEvents}
              executionStatus={executionStatus}
              activeExecutionId={activeExecutionId}
              streamIntegrity={streamIntegrity}
              isMockMode={isMockMode}
            />
          ) : null}

          {commandSubTab === "evacuation" ? (
            <EvacuationView
              dataset={activeDataset}
              activePlan={activePlan}
              previousPlan={previousPlan}
              isPlanExpired={isPlanExpired}
              isMockMode={isMockMode}
              scheduledClosures={segmentClosureTimes}
              isRunningScenario={isRunningScenario}
              onRecalculatePlan={() => {
                void handleLaunchScenario({
                  scenario_id: activePlan?.scenario_id ?? selectedScenarioId,
                  provider_type:
                    scenarios.find(
                      (s) =>
                        s.scenario_id ===
                        (activePlan?.scenario_id ?? selectedScenarioId)
                    )?.provider_type ??
                    (isMockMode ? "synthetic_simulation" : "historical_replay"),
                  requested_by: "ui-evacuation-recalculate",
                  severity_multiplier: severityMultiplier,
                  blocked_road_segment_ids: blockedSegments,
                  segment_closure_times:
                    Object.keys(segmentClosureTimes).length > 0
                      ? segmentClosureTimes
                      : undefined,
                  safety_buffer_minutes: safetyBufferMinutes,
                });
              }}
            />
          ) : null}

          {commandSubTab === "shelters" ? (
            <SheltersLivestockView
              dataset={activeDataset}
              activePlan={activePlan}
              isMockMode={isMockMode}
              isRunningScenario={isRunningScenario}
              onRecalculatePlan={() => {
                void handleLaunchScenario({
                  scenario_id: activePlan?.scenario_id ?? selectedScenarioId,
                  provider_type:
                    scenarios.find(
                      (s) =>
                        s.scenario_id ===
                        (activePlan?.scenario_id ?? selectedScenarioId)
                    )?.provider_type ??
                    (isMockMode ? "synthetic_simulation" : "historical_replay"),
                  requested_by: "ui-shelters-recalculate",
                  severity_multiplier: severityMultiplier,
                  blocked_road_segment_ids: blockedSegments,
                  segment_closure_times:
                    Object.keys(segmentClosureTimes).length > 0
                      ? segmentClosureTimes
                      : undefined,
                  safety_buffer_minutes: safetyBufferMinutes,
                });
              }}
            />
          ) : null}

          {commandSubTab === "approvals" ? (
            <SafetyAndApprovalCentre
              activePlan={activePlan}
              planDigest={activePlanDigest}
              worldStateVersion={activeWorldStateVersion}
              planExpiresAt={activePlanExpiresAt}
              isMockMode={isMockMode}
              isInvalidated={
                activePlan !== null &&
                (Boolean(activePlan.invalidated_at) ||
                  invalidatedPlanIds.includes(activePlan.plan_id))
              }
              isPlanExpired={isPlanExpired}
              isSubmitting={isSubmittingApproval}
              error={approvalError}
              officialAuthSession={officialAuthSession}
              onAuthenticateOfficial={handleAuthenticateOfficial}
              demoClient={defaultLiveClient instanceof FetchTimeToSafetyApiClient ? defaultLiveClient : undefined}
              onApproveDemo={(planId, review, csrf) => {
                void handleSubmitApproval(planId, null, "", undefined, { review, csrf });
              }}
              operationalEvents={operationalEvents}
              approvedCommunicationsCount={approvedBriefings.length}
              onReviewFullPlan={() => setCommandSubTab("evacuation")}
              onViewApprovedBriefing={() => setCommandSubTab("events")}
              onAdvanceWorldState={handleAdvanceWorldState}
              onSubmitApproval={(planId, payload, token, digest) => {
                void handleSubmitApproval(planId, payload, token, digest);
              }}
            />
          ) : null}

          {commandSubTab === "events" ? (
            <EventsCommsAnalyticsView
              dataset={activeDataset}
              activePlan={activePlan}
              approvedCommunications={approvedBriefings}
              operationalEvents={operationalEvents}
              operationalStreamMode={operationalStreamMode}
              lastScenarioLatencyMs={lastScenarioLatencyMs}
              onRefreshOperationalEvents={() => {
                void refreshOperationalEvents();
              }}
              isMockMode={isMockMode}
            />
          ) : null}

          {commandSubTab === "analytics" ? (
            <ImpactAnalyticsView
              activePlan={activePlan}
              selectedScenarioId={selectedScenarioId}
              lastScenarioLatencyMs={lastScenarioLatencyMs}
            />
          ) : null}
        </div>
        )
      ) : null}

      {activeTab === "household" ? (
        <HouseholdPortal
          activePlan={activePlan}
          livePlanRevision={activePlanDigest}
          liveWorldStateVersion={activeWorldStateVersion}
          livePlanExpiresAt={activePlanExpiresAt}
          cachedPlan={cachedPlan}
          villagePacks={villagePacks}
          approvedCommunications={approvedBriefings}
          queuedReports={queuedReports}
          invalidatedPlanIds={invalidatedPlanIds}
          latestWorldStateVersion={activeWorldStateVersion}
          offlineShellStatus={offlineShellStatus}
          dataset={activeDataset}
          isMockMode={isMockMode}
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
          dataset={activeDataset}
          reports={queuedReports}
          serverReports={serverFieldReports}
          activeScenarioId={activePlan?.scenario_id ?? selectedScenarioId}
          isMockMode={isMockMode}
          isOnline={isOnline}
          isSyncing={isSyncingReports}
          officialAuthSession={officialAuthSession}
          verifyingReportId={verifyingReportId}
          verifyError={verifyFieldReportError}
          onAuthenticateOfficial={handleAuthenticateOfficial}
          onRefreshServerReports={() => {
            void refreshServerFieldReports();
          }}
          onVerifyServerReport={handleVerifyServerReport}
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
