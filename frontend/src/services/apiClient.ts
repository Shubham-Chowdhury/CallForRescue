import type {
  ApprovedBriefingResponse,
  AuthSessionResponse,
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
 * Stable API client interface matching `docs/API_CONTRACTS.md` (`/api/v1`)
 * and `rc/v3.0-integrated` extensions.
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
  getApprovedBriefing?(
    planId: string,
    signal?: AbortSignal
  ): Promise<ApprovedBriefingResponse>;
  getAuthSession?(
    officialToken?: string,
    signal?: AbortSignal
  ): Promise<AuthSessionResponse>;
}
