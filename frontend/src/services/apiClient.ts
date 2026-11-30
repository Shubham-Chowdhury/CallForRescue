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

/**
 * Stable API client interface matching `docs/API_CONTRACTS.md` (`/api/v1`).
 * Concrete fetch implementation and React query bindings belong to Phase 01+ (`PRD-103`).
 */
export interface TimeToSafetyApiClient {
  getHealth(): Promise<HealthResponse>;
  listScenarios(providerType?: ProviderType): Promise<ScenarioCatalogResponse>;
  runScenario(payload: ScenarioRunRequest): Promise<EvacuationPlanResponse>;
  getPlan(planId: string): Promise<EvacuationPlanResponse>;
  getSafetyReport(planId: string): Promise<SafetyVerificationReport>;
  submitOfficialApproval(
    planId: string,
    payload: OfficialApprovalRequest
  ): Promise<OfficialApprovalResponse>;
}
