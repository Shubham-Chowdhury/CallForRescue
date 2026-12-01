/**
 * Canonical TypeScript contract mirrors aligned with `contracts/python/tts_contracts/`
 * and `contracts/json_schema/*.schema.json` on `rc/v3.0-integrated` (`e87ca57`).
 *
 * Shared contract changes require a cross-track PR and ADR in `docs/DECISION_LOG.md`.
 */

export const CONTRACT_VERSION = "3.0.0" as const;

export type DataProvenance =
  | "simulated"
  | "historical_replay"
  | "verified_external_sandbox";

export type ProviderType =
  | "historical_replay"
  | "synthetic_simulation"
  | "external_adapter";

export type DivisionId = "DIV-01" | "DIV-02" | "DIV-03" | "DIV-04" | "DIV-05";

export type AgentRoleId =
  | "AGT-01"
  | "AGT-02"
  | "AGT-03"
  | "AGT-04"
  | "AGT-05"
  | "AGT-06"
  | "AGT-07"
  | "AGT-08";

export type EngineId = "ENG-01" | "ENG-02" | "ENG-03" | "ENG-04";

export type ZoneEvacuationStatus =
  | "SAFE_MARGIN"
  | "TIGHT_MARGIN"
  | "CRITICAL_DEFICIT"
  | "SHELTER_IN_PLACE_REQUIRED";

export type PlanLifecycleStatus =
  | "DRAFT"
  | "ENGINE_COMPUTED"
  | "SAFETY_CHECK_PASSED"
  | "SAFETY_CHECK_BLOCKED"
  | "PENDING_OFFICIAL_APPROVAL"
  | "APPROVED_FOR_PUBLICATION"
  | "REJECTED_BY_OFFICIAL";

export type SafetyRuleSeverity = "INFO" | "WARNING" | "CRITICAL";

export type ApprovalDecision = "APPROVE" | "REJECT";

export interface EngineCalculationReceipt {
  engine_run_id: string;
  engine_id: EngineId;
  engine_version: string;
  input_digest: string;
  computed_at: string;
  deterministic: true;
}

export interface ScenarioMetadata {
  scenario_id: string;
  title: string;
  hazard_type: string;
  region_name: string;
  provider_type: ProviderType;
  data_provenance: DataProvenance;
  is_simulated: boolean;
  provenance_label: string;
  summary: string;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  contract_version: string;
  prototype_mode: boolean;
  simulation_notice: string;
  timestamp: string;
}

export interface ScenarioCatalogResponse {
  scenarios: ScenarioMetadata[];
  total: number;
  simulation_notice: string;
}

export interface ScenarioRunRequest {
  scenario_id: string;
  provider_type: ProviderType;
  requested_by: string;
  severity_multiplier?: number;
  blocked_road_segment_ids?: string[];
  segment_closure_times?: Record<string, number>;
  safety_buffer_minutes?: number;
}

export interface HazardImpactResult {
  zone_id: string;
  time_to_impact_minutes: number;
  hazard_severity_index: number;
  impact_level: string;
  calculation_ref: string;
}

export interface RouteAssessment {
  route_id: string;
  zone_id: string;
  destination_shelter_id: string;
  segment_ids: string[];
  total_distance_km: number;
  estimated_transit_minutes: number;
  congestion_factor: number;
  is_available: boolean;
  blocked_segments: string[];
  calculation_ref: string;
}

export interface ZoneTimeToSafetyResult {
  zone_id: string;
  mobilization_minutes: number;
  clearance_minutes: number;
  transit_minutes: number | null;
  safety_buffer_minutes: number;
  time_to_safety_minutes: number | null;
  time_to_impact_minutes: number;
  safety_margin_minutes: number | null;
  evacuation_feasible?: boolean;
  preparation_estimate_minutes?: number | null;
  evacuation_status: ZoneEvacuationStatus;
  recommended_route_id: string | null;
  calculation_ref: string;
}

export interface ShelterAllocation {
  shelter_id: string;
  zone_id: string;
  assigned_population: number;
  shelter_available_capacity: number;
  utilization_ratio: number;
  unassigned_overflow: number;
  calculation_ref: string;
}

export interface EvacuationWave {
  wave_number: number;
  zone_ids: string[];
  staging_start_offset_minutes: number;
  target_shelter_ids: string[];
  instruction_summary: string;
  calculation_refs: string[];
}

export interface DivisionAssessment {
  division_id: DivisionId;
  lead_agent: AgentRoleId;
  summary: string;
  referenced_calculation_ids: string[];
  warnings: string[];
  completed_at: string;
}

export interface AgentExecutionTraceEntry {
  agent_id: AgentRoleId;
  scope: DivisionId | "CHIEF" | "INDEPENDENT_GATE" | "BRIEFING_APPROVAL";
  action: string;
  tool_invocations: string[];
  timestamp: string;
}

export interface SafetyInvariantResult {
  rule_id: string;
  rule_name: string;
  passed: boolean;
  severity: SafetyRuleSeverity;
  details: string;
}

export interface SafetyVerificationReport {
  report_id: string;
  plan_id: string;
  verified_by: "AGT-07";
  passed: boolean;
  invariant_results: SafetyInvariantResult[];
  blocking_reasons: string[];
  verified_at: string;
  override_permitted: false;
}

export interface OfficialApprovalRequest {
  official_id: string;
  official_name: string;
  official_role: string;
  decision: ApprovalDecision;
  rationale: string;
  acknowledges_simulation_prototype: true;
  expected_world_state_version?: number | null;
  expected_plan_revision?: number | null;
}

export interface OfficialApprovalRecord extends OfficialApprovalRequest {
  approval_id: string;
  plan_id: string;
  decided_at: string;
  plan_digest: string;
}

export interface LivestockPlan {
  calculation_ref: string;
  movements: {
    group_id: string;
    zone_id: string;
    animal_type: string;
    head_count: number;
    facility_id: string | null;
    segment_ids: string[];
    departure_minutes: number | null;
    arrival_minutes: number | null;
    unresolved_reason: string | null;
  }[];
  holding_facilities: {
    facility_id: string;
    name: string;
    assigned_heads: number;
    head_capacity: number;
    fodder_used_kg: number;
    fodder_capacity_kg: number;
    water_used_l: number;
    water_capacity_l: number;
  }[];
}

export interface EvacuationPlanResponse {
  plan_id: string;
  scenario_id: string;
  execution_id?: string | null;
  contract_version: string;
  lifecycle_status: PlanLifecycleStatus;
  plan_revision?: number;
  world_state_version?: number;
  execution_mode?: string;
  data_provenance: DataProvenance;
  is_simulated: boolean;
  simulation_notice: string;
  created_at: string;
  expires_at?: string | null;
  invalidated_at?: string | null;
  engine_receipts: EngineCalculationReceipt[];
  hazard_impacts: HazardImpactResult[];
  route_assessments: RouteAssessment[];
  zone_tts_results: ZoneTimeToSafetyResult[];
  shelter_allocations: ShelterAllocation[];
  livestock_plan?: LivestockPlan | null;
  evacuation_waves: EvacuationWave[];
  division_assessments: DivisionAssessment[];
  agent_trace: AgentExecutionTraceEntry[];
  executive_briefing: string;
  safety_verification: SafetyVerificationReport;
  official_approval: OfficialApprovalRecord | null;
}

export interface OfficialApprovalResponse {
  plan_id: string;
  lifecycle_status: PlanLifecycleStatus;
  is_simulated: boolean;
  simulation_notice: string;
  approval_record: OfficialApprovalRecord;
}

export interface ApprovedBriefingResponse {
  plan_id: string;
  plan_revision: number;
  world_state_version: number;
  lifecycle_status: PlanLifecycleStatus;
  approved_for_publication: boolean;
  briefing_label:
    | "APPROVED_FOR_PUBLICATION"
    | "DRAFT_UNAPPROVED_DO_NOT_PUBLISH";
  is_simulated: boolean;
  simulation_notice: string;
  executive_briefing: string;
  evacuation_waves: EvacuationWave[];
}

export interface AuthSessionResponse {
  authenticated: boolean;
  official_id: string | null;
  official_name?: string | null;
  official_role: string | null;
  can_approve?: boolean;
}

export type BackendFieldReportType =
  | "ROAD_CLOSURE"
  | "ASSISTANCE_REQUEST"
  | "SHELTER_CHECKIN";

export type BackendFieldReportVerificationStatus =
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED";

export interface BackendFieldReport {
  report_id: string;
  client_submission_id: string;
  scenario_id: string;
  report_type: BackendFieldReportType;
  target_id: string;
  summary: string;
  submitted_by: string;
  verification_status: BackendFieldReportVerificationStatus;
  verified_by: string | null;
  verification_notes: string | null;
  created_at: string;
  verified_at: string | null;
  world_state_version?: number;
}

export interface FieldReportSubmissionRequest {
  client_submission_id: string;
  scenario_id: string;
  report_type: BackendFieldReportType;
  target_id: string;
  summary: string;
  submitted_by: string;
}

export interface FieldReportSubmissionResponse {
  report: BackendFieldReport;
  created: boolean;
  is_simulated: boolean;
}

export interface FieldReportListResponse {
  reports: BackendFieldReport[];
  total: number;
  is_simulated: boolean;
}

export interface FieldReportVerificationRequest {
  decision: "VERIFIED" | "REJECTED";
  notes?: string;
}

export interface FieldReportVerificationResponse {
  report: BackendFieldReport;
  is_simulated: boolean;
}

export interface OperationalEventRecord {
  seq: number;
  event_id: string;
  scenario_id: string;
  event_type: string;
  actor_id: string;
  plan_id: string | null;
  execution_id: string | null;
  stream_mode: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface OperationalEventListResponse {
  events: OperationalEventRecord[];
  total: number;
  stream_mode: string;
  is_simulated: boolean;
}

export interface WorldStateAdvanceResponse {
  scenario_id: string;
  world_state_version: number;
  prior_plans_invalidated: boolean;
}

export interface ChiefPlanProposedPayload {
  plan_mode: "llm_bounded_plan" | "deterministic_fallback";
  provider_identity: string;
  accepted: boolean;
  fallback_reason: string | null;
  draft?: {
    risk_assessment?: string;
    prioritized_divisions?: DivisionId[];
    selected_tools?: string[];
    rationale?: string;
  } | null;
}

export interface ChiefReasoningSummary {
  plan_mode: "llm_bounded_plan" | "deterministic_fallback";
  provider_identity: string;
  accepted: boolean;
  fallback_reason: string | null;
  risk_assessment?: string | null;
  prioritized_divisions?: DivisionId[];
  selected_tools?: string[];
  rationale?: string | null;
}

export interface ExecutionStatusResponse {
  execution_id: string;
  state: string;
  execution_mode: string;
  event_count: number;
  started_at: string;
  completed_at: string | null;
  chief_reasoning?: ChiefReasoningSummary | null;
}

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details: Record<string, string>;
  };
  request_id: string;
  contract_version: string;
  timestamp: string;
}
