import type {
  ApprovedBriefingResponse,
  AuthSessionResponse,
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

export interface ApprovalRequestOptions {
  officialToken?: string;
  expectedPlanDigest?: string;
  signal?: AbortSignal;
}

/**
 * Stable API client interface matching `docs/API_CONTRACTS.md` (`/api/v1`)
 * and `rc/v3.0-integrated` (`e87ca57`) endpoints.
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
  submitFieldReport?(
    payload: FieldReportSubmissionRequest,
    signal?: AbortSignal
  ): Promise<FieldReportSubmissionResponse>;
  listFieldReports?(
    options?: {
      scenarioId?: string;
      reportType?: string;
      signal?: AbortSignal;
    }
  ): Promise<FieldReportListResponse>;
  verifyFieldReport?(
    reportId: string,
    payload: FieldReportVerificationRequest,
    options: { officialToken: string; signal?: AbortSignal }
  ): Promise<FieldReportVerificationResponse>;
  listOperationalEvents?(
    options?: {
      scenarioId?: string;
      afterSeq?: number;
      limit?: number;
      signal?: AbortSignal;
    }
  ): Promise<OperationalEventListResponse>;
  advanceWorldState?(
    scenarioId: string,
    payload: Record<string, unknown>,
    options: { officialToken: string; signal?: AbortSignal }
  ): Promise<WorldStateAdvanceResponse>;
  getExecutionStatus?(
    executionId: string,
    signal?: AbortSignal
  ): Promise<ExecutionStatusResponse>;
}
