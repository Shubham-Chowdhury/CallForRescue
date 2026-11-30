import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import catalogFixture from "../../../fixtures/api/scenario_catalog_response.sample.json";
import healthFixture from "../../../fixtures/api/health_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import type {
  EvacuationPlanResponse,
  HealthResponse,
  OfficialApprovalRecord,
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
import { TimeToSafetyApiError } from "./httpApiClient";

const CRITICAL_BLOCK_SEGMENTS = new Set([
  "SEG-NORTH-OVERPASS",
  "SEG-HIGHLAND-RISE",
]);

const MOCK_OFFICIAL_CREDENTIALS: Record<
  string,
  { official_id: string; official_role: string; can_approve: boolean }
> = {
  "dev-official-token-ic-104": {
    official_id: "OFF-IC-104",
    official_role: "Incident Commander",
    can_approve: true,
  },
  "dev-analyst-token-01": {
    official_id: "eoc-analyst-01",
    official_role: "EOC Simulation Analyst",
    can_approve: false,
  },
};

export interface FixtureMockOptions {
  simulatedDelayMs?: number;
  simulateNetworkFailure?: boolean;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Clearly isolated Phase 01/03 fixture-backed mock adapter implementing
 * `TimeToSafetyApiClient` using canonical JSON fixtures.
 */
export class FixtureMockApiClient implements TimeToSafetyApiClient {
  private readonly plans = new Map<string, EvacuationPlanResponse>();
  private readonly simulatedDelayMs: number;
  private simulateNetworkFailure: boolean;
  private runCounter = 0;

  constructor(options: FixtureMockOptions = {}) {
    this.simulatedDelayMs = options.simulatedDelayMs ?? 0;
    this.simulateNetworkFailure = options.simulateNetworkFailure ?? false;

    const now = new Date().toISOString();
    const verified = cloneJson(verifiedPlanFixture as EvacuationPlanResponse);
    const blocked = cloneJson(blockedPlanFixture as EvacuationPlanResponse);
    this.plans.set(verified.plan_id, { ...verified, created_at: now });
    this.plans.set(blocked.plan_id, { ...blocked, created_at: now });
  }

  setSimulateNetworkFailure(enabled: boolean): void {
    this.simulateNetworkFailure = enabled;
  }

  private async waitAndGuard(): Promise<void> {
    if (this.simulatedDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.simulatedDelayMs));
    }
    if (this.simulateNetworkFailure) {
      throw new TimeToSafetyApiError({
        status: 503,
        code: "MOCK_NETWORK_UNAVAILABLE",
        message: "Simulated fixture adapter network outage.",
      });
    }
  }

  async getHealth(): Promise<HealthResponse> {
    await this.waitAndGuard();
    const health = cloneJson(healthFixture as HealthResponse);
    return {
      ...health,
      timestamp: new Date().toISOString(),
    };
  }

  async listScenarios(
    providerType?: ProviderType
  ): Promise<ScenarioCatalogResponse> {
    await this.waitAndGuard();
    const catalog = cloneJson(catalogFixture as ScenarioCatalogResponse);
    if (!providerType) {
      return catalog;
    }
    const scenarios = catalog.scenarios.filter(
      (item) => item.provider_type === providerType
    );
    return {
      scenarios,
      total: scenarios.length,
      simulation_notice: catalog.simulation_notice,
    };
  }

  async runScenario(
    payload: ScenarioRunRequest
  ): Promise<EvacuationPlanResponse> {
    await this.waitAndGuard();
    const catalog = catalogFixture as ScenarioCatalogResponse;
    const scenario = catalog.scenarios.find(
      (item) => item.scenario_id === payload.scenario_id
    );
    if (!scenario) {
      throw new TimeToSafetyApiError({
        status: 404,
        code: "SCENARIO_NOT_FOUND",
        message: `Scenario '${payload.scenario_id}' was not found in the registered catalog.`,
        details: { scenario_id: payload.scenario_id },
      });
    }

    const severity = payload.severity_multiplier ?? 1.0;
    const blockedSegs = payload.blocked_road_segment_ids ?? [];
    const shouldBlock =
      severity >= 1.5 ||
      blockedSegs.some((segmentId) => CRITICAL_BLOCK_SEGMENTS.has(segmentId));

    const template = cloneJson(
      (shouldBlock
        ? blockedPlanFixture
        : verifiedPlanFixture) as EvacuationPlanResponse
    );
    this.runCounter += 1;
    const planId = `PLAN-MOCK-${String(this.runCounter).padStart(3, "0")}`;

    const plan: EvacuationPlanResponse = {
      ...template,
      plan_id: planId,
      scenario_id: scenario.scenario_id,
      data_provenance: scenario.data_provenance,
      is_simulated: true,
      created_at: new Date().toISOString(),
      safety_verification: {
        ...template.safety_verification,
        plan_id: planId,
      },
      official_approval: null,
    };

    this.plans.set(planId, plan);
    return cloneJson(plan);
  }

  async getPlan(planId: string): Promise<EvacuationPlanResponse> {
    await this.waitAndGuard();
    const plan = this.plans.get(planId);
    if (!plan) {
      throw new TimeToSafetyApiError({
        status: 404,
        code: "PLAN_NOT_FOUND",
        message: `Evacuation plan '${planId}' was not found.`,
        details: { plan_id: planId },
      });
    }
    return cloneJson(plan);
  }

  async getSafetyReport(planId: string): Promise<SafetyVerificationReport> {
    const plan = await this.getPlan(planId);
    return plan.safety_verification;
  }

  async submitOfficialApproval(
    planId: string,
    payload: OfficialApprovalRequest,
    options: ApprovalRequestOptions = {}
  ): Promise<OfficialApprovalResponse> {
    await this.waitAndGuard();

    if (options.officialToken !== undefined) {
      const cred = MOCK_OFFICIAL_CREDENTIALS[options.officialToken];
      if (!cred) {
        throw new TimeToSafetyApiError({
          status: 401,
          code: "UNAUTHORIZED_OFFICIAL",
          message: "Invalid or expired official authentication token.",
        });
      }
      if (!cred.can_approve) {
        throw new TimeToSafetyApiError({
          status: 403,
          code: "FORBIDDEN_OFFICIAL_ROLE",
          message: `Role '${cred.official_role}' is not authorized to approve plans.`,
        });
      }
      if (
        cred.official_id !== payload.official_id ||
        cred.official_role !== payload.official_role
      ) {
        throw new TimeToSafetyApiError({
          status: 403,
          code: "OFFICIAL_IDENTITY_MISMATCH",
          message: "Submitted official identity does not match credential.",
        });
      }
    }

    const plan = this.plans.get(planId);
    if (!plan) {
      throw new TimeToSafetyApiError({
        status: 404,
        code: "PLAN_NOT_FOUND",
        message: `Evacuation plan '${planId}' was not found.`,
        details: { plan_id: planId },
      });
    }

    if (
      plan.lifecycle_status === "SAFETY_CHECK_BLOCKED" ||
      !plan.safety_verification.passed
    ) {
      const failedRules = plan.safety_verification.invariant_results
        .filter((inv) => !inv.passed)
        .map((inv) => inv.rule_id);
      throw new TimeToSafetyApiError({
        status: 409,
        code: "SAFETY_GATE_BLOCKED",
        message: `Plan ${planId} failed independent safety verification and cannot be approved for publication.`,
        details: {
          plan_id: planId,
          failed_rules: failedRules.join(", "),
        },
      });
    }

    if (
      plan.lifecycle_status === "APPROVED_FOR_PUBLICATION" ||
      plan.lifecycle_status === "REJECTED_BY_OFFICIAL"
    ) {
      throw new TimeToSafetyApiError({
        status: 409,
        code: "PLAN_ALREADY_FINALIZED",
        message: `Plan ${planId} is already finalized with status '${plan.lifecycle_status}'.`,
        details: {
          plan_id: planId,
          lifecycle_status: plan.lifecycle_status,
        },
      });
    }

    if (payload.rationale.trim().length < 10) {
      throw new TimeToSafetyApiError({
        status: 422,
        code: "VALIDATION_ERROR",
        message: "Rationale must be at least 10 characters.",
        details: { rationale: "Minimum length is 10 characters" },
      });
    }

    const nextStatus =
      payload.decision === "APPROVE"
        ? "APPROVED_FOR_PUBLICATION"
        : "REJECTED_BY_OFFICIAL";

    const record: OfficialApprovalRecord = {
      ...payload,
      approval_id: `APR-MOCK-${String(this.runCounter + 1).padStart(3, "0")}`,
      plan_id: planId,
      decided_at: new Date().toISOString(),
      plan_digest: "fixture-mock-digest-0001",
    };

    const updated: EvacuationPlanResponse = {
      ...plan,
      lifecycle_status: nextStatus,
      official_approval: record,
    };
    this.plans.set(planId, updated);

    return {
      plan_id: planId,
      lifecycle_status: nextStatus,
      is_simulated: updated.is_simulated,
      simulation_notice: updated.simulation_notice,
      approval_record: record,
    };
  }
}
