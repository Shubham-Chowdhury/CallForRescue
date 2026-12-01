import type {
  ApprovedBriefingResponse,
  AuthSessionResponse,
  ErrorResponse,
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  FieldReportListResponse,
  FieldReportSubmissionRequest,
  FieldReportSubmissionResponse,
  FieldReportVerificationRequest,
  FieldReportVerificationResponse,
  HealthResponse,
  OfficialApprovalRequest,
  OfficialApprovalResponse,
  OperationalEventListResponse,
  ProviderType,
  SafetyVerificationReport,
  ScenarioCatalogResponse,
  ScenarioRunRequest,
  WorldStateAdvanceResponse,
} from "../types/contracts";
import type {
  ApprovalRequestOptions,
  TimeToSafetyApiClient,
} from "./apiClient";

export type BackendExecutionMode =
  | "unknown"
  | "fixture_backed"
  | "chief_deterministic_fallback"
  | "chief_orchestrated"
  | `chief_llm:${string}`;

export function isKnownExecutionMode(
  value: string | null
): value is Exclude<BackendExecutionMode, "unknown"> {
  if (!value) return false;
  return (
    value === "fixture_backed" ||
    value === "chief_deterministic_fallback" ||
    value === "chief_orchestrated" ||
    value.startsWith("chief_llm:")
  );
}

export interface PlanServerMetadata {
  planDigest: string | null;
  worldStateVersion: string | null;
  expiresAt: string | null;
  executionId: string | null;
}

export class TimeToSafetyApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, string>;
  readonly requestId?: string;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: Record<string, string>;
    requestId?: string;
  }) {
    super(options.message);
    this.name = "TimeToSafetyApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? {};
    this.requestId = options.requestId;
  }
}

export interface HttpApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  defaultTimeoutMs?: number;
}

const DEFAULT_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000/api/v1";

function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<ErrorResponse>;
  return (
    typeof candidate.error === "object" &&
    candidate.error !== null &&
    typeof candidate.error.code === "string" &&
    typeof candidate.error.message === "string"
  );
}

/**
 * Concrete HTTP/REST implementation of `TimeToSafetyApiClient` targeting `/api/v1`.
 * Aligned with `integrate/phase-a4`:
 * - Canonical `X-TTS-Execution-Id` (with `X-Execution-Id` fallback)
 * - Full `X-TTS-Execution-Mode` support (`fixture_backed`, `chief_deterministic_fallback`, `chief_llm:*`)
 * - Never retains stale metadata across authoritative refreshes
 */
export interface DemoOfficialSession {
  enabled: boolean;
  pairing_code?: string | null;
  official?: { official_id: string; official_name: string; official_role: string; can_approve: boolean };
  csrf?: string;
  rationale?: string;
}

export interface DemoApprovalReview {
  plan_digest: string;
  plan_revision: number;
  world_state_version: number;
  unresolved_population: number;
  reviewed_simulation: true;
}

export interface DemoVoiceDispatch {
  dispatch_id: string;
  transport_status: string;
  acknowledgement_status: string;
  provider_sid: string | null;
  provider_error: string | null;
}

export interface DemoVoiceReadiness {
  eligible: boolean;
  reason: string;
  recipient?: { phone_masked: string; zone_id: string; preferred_language: string };
  message?: string;
  message_hash?: string;
  dispatch?: DemoVoiceDispatch;
}

export class FetchTimeToSafetyApiClient implements TimeToSafetyApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultTimeoutMs: number;
  private readonly planMetadata = new Map<string, PlanServerMetadata>();
  private lastExecutionMode: BackendExecutionMode = "unknown";
  private lastScenarioRunLatencyMs: number | null = null;

  constructor(options: HttpApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 15000;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getExecutionEventsUrl(executionId: string): string {
    return `${this.baseUrl}/executions/${encodeURIComponent(executionId)}/events`;
  }

  getOperationalEventsStreamUrl(scenarioId?: string): string {
    const query = scenarioId
      ? `?scenario_id=${encodeURIComponent(scenarioId)}`
      : "";
    return `${this.baseUrl}/events/stream${query}`;
  }

  getLastExecutionMode(): BackendExecutionMode {
    return this.lastExecutionMode;
  }

  getLastScenarioLatencyMs(): number | null {
    return this.lastScenarioRunLatencyMs;
  }

  getPlanMetadata(planId: string): PlanServerMetadata {
    return (
      this.planMetadata.get(planId) ?? {
        planDigest: null,
        worldStateVersion: null,
        expiresAt: null,
        executionId: null,
      }
    );
  }

  getDemoSession(withCookie = true): Promise<DemoOfficialSession> {
    return this.request("/demo/session", {
      credentials: withCookie ? "include" : "omit", cache: "no-store",
    });
  }

  startDemoPairing(): Promise<DemoOfficialSession> {
    return this.request("/demo/session", { method: "POST", credentials: "include" });
  }

  approveDemoPlan(planId: string, review: DemoApprovalReview, csrf: string): Promise<OfficialApprovalResponse> {
    return this.request(`/demo/plans/${encodeURIComponent(planId)}/approval`, {
      method: "POST", credentials: "include", headers: { "X-Demo-CSRF": csrf },
      body: JSON.stringify(review),
    });
  }

  getDemoVoice(planId: string): Promise<DemoVoiceReadiness> {
    return this.request(`/demo/plans/${encodeURIComponent(planId)}/voice`, {
      credentials: "include", cache: "no-store",
    });
  }

  sendDemoVoice(
    planId: string, planRevision: number, worldStateVersion: number, messageHash: string, csrf: string,
  ): Promise<{ dispatch: DemoVoiceDispatch }> {
    return this.request(`/demo/plans/${encodeURIComponent(planId)}/voice`, {
      method: "POST", credentials: "include", headers: { "X-Demo-CSRF": csrf },
      body: JSON.stringify({
        plan_revision: planRevision, world_state_version: worldStateVersion, message_hash: messageHash,
      }),
    });
  }

  getCachedPlanDigest(planId: string): string | undefined {
    return this.planMetadata.get(planId)?.planDigest ?? undefined;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    externalSignal?: AbortSignal,
    planIdForMeta?: string,
    refreshMetadata = false
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.defaultTimeoutMs);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: "application/json",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...init.headers,
        },
      });

      const execModeHeader = response.headers.get("X-TTS-Execution-Mode");
      if (isKnownExecutionMode(execModeHeader)) {
        this.lastExecutionMode = execModeHeader;
      }

      const text = await response.text();
      const parsed: unknown = text ? JSON.parse(text) : null;

      if (!response.ok) {
        if (isErrorResponse(parsed)) {
          throw new TimeToSafetyApiError({
            status: response.status,
            code: parsed.error.code,
            message: parsed.error.message,
            details: parsed.error.details,
            requestId: parsed.request_id,
          });
        }
        const detailMessage =
          parsed &&
          typeof parsed === "object" &&
          "detail" in parsed &&
          typeof (parsed as { detail?: unknown }).detail === "string"
            ? (parsed as { detail: string }).detail
            : null;
        throw new TimeToSafetyApiError({
          status: response.status,
          code: `HTTP_${response.status}`,
          message: detailMessage ?? (response.statusText || "API request failed."),
        });
      }

      if (parsed && typeof parsed === "object") {
        const body = parsed as Partial<EvacuationPlanResponse>;
        if (
          !execModeHeader &&
          typeof body.execution_mode === "string" &&
          isKnownExecutionMode(body.execution_mode)
        ) {
          this.lastExecutionMode = body.execution_mode;
        }
        const resolvedId = planIdForMeta ?? body.plan_id;
        if (resolvedId) {
          const prev = refreshMetadata
            ? {
                planDigest: null,
                worldStateVersion: null,
                expiresAt: null,
                executionId: null,
              }
            : this.getPlanMetadata(resolvedId);

          const executionIdHeader =
            response.headers.get("X-TTS-Execution-Id") ??
            response.headers.get("X-Execution-Id");
          const bodyWorldStateVersion =
            typeof body.world_state_version === "number"
              ? String(body.world_state_version)
              : null;
          const bodyExpiresAt =
            typeof body.expires_at === "string" ? body.expires_at : null;
          const bodyExecutionId =
            typeof body.execution_id === "string" ? body.execution_id : null;
          const bodyApprovalDigest =
            body.official_approval &&
            typeof body.official_approval.plan_digest === "string"
              ? body.official_approval.plan_digest
              : null;

          this.planMetadata.set(resolvedId, {
            planDigest:
              bodyApprovalDigest ??
              response.headers.get("X-Plan-Digest") ??
              prev.planDigest,
            worldStateVersion:
              response.headers.get("X-World-State-Version") ??
              bodyWorldStateVersion ??
              prev.worldStateVersion,
            expiresAt:
              response.headers.get("X-Plan-Expires-At") ??
              bodyExpiresAt ??
              prev.expiresAt,
            executionId:
              executionIdHeader ?? bodyExecutionId ?? prev.executionId,
          });
        }
      }

      return parsed as T;
    } catch (error: unknown) {
      if (error instanceof TimeToSafetyApiError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        throw new TimeToSafetyApiError({
          status: 408,
          code: "REQUEST_ABORTED",
          message: "Request timed out or was cancelled.",
        });
      }
      throw new TimeToSafetyApiError({
        status: 0,
        code: "NETWORK_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Unable to reach Time-to-Safety API.",
      });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }

  getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request<HealthResponse>("/health", { method: "GET" }, signal);
  }

  listScenarios(
    providerType?: ProviderType,
    signal?: AbortSignal
  ): Promise<ScenarioCatalogResponse> {
    const query = providerType
      ? `?provider_type=${encodeURIComponent(providerType)}`
      : "";
    return this.request<ScenarioCatalogResponse>(
      `/scenarios${query}`,
      { method: "GET" },
      signal
    );
  }

  async runScenario(
    payload: ScenarioRunRequest,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse> {
    const startedAt =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const result = await this.request<EvacuationPlanResponse>(
      "/scenarios/run",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      signal,
      undefined,
      true
    );
    const finishedAt =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    this.lastScenarioRunLatencyMs = Number(
      Math.max(0, finishedAt - startedAt).toFixed(1)
    );
    return result;
  }

  getPlan(
    planId: string,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse> {
    return this.request<EvacuationPlanResponse>(
      `/plans/${encodeURIComponent(planId)}`,
      { method: "GET" },
      signal,
      planId,
      true
    );
  }

  getSafetyReport(
    planId: string,
    signal?: AbortSignal
  ): Promise<SafetyVerificationReport> {
    return this.request<SafetyVerificationReport>(
      `/plans/${encodeURIComponent(planId)}/safety`,
      { method: "GET" },
      signal
    );
  }

  submitOfficialApproval(
    planId: string,
    payload: OfficialApprovalRequest,
    options: ApprovalRequestOptions = {}
  ): Promise<OfficialApprovalResponse> {
    const headers: Record<string, string> = {};
    if (options.officialToken) {
      headers["X-Official-Token"] = options.officialToken;
    }
    const digest =
      options.expectedPlanDigest ?? this.getCachedPlanDigest(planId);
    if (digest) {
      headers["If-Match"] = digest;
    }

    return this.request<OfficialApprovalResponse>(
      `/plans/${encodeURIComponent(planId)}/approval`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      },
      options.signal,
      planId
    );
  }

  getApprovedBriefing(
    planId: string,
    signal?: AbortSignal
  ): Promise<ApprovedBriefingResponse> {
    return this.request<ApprovedBriefingResponse>(
      `/plans/${encodeURIComponent(planId)}/briefing`,
      { method: "GET" },
      signal
    );
  }

  getAuthSession(
    officialToken?: string,
    signal?: AbortSignal
  ): Promise<AuthSessionResponse> {
    const headers: Record<string, string> = {};
    if (officialToken) {
      headers["X-Official-Token"] = officialToken;
    }
    return this.request<AuthSessionResponse>(
      "/auth/session",
      { method: "GET", headers },
      signal
    );
  }

  submitFieldReport(
    payload: FieldReportSubmissionRequest,
    signal?: AbortSignal
  ): Promise<FieldReportSubmissionResponse> {
    return this.request<FieldReportSubmissionResponse>(
      "/field-reports",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      signal
    );
  }

  listFieldReports(
    options: {
      scenarioId?: string;
      reportType?: string;
      signal?: AbortSignal;
    } = {}
  ): Promise<FieldReportListResponse> {
    const params = new URLSearchParams();
    if (options.scenarioId) {
      params.set("scenario_id", options.scenarioId);
    }
    if (options.reportType) {
      params.set("report_type", options.reportType);
    }
    const qs = params.toString();
    return this.request<FieldReportListResponse>(
      `/field-reports${qs ? `?${qs}` : ""}`,
      { method: "GET" },
      options.signal
    );
  }

  verifyFieldReport(
    reportId: string,
    payload: FieldReportVerificationRequest,
    options: { officialToken: string; signal?: AbortSignal }
  ): Promise<FieldReportVerificationResponse> {
    return this.request<FieldReportVerificationResponse>(
      `/field-reports/${encodeURIComponent(reportId)}/verify`,
      {
        method: "POST",
        headers: {
          "X-Official-Token": options.officialToken,
        },
        body: JSON.stringify(payload),
      },
      options.signal
    );
  }

  listOperationalEvents(
    options: {
      scenarioId?: string;
      afterSeq?: number;
      limit?: number;
      signal?: AbortSignal;
    } = {}
  ): Promise<OperationalEventListResponse> {
    const params = new URLSearchParams();
    if (options.scenarioId) {
      params.set("scenario_id", options.scenarioId);
    }
    if (options.afterSeq !== undefined) {
      params.set("after_seq", String(options.afterSeq));
    }
    if (options.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    const qs = params.toString();
    return this.request<OperationalEventListResponse>(
      `/events${qs ? `?${qs}` : ""}`,
      { method: "GET" },
      options.signal
    );
  }

  advanceWorldState(
    scenarioId: string,
    payload: Record<string, unknown>,
    options: { officialToken: string; signal?: AbortSignal }
  ): Promise<WorldStateAdvanceResponse> {
    return this.request<WorldStateAdvanceResponse>(
      `/scenarios/${encodeURIComponent(scenarioId)}/world-state`,
      {
        method: "POST",
        headers: {
          "X-Official-Token": options.officialToken,
        },
        body: JSON.stringify(payload),
      },
      options.signal
    );
  }

  getExecutionStatus(
    executionId: string,
    signal?: AbortSignal
  ): Promise<ExecutionStatusResponse> {
    return this.request<ExecutionStatusResponse>(
      `/executions/${encodeURIComponent(executionId)}`,
      { method: "GET" },
      signal
    );
  }
}
