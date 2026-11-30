import type {
  ErrorResponse,
  EvacuationPlanResponse,
  HealthResponse,
  OfficialApprovalRequest,
  OfficialApprovalResponse,
  ProviderType,
  SafetyVerificationReport,
  ScenarioCatalogResponse,
  ScenarioRunRequest,
} from "../types/contracts";
import type {
  ApprovalRequestOptions,
  TimeToSafetyApiClient,
} from "./apiClient";

export type BackendExecutionMode =
  | "unknown"
  | "fixture_backed"
  | "chief_orchestrated";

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
 * Tracks `X-TTS-Execution-Mode` and `X-Plan-Digest` headers from backend responses.
 */
export class FetchTimeToSafetyApiClient implements TimeToSafetyApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultTimeoutMs: number;
  private readonly planDigests = new Map<string, string>();
  private lastExecutionMode: BackendExecutionMode = "unknown";

  constructor(options: HttpApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 15000;
  }

  getLastExecutionMode(): BackendExecutionMode {
    return this.lastExecutionMode;
  }

  getCachedPlanDigest(planId: string): string | undefined {
    return this.planDigests.get(planId);
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    externalSignal?: AbortSignal,
    planIdForDigest?: string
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
      if (
        execModeHeader === "fixture_backed" ||
        execModeHeader === "chief_orchestrated"
      ) {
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
        throw new TimeToSafetyApiError({
          status: response.status,
          code: `HTTP_${response.status}`,
          message: response.statusText || "API request failed.",
        });
      }

      const planDigestHeader = response.headers.get("X-Plan-Digest");
      if (planDigestHeader && parsed && typeof parsed === "object") {
        const resolvedId =
          planIdForDigest ??
          (parsed as Partial<EvacuationPlanResponse>).plan_id;
        if (resolvedId) {
          this.planDigests.set(resolvedId, planDigestHeader);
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

  runScenario(
    payload: ScenarioRunRequest,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse> {
    return this.request<EvacuationPlanResponse>(
      "/scenarios/run",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      signal
    );
  }

  getPlan(
    planId: string,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse> {
    return this.request<EvacuationPlanResponse>(
      `/plans/${encodeURIComponent(planId)}`,
      { method: "GET" },
      signal,
      planId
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
    const digest = options.expectedPlanDigest ?? this.planDigests.get(planId);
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
}
