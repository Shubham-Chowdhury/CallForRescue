import type {
  DataProvenance,
  EvacuationPlanResponse,
  PlanLifecycleStatus,
  RouteAssessment,
  ShelterAllocation,
  ZoneTimeToSafetyResult,
} from "../types/contracts";

export interface CachedApprovedPlan {
  plan_id: string;
  plan_revision: string;
  world_state_version: string;
  last_synced_at: string;
  expires_at: string;
  approval_status: PlanLifecycleStatus;
  source_classification: DataProvenance;
  is_simulated: boolean;
  /** Local corruption-detection checksum only (not cryptographic authenticity). */
  integrity_hash: string;
  payload: EvacuationPlanResponse;
}

/**
 * Public offline village pack (strictly excludes private household PII).
 */
export interface OfflineVillagePack {
  pack_id: string;
  zone_id: string;
  village_name: string;
  pack_version: string;
  bound_plan_id: string;
  bound_plan_revision: string;
  bound_world_state_version: string;
  last_synced_at: string;
  expires_at: string;
  integrity_hash: string;
  public_shelters: { shelter_id: string; name: string; has_medical: boolean }[];
  public_route_summaries: string[];
}

export interface ApprovedCommunicationArtifact {
  artifact_id: string;
  plan_id: string;
  plan_revision: string;
  world_state_version: string;
  language: "en" | "as" | "brx";
  language_label: string;
  approval_id: string;
  approved_by_role: string;
  expires_at: string;
  headline: string;
  body: string;
  audio_url: string | null;
}

export type FieldReportCategory =
  | "ROAD_CLOSURE"
  | "INFRASTRUCTURE_DAMAGE"
  | "HOUSEHOLD_ASSISTANCE"
  | "SHELTER_OCCUPANCY"
  | "LIVESTOCK_INCIDENT";

export type OfflineSyncStatus =
  | "QUEUED"
  | "SYNCING"
  | "SYNCED"
  | "CONFLICT"
  | "FAILED";

export type FieldReportVerificationState =
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED";

export interface QueuedFieldReport {
  client_submission_id: string;
  scenario_id?: string;
  category: FieldReportCategory;
  target_id: string;
  summary: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  submitted_by?: string;
  attachment_label?: string;
  server_report_id?: string | null;
  verification_state: FieldReportVerificationState;
  verified_by?: string | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  sync_status: OfflineSyncStatus;
  created_at: string;
  last_attempt_at: string | null;
  conflict_reason: string | null;
}

export interface InvalidatedPlanNotice {
  plan_id: string;
  reason: string;
  invalidated_at: string;
}

/**
 * Deterministic FNV-1a 64-bit hex checksum used strictly to detect local
 * storage corruption in IndexedDB (not cryptographic proof of authenticity).
 */
export function computeOfflineIntegrityHash(input: unknown): string {
  const serialized = JSON.stringify(input);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < serialized.length; i += 1) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

export function verifyPlanIntegrity(cached: CachedApprovedPlan): boolean {
  const { integrity_hash, ...rest } = cached;
  return Boolean(integrity_hash) && computeOfflineIntegrityHash(rest) === integrity_hash;
}

export function verifyPackIntegrity(pack: OfflineVillagePack): boolean {
  const { integrity_hash, ...rest } = pack;
  return Boolean(integrity_hash) && computeOfflineIntegrityHash(rest) === integrity_hash;
}

export function isRecordExpired(
  expiresAtIso: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAtIso) return true;
  const expiresMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return now.getTime() >= expiresMs;
}

export type HouseholdGuidanceStatus =
  | "ELIGIBLE"
  | "BLOCKED"
  | "EXPIRED"
  | "INVALIDATED"
  | "UNAVAILABLE"
  | "UNKNOWN";

export interface SplitShelterRouteAllocation {
  allocation: ShelterAllocation;
  route: RouteAssessment | null;
}

export interface HouseholdGuidanceEvaluation {
  status: HouseholdGuidanceStatus;
  reason: string;
  plan: EvacuationPlanResponse | null;
  zoneTts: ZoneTimeToSafetyResult | null;
  assignedShelters: ShelterAllocation[];
  hasSplitZoneAllocation: boolean;
  individualAssignmentRequired: boolean;
  splitShelterRoutes: SplitShelterRouteAllocation[];
  assignedRoute: RouteAssessment | null;
  isZoneLevelOnly: true;
  planRevision: string | null;
  worldStateVersion: string | null;
  lastSyncedAt: string | null;
  expiresAt: string | null;
}

/**
 * Strict Step 3 eligibility evaluator for Household Portal guidance:
 * - Authoritative server-issued expiry checks for BOTH live and cached plans.
 * - Actual plan revision (`official_approval.plan_digest` / `planRevision`) validation
 *   (never substitutes `contract_version`).
 * - Server-issued `worldStateVersion` validation (never synthesized client-side).
 * - Invalidation & supersession checks without silent fallback.
 * - Positive shelter allocation (`assigned_population > 0 <= shelter_available_capacity`)
 *   and explicit split-zone allocation handling.
 * - Rejects negative evacuation margins (`safety_margin_minutes < 0`) as actionable
 *   evacuation guidance.
 * - Exact route-to-shelter association (`route.route_id === zoneTts.recommended_route_id`
 *   AND `route.destination_shelter_id === shelter.shelter_id`).
 */
export function evaluateHouseholdGuidanceEligibility(options: {
  livePlan: EvacuationPlanResponse | null;
  livePlanRevision?: string | null;
  liveWorldStateVersion?: string | null;
  livePlanExpiresAt?: string | null;
  cachedPlan: CachedApprovedPlan | null;
  zoneId: string | undefined;
  invalidatedPlanIds: string[];
  latestWorldStateVersion?: string | null;
  now?: Date;
}): HouseholdGuidanceEvaluation {
  const now = options.now ?? new Date();
  const {
    livePlan,
    livePlanRevision,
    liveWorldStateVersion,
    livePlanExpiresAt,
    cachedPlan,
    zoneId,
    invalidatedPlanIds,
    latestWorldStateVersion,
  } = options;

  const emptyResult = (
    status: HouseholdGuidanceStatus,
    reason: string,
    extra: Partial<HouseholdGuidanceEvaluation> = {}
  ): HouseholdGuidanceEvaluation => ({
    status,
    reason,
    plan: null,
    zoneTts: null,
    assignedShelters: [],
    hasSplitZoneAllocation: false,
    individualAssignmentRequired: false,
    splitShelterRoutes: [],
    assignedRoute: null,
    isZoneLevelOnly: true,
    planRevision: null,
    worldStateVersion: null,
    lastSyncedAt: null,
    expiresAt: null,
    ...extra,
  });

  // 1. Evaluate live plan when present (never silently fall back to older cache if live is blocked/invalidated).
  if (livePlan) {
    if (livePlan.invalidated_at || invalidatedPlanIds.includes(livePlan.plan_id)) {
      return emptyResult(
        "INVALIDATED",
        `Plan ${livePlan.plan_id} has been invalidated${
          livePlan.invalidated_at ? ` at ${livePlan.invalidated_at}` : ""
        } and must not be followed.`
      );
    }

    if (
      livePlan.lifecycle_status === "SAFETY_CHECK_BLOCKED" ||
      !livePlan.safety_verification.passed
    ) {
      return emptyResult(
        "BLOCKED",
        `Plan ${livePlan.plan_id} failed independent safety verification (AGT-07).`
      );
    }

    if (livePlan.lifecycle_status !== "APPROVED_FOR_PUBLICATION") {
      return emptyResult(
        "UNAVAILABLE",
        `Plan ${livePlan.plan_id} is ${livePlan.lifecycle_status}; only APPROVED_FOR_PUBLICATION plans are valid household guidance.`
      );
    }

    if (
      !livePlan.official_approval ||
      livePlan.official_approval.plan_id !== livePlan.plan_id ||
      livePlan.official_approval.decision !== "APPROVE"
    ) {
      return emptyResult(
        "UNAVAILABLE",
        `Plan ${livePlan.plan_id} lacks a matching verified OfficialApprovalRecord.`
      );
    }

    // Require authoritative server-issued plan revision, world-state version, and expiry.
    const resolvedRevision =
      livePlanRevision ?? livePlan.official_approval.plan_digest;
    if (
      !resolvedRevision ||
      resolvedRevision !== livePlan.official_approval.plan_digest
    ) {
      return emptyResult(
        "UNAVAILABLE",
        `Plan ${livePlan.plan_id} approval record does not match authoritative plan revision.`
      );
    }

    if (!liveWorldStateVersion) {
      return emptyResult(
        "UNAVAILABLE",
        `Server-issued world_state_version metadata is unavailable for ${livePlan.plan_id}; guidance withheld as unverified.`
      );
    }

    if (
      latestWorldStateVersion &&
      liveWorldStateVersion !== latestWorldStateVersion
    ) {
      return emptyResult(
        "INVALIDATED",
        `Plan ${livePlan.plan_id} (world-state ${liveWorldStateVersion}) was superseded by ${latestWorldStateVersion}.`
      );
    }

    if (!livePlanExpiresAt) {
      return emptyResult(
        "UNAVAILABLE",
        `Server-issued plan expiry timestamp is unavailable for ${livePlan.plan_id}; guidance withheld as unverified.`
      );
    }

    if (isRecordExpired(livePlanExpiresAt, now)) {
      return emptyResult(
        "EXPIRED",
        `Approved plan ${livePlan.plan_id} expired at ${livePlanExpiresAt}.`,
        {
          planRevision: resolvedRevision,
          worldStateVersion: liveWorldStateVersion,
          expiresAt: livePlanExpiresAt,
        }
      );
    }

    return validateZoneAndRouteAssignment(
      livePlan,
      zoneId,
      resolvedRevision,
      liveWorldStateVersion,
      now.toISOString(),
      livePlanExpiresAt
    );
  }

  // 2. Offline / cached plan path.
  if (!cachedPlan) {
    return emptyResult(
      "UNKNOWN",
      "No live or cached approved evacuation plan is loaded."
    );
  }

  if (invalidatedPlanIds.includes(cachedPlan.plan_id)) {
    return emptyResult(
      "INVALIDATED",
      `Cached plan ${cachedPlan.plan_id} was invalidated; silent fallback is disabled.`,
      {
        planRevision: cachedPlan.plan_revision,
        worldStateVersion: cachedPlan.world_state_version,
        lastSyncedAt: cachedPlan.last_synced_at,
        expiresAt: cachedPlan.expires_at,
      }
    );
  }

  if (
    latestWorldStateVersion &&
    cachedPlan.world_state_version !== latestWorldStateVersion
  ) {
    return emptyResult(
      "INVALIDATED",
      `Cached plan ${cachedPlan.plan_id} (world-state ${cachedPlan.world_state_version}) was superseded by ${latestWorldStateVersion}.`,
      {
        planRevision: cachedPlan.plan_revision,
        worldStateVersion: cachedPlan.world_state_version,
        lastSyncedAt: cachedPlan.last_synced_at,
        expiresAt: cachedPlan.expires_at,
      }
    );
  }

  if (!verifyPlanIntegrity(cachedPlan)) {
    return emptyResult(
      "UNAVAILABLE",
      `Cached plan ${cachedPlan.plan_id} failed local storage corruption checksum.`,
      {
        lastSyncedAt: cachedPlan.last_synced_at,
        expiresAt: cachedPlan.expires_at,
      }
    );
  }

  if (isRecordExpired(cachedPlan.expires_at, now)) {
    return emptyResult(
      "EXPIRED",
      `Cached plan ${cachedPlan.plan_id} expired at ${cachedPlan.expires_at}. Expired deadlines are hidden.`,
      {
        planRevision: cachedPlan.plan_revision,
        worldStateVersion: cachedPlan.world_state_version,
        lastSyncedAt: cachedPlan.last_synced_at,
        expiresAt: cachedPlan.expires_at,
      }
    );
  }

  const p = cachedPlan.payload;
  if (
    cachedPlan.approval_status !== "APPROVED_FOR_PUBLICATION" ||
    p.lifecycle_status !== "APPROVED_FOR_PUBLICATION" ||
    !p.safety_verification.passed ||
    !p.official_approval ||
    p.official_approval.plan_id !== p.plan_id ||
    p.official_approval.decision !== "APPROVE" ||
    !cachedPlan.plan_revision ||
    cachedPlan.plan_revision !== p.official_approval.plan_digest ||
    !cachedPlan.world_state_version
  ) {
    return emptyResult(
      "BLOCKED",
      `Cached plan ${cachedPlan.plan_id} does not satisfy approval, plan revision, world-state, and safety checks.`,
      {
        lastSyncedAt: cachedPlan.last_synced_at,
        expiresAt: cachedPlan.expires_at,
      }
    );
  }

  return validateZoneAndRouteAssignment(
    p,
    zoneId,
    cachedPlan.plan_revision,
    cachedPlan.world_state_version,
    cachedPlan.last_synced_at,
    cachedPlan.expires_at
  );
}

function validateZoneAndRouteAssignment(
  plan: EvacuationPlanResponse,
  zoneId: string | undefined,
  planRevision: string,
  worldStateVersion: string,
  lastSyncedAt: string | null,
  expiresAt: string
): HouseholdGuidanceEvaluation {
  const reject = (
    status: HouseholdGuidanceStatus,
    reason: string,
    zoneTts: ZoneTimeToSafetyResult | null = null
  ): HouseholdGuidanceEvaluation => ({
    status,
    reason,
    plan: null,
    zoneTts,
    assignedShelters: [],
    hasSplitZoneAllocation: false,
    individualAssignmentRequired: false,
    splitShelterRoutes: [],
    assignedRoute: null,
    isZoneLevelOnly: true,
    planRevision,
    worldStateVersion,
    lastSyncedAt,
    expiresAt,
  });

  if (!zoneId) {
    return reject("UNKNOWN", "Zone identifier is unknown.");
  }

  const zoneTts =
    plan.zone_tts_results.find((z) => z.zone_id === zoneId) ?? null;
  if (!zoneTts) {
    return reject(
      "UNAVAILABLE",
      `Approved plan ${plan.plan_id} contains no verified assessment for ${zoneId}.`
    );
  }

  // Reject unavailable/infeasible timing, negative margins, missing routes,
  // and shelter-in-place statuses as actionable evacuation guidance (`C10`).
  if (
    zoneTts.evacuation_feasible === false ||
    zoneTts.safety_margin_minutes === null ||
    zoneTts.time_to_safety_minutes === null ||
    zoneTts.transit_minutes === null ||
    zoneTts.safety_margin_minutes < 0 ||
    zoneTts.evacuation_status === "CRITICAL_DEFICIT" ||
    zoneTts.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
    !zoneTts.recommended_route_id
  ) {
    const prepText =
      typeof zoneTts.preparation_estimate_minutes === "number"
        ? ` (preparation estimate only: ${zoneTts.preparation_estimate_minutes.toFixed(1)}m; route transit unavailable)`
        : "";
    const reason =
      zoneTts.safety_margin_minutes !== null && zoneTts.safety_margin_minutes < 0
        ? `Zone ${zoneId} has a negative evacuation margin (${zoneTts.safety_margin_minutes.toFixed(1)}m) under ${zoneTts.evacuation_status}; evacuation cannot complete before hazard arrival.`
        : !zoneTts.recommended_route_id ||
            zoneTts.evacuation_feasible === false ||
            zoneTts.safety_margin_minutes === null ||
            zoneTts.evacuation_status === "SHELTER_IN_PLACE_REQUIRED"
          ? `Zone ${zoneId} has no feasible evacuation route (${zoneTts.evacuation_status}${prepText}); highway evacuation guidance is withheld and shelter-in-place applies.`
          : `Zone ${zoneId} has status ${zoneTts.evacuation_status}; highway evacuation guidance cannot be issued.`;
    return reject("UNAVAILABLE", reason, zoneTts);
  }

  // Exact recommended_route_id match ONLY — never select a route merely by zone_id.
  const assignedRoute =
    plan.route_assessments.find(
      (r) =>
        r.route_id === zoneTts.recommended_route_id &&
        r.zone_id === zoneId &&
        r.is_available === true &&
        r.blocked_segments.length === 0
    ) ?? null;

  if (!assignedRoute) {
    return reject(
      "UNAVAILABLE",
      `Recommended route ${zoneTts.recommended_route_id} for ${zoneId} is unavailable or traverses blocked segments.`,
      zoneTts
    );
  }

  // Positive shelter allocation validation + exact route-to-shelter association + split-zone handling.
  const zoneShelters = plan.shelter_allocations.filter(
    (s) =>
      s.zone_id === zoneId &&
      s.assigned_population > 0 &&
      s.assigned_population <= s.shelter_available_capacity
  );

  const primaryRouteShelter = zoneShelters.find(
    (s) => s.shelter_id === assignedRoute.destination_shelter_id
  );

  if (!primaryRouteShelter) {
    return reject(
      "UNAVAILABLE",
      `No positive capacity-verified shelter allocation matches route ${assignedRoute.route_id} destination (${assignedRoute.destination_shelter_id}) for ${zoneId}.`,
      zoneTts
    );
  }

  const hasSplitZoneAllocation = zoneShelters.length > 1;
  const splitShelterRoutes: SplitShelterRouteAllocation[] = zoneShelters.map(
    (allocation) => {
      const route =
        plan.route_assessments.find(
          (r) =>
            r.zone_id === zoneId &&
            r.destination_shelter_id === allocation.shelter_id &&
            r.route_id === zoneTts.recommended_route_id &&
            r.is_available === true &&
            r.blocked_segments.length === 0
        ) ??
        plan.route_assessments.find(
          (r) =>
            r.zone_id === zoneId &&
            r.destination_shelter_id === allocation.shelter_id &&
            r.is_available === true &&
            r.blocked_segments.length === 0
        ) ??
        null;
      return { allocation, route };
    }
  );

  return {
    status: "ELIGIBLE",
    reason: hasSplitZoneAllocation
      ? `Split-zone allocation active for ${zoneId} across ${zoneShelters.length} shelters; per-shelter verified routes or individual ward assignment required.`
      : `Verified zone-level guidance active for ${zoneId} via ${assignedRoute.route_id}.`,
    plan,
    zoneTts,
    assignedShelters: zoneShelters,
    hasSplitZoneAllocation,
    individualAssignmentRequired: hasSplitZoneAllocation,
    splitShelterRoutes,
    assignedRoute: hasSplitZoneAllocation ? null : assignedRoute,
    isZoneLevelOnly: true,
    planRevision,
    worldStateVersion,
    lastSyncedAt,
    expiresAt,
  };
}

const DB_NAME = "tts_offline_pwa_v3";
const DB_VERSION = 3;
const STORE_PLANS = "approved_plans";
const STORE_PACKS = "village_packs";
const STORE_REPORTS = "pending_reports";
const STORE_INVALIDATED = "invalidated_plans";

export interface OfflineStorageAdapter {
  saveApprovedPlan(
    record: Omit<CachedApprovedPlan, "integrity_hash">
  ): Promise<CachedApprovedPlan>;
  getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null>;
  listApprovedPlans(): Promise<CachedApprovedPlan[]>;
  saveVillagePack(
    pack: Omit<OfflineVillagePack, "integrity_hash">
  ): Promise<OfflineVillagePack>;
  listVillagePacks(): Promise<OfflineVillagePack[]>;
  markPlanInvalidated(planId: string, reason: string): Promise<void>;
  listInvalidatedPlans(): Promise<InvalidatedPlanNotice[]>;
  enqueueReport(report: QueuedFieldReport): Promise<{ inserted: boolean }>;
  updateReport(report: QueuedFieldReport): Promise<void>;
  listReports(): Promise<QueuedFieldReport[]>;
  clearAllOfflineData(): Promise<void>;
}

function assertNoPrivateHouseholdData(pack: unknown): void {
  const json = JSON.stringify(pack);
  if (
    json.includes("household_id") ||
    json.includes("head_alias") ||
    json.includes("assistance_requirements")
  ) {
    throw new Error(
      "Public offline village packs must never contain private household identifiers."
    );
  }
}

function assertApprovedPlanRecord(
  record: Omit<CachedApprovedPlan, "integrity_hash">
): void {
  if (
    record.approval_status !== "APPROVED_FOR_PUBLICATION" ||
    !record.payload.safety_verification.passed ||
    record.payload.official_approval?.decision !== "APPROVE" ||
    !record.plan_revision ||
    record.plan_revision !== record.payload.official_approval.plan_digest ||
    !record.world_state_version ||
    !record.expires_at
  ) {
    throw new Error(
      "Only safety-verified, revision-bound, non-expired APPROVED_FOR_PUBLICATION plans may be cached."
    );
  }
}

export class InMemoryOfflineStorage implements OfflineStorageAdapter {
  private readonly plans = new Map<string, CachedApprovedPlan>();
  private readonly packs = new Map<string, OfflineVillagePack>();
  private readonly reports = new Map<string, QueuedFieldReport>();
  private readonly invalidated = new Map<string, InvalidatedPlanNotice>();

  async saveApprovedPlan(
    record: Omit<CachedApprovedPlan, "integrity_hash">
  ): Promise<CachedApprovedPlan> {
    assertApprovedPlanRecord(record);
    const sealed: CachedApprovedPlan = {
      ...record,
      integrity_hash: computeOfflineIntegrityHash(record),
    };
    this.plans.set(sealed.plan_id, sealed);
    return sealed;
  }

  async getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null> {
    return this.plans.get(planId) ?? null;
  }

  async listApprovedPlans(): Promise<CachedApprovedPlan[]> {
    return Array.from(this.plans.values());
  }

  async saveVillagePack(
    pack: Omit<OfflineVillagePack, "integrity_hash">
  ): Promise<OfflineVillagePack> {
    assertNoPrivateHouseholdData(pack);
    const sealed: OfflineVillagePack = {
      ...pack,
      integrity_hash: computeOfflineIntegrityHash(pack),
    };
    this.packs.set(sealed.pack_id, sealed);
    return sealed;
  }

  async listVillagePacks(): Promise<OfflineVillagePack[]> {
    return Array.from(this.packs.values());
  }

  async markPlanInvalidated(planId: string, reason: string): Promise<void> {
    this.invalidated.set(planId, {
      plan_id: planId,
      reason,
      invalidated_at: new Date().toISOString(),
    });
  }

  async listInvalidatedPlans(): Promise<InvalidatedPlanNotice[]> {
    return Array.from(this.invalidated.values());
  }

  async enqueueReport(report: QueuedFieldReport): Promise<{ inserted: boolean }> {
    if (this.reports.has(report.client_submission_id)) {
      return { inserted: false };
    }
    this.reports.set(report.client_submission_id, report);
    return { inserted: true };
  }

  async updateReport(report: QueuedFieldReport): Promise<void> {
    this.reports.set(report.client_submission_id, report);
  }

  async listReports(): Promise<QueuedFieldReport[]> {
    return Array.from(this.reports.values());
  }

  async clearAllOfflineData(): Promise<void> {
    this.plans.clear();
    this.packs.clear();
    this.reports.clear();
    this.invalidated.clear();
  }
}

export class IndexedDbOfflineStorage implements OfflineStorageAdapter {
  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable in current environment."));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PLANS)) {
          db.createObjectStore(STORE_PLANS, { keyPath: "plan_id" });
        }
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: "pack_id" });
        }
        if (!db.objectStoreNames.contains(STORE_REPORTS)) {
          db.createObjectStore(STORE_REPORTS, {
            keyPath: "client_submission_id",
          });
        }
        if (!db.objectStoreNames.contains(STORE_INVALIDATED)) {
          db.createObjectStore(STORE_INVALIDATED, { keyPath: "plan_id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private async runTx<T>(
    storeName: string,
    mode: IDBTransactionMode,
    op: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = op(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  }

  async saveApprovedPlan(
    record: Omit<CachedApprovedPlan, "integrity_hash">
  ): Promise<CachedApprovedPlan> {
    assertApprovedPlanRecord(record);
    const sealed: CachedApprovedPlan = {
      ...record,
      integrity_hash: computeOfflineIntegrityHash(record),
    };
    await this.runTx(STORE_PLANS, "readwrite", (s) => s.put(sealed));
    return sealed;
  }

  async getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null> {
    const res = await this.runTx<CachedApprovedPlan | undefined>(
      STORE_PLANS,
      "readonly",
      (s) => s.get(planId)
    );
    return res ?? null;
  }

  async listApprovedPlans(): Promise<CachedApprovedPlan[]> {
    return this.runTx<CachedApprovedPlan[]>(STORE_PLANS, "readonly", (s) =>
      s.getAll()
    );
  }

  async saveVillagePack(
    pack: Omit<OfflineVillagePack, "integrity_hash">
  ): Promise<OfflineVillagePack> {
    assertNoPrivateHouseholdData(pack);
    const sealed: OfflineVillagePack = {
      ...pack,
      integrity_hash: computeOfflineIntegrityHash(pack),
    };
    await this.runTx(STORE_PACKS, "readwrite", (s) => s.put(sealed));
    return sealed;
  }

  async listVillagePacks(): Promise<OfflineVillagePack[]> {
    return this.runTx<OfflineVillagePack[]>(STORE_PACKS, "readonly", (s) =>
      s.getAll()
    );
  }

  async markPlanInvalidated(planId: string, reason: string): Promise<void> {
    const notice: InvalidatedPlanNotice = {
      plan_id: planId,
      reason,
      invalidated_at: new Date().toISOString(),
    };
    await this.runTx(STORE_INVALIDATED, "readwrite", (s) => s.put(notice));
  }

  async listInvalidatedPlans(): Promise<InvalidatedPlanNotice[]> {
    return this.runTx<InvalidatedPlanNotice[]>(
      STORE_INVALIDATED,
      "readonly",
      (s) => s.getAll()
    );
  }

  async enqueueReport(report: QueuedFieldReport): Promise<{ inserted: boolean }> {
    const existing = await this.runTx<QueuedFieldReport | undefined>(
      STORE_REPORTS,
      "readonly",
      (s) => s.get(report.client_submission_id)
    );
    if (existing) {
      return { inserted: false };
    }
    await this.runTx(STORE_REPORTS, "readwrite", (s) => s.add(report));
    return { inserted: true };
  }

  async updateReport(report: QueuedFieldReport): Promise<void> {
    await this.runTx(STORE_REPORTS, "readwrite", (s) => s.put(report));
  }

  async listReports(): Promise<QueuedFieldReport[]> {
    return this.runTx<QueuedFieldReport[]>(STORE_REPORTS, "readonly", (s) =>
      s.getAll()
    );
  }

  async clearAllOfflineData(): Promise<void> {
    await Promise.all([
      this.runTx(STORE_PLANS, "readwrite", (s) => s.clear()),
      this.runTx(STORE_PACKS, "readwrite", (s) => s.clear()),
      this.runTx(STORE_REPORTS, "readwrite", (s) => s.clear()),
      this.runTx(STORE_INVALIDATED, "readwrite", (s) => s.clear()),
    ]);
  }
}

export function createOfflineStorage(): OfflineStorageAdapter {
  if (typeof indexedDB !== "undefined") {
    return new IndexedDbOfflineStorage();
  }
  return new InMemoryOfflineStorage();
}
