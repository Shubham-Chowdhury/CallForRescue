import type {
  EvacuationPlanResponse,
  HealthResponse,
  OfficialApprovalRequest,
  OfficialApprovalResponse,
  ProviderType,
  SafetyVerificationReport,
  ScenarioCatalogResponse,
  ScenarioRunRequest,
} from "../types/contracts";

export interface ApprovalRequestOptions {
  officialToken?: string;
  expectedPlanDigest?: string;
  signal?: AbortSignal;
}

/**
 * Stable API client interface matching `docs/API_CONTRACTS.md` (`/api/v1`).
 */
export interface TimeToSafetyApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  listScenarios(
    providerType?: ProviderType,
    signal?: AbortSignal
  ): Promise<ScenarioCatalogResponse>;
  runScenario(
    payload: ScenarioRunRequest,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse>;
  getPlan(
    planId: string,
    signal?: AbortSignal
  ): Promise<EvacuationPlanResponse>;
  getSafetyReport(
    planId: string,
    signal?: AbortSignal
  ): Promise<SafetyVerificationReport>;
  submitOfficialApproval(
    planId: string,
    payload: OfficialApprovalRequest,
    options?: ApprovalRequestOptions
  ): Promise<OfficialApprovalResponse>;
}
