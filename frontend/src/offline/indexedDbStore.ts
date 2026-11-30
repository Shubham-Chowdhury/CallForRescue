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
  plan_version: string;
  world_state_version: string;
  last_synced_at: string;
  expires_at: string;
  approval_status: PlanLifecycleStatus;
  source_classification: DataProvenance;
  is_simulated: boolean;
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
  bound_plan_version: string;
  last_synced_at: string;
  expires_at: string;
  integrity_hash: string;
  public_shelters: { shelter_id: string; name: string; has_medical: boolean }[];
  public_route_summaries: string[];
  approved_instructions_en: string;
  approved_instructions_as: string;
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

export interface QueuedFieldReport {
  client_submission_id: string;
  category: FieldReportCategory;
  target_id: string;
  summary: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  attachment_label?: string;
  verification_state: "PENDING_VERIFICATION";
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
 * Deterministic FNV-1a 64-bit hex integrity checksum for offline cache tampering
 * and corruption detection without requiring async WebCrypto in sync guards.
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
  expiresAtIso: string,
  now: Date = new Date()
): boolean {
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

export interface HouseholdGuidanceEvaluation {
  status: HouseholdGuidanceStatus;
  reason: string;
  plan: EvacuationPlanResponse | null;
  zoneTts: ZoneTimeToSafetyResult | null;
  assignedShelter: ShelterAllocation | null;
  assignedRoute: RouteAssessment | null;
  isZoneLevelOnly: true;
  lastSyncedAt: string | null;
  expiresAt: string | null;
}

/**
 * Strict Step 3 eligibility evaluator for Household Portal guidance.
 * Never falls back to invalidated/superseded cache; never selects routes by
 * `zone_id` alone; enforces exact `recommended_route_id` + `is_available`.
 */
export function evaluateHouseholdGuidanceEligibility(options: {
  livePlan: EvacuationPlanResponse | null;
  cachedPlan: CachedApprovedPlan | null;
  zoneId: string | undefined;
  invalidatedPlanIds: string[];
  latestWorldStateVersion?: string | null;
  now?: Date;
}): HouseholdGuidanceEvaluation {
  const now = options.now ?? new Date();
  const {
    livePlan,
    cachedPlan,
    zoneId,
    invalidatedPlanIds,
    latestWorldStateVersion,
  } = options;

  // 1. Check live plan state first so blocked/invalidated live states are never masked by stale cache.
  if (livePlan) {
    if (invalidatedPlanIds.includes(livePlan.plan_id)) {
      return {
        status: "INVALIDATED",
        reason: `Plan ${livePlan.plan_id} has been invalidated and must not be followed.`,
        plan: null,
        zoneTts: null,
        assignedShelter: null,
        assignedRoute: null,
        isZoneLevelOnly: true,
        lastSyncedAt: null,
        expiresAt: null,
      };
    }

    if (
      livePlan.lifecycle_status === "SAFETY_CHECK_BLOCKED" ||
      !livePlan.safety_verification.passed
    ) {
      return {
        status: "BLOCKED",
        reason: `Plan ${livePlan.plan_id} was blocked by AGT-07 independent safety verification.`,
        plan: null,
        zoneTts: null,
        assignedShelter: null,
        assignedRoute: null,
        isZoneLevelOnly: true,
        lastSyncedAt: null,
        expiresAt: null,
      };
    }

    if (livePlan.lifecycle_status !== "APPROVED_FOR_PUBLICATION") {
      return {
        status: "UNAVAILABLE",
        reason: `Plan ${livePlan.plan_id} is ${livePlan.lifecycle_status}; only APPROVED_FOR_PUBLICATION plans are valid household guidance.`,
        plan: null,
        zoneTts: null,
        assignedShelter: null,
        assignedRoute: null,
        isZoneLevelOnly: true,
        lastSyncedAt: null,
        expiresAt: null,
      };
    }

    if (
      !livePlan.official_approval ||
      livePlan.official_approval.plan_id !== livePlan.plan_id ||
      livePlan.official_approval.decision !== "APPROVE"
    ) {
      return {
        status: "UNAVAILABLE",
        reason: `Plan ${livePlan.plan_id} lacks a matching verified OfficialApprovalRecord.`,
        plan: null,
        zoneTts: null,
        assignedShelter: null,
        assignedRoute: null,
        isZoneLevelOnly: true,
        lastSyncedAt: null,
        expiresAt: null,
      };
    }

    return validateZoneAndRouteAssignment(
      livePlan,
      zoneId,
      now.toISOString(),
      null
    );
  }

  // 2. Offline / cached plan fallback (ONLY when no live plan is active and cache passes integrity, non-invalidation, and expiry).
  if (!cachedPlan) {
    return {
      status: "UNKNOWN",
      reason: "No live or cached approved evacuation plan is loaded.",
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: null,
      expiresAt: null,
    };
  }

  if (invalidatedPlanIds.includes(cachedPlan.plan_id)) {
    return {
      status: "INVALIDATED",
      reason: `Cached plan ${cachedPlan.plan_id} was invalidated; silent fallback is disabled.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: cachedPlan.last_synced_at,
      expiresAt: cachedPlan.expires_at,
    };
  }

  if (
    latestWorldStateVersion &&
    cachedPlan.world_state_version !== latestWorldStateVersion
  ) {
    return {
      status: "INVALIDATED",
      reason: `Cached plan ${cachedPlan.plan_id} (world-state ${cachedPlan.world_state_version}) was superseded by ${latestWorldStateVersion}.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: cachedPlan.last_synced_at,
      expiresAt: cachedPlan.expires_at,
    };
  }

  if (!verifyPlanIntegrity(cachedPlan)) {
    return {
      status: "UNAVAILABLE",
      reason: `Cached plan ${cachedPlan.plan_id} failed local integrity checksum verification.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: cachedPlan.last_synced_at,
      expiresAt: cachedPlan.expires_at,
    };
  }

  if (isRecordExpired(cachedPlan.expires_at, now)) {
    return {
      status: "EXPIRED",
      reason: `Cached plan ${cachedPlan.plan_id} expired at ${cachedPlan.expires_at}. Expired deadlines are hidden.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: cachedPlan.last_synced_at,
      expiresAt: cachedPlan.expires_at,
    };
  }

  const p = cachedPlan.payload;
  if (
    cachedPlan.approval_status !== "APPROVED_FOR_PUBLICATION" ||
    p.lifecycle_status !== "APPROVED_FOR_PUBLICATION" ||
    !p.safety_verification.passed ||
    cachedPlan.plan_version !== p.contract_version ||
    !p.official_approval ||
    p.official_approval.plan_id !== p.plan_id ||
    p.official_approval.decision !== "APPROVE"
  ) {
    return {
      status: "BLOCKED",
      reason: `Cached plan ${cachedPlan.plan_id} does not satisfy approval, version, and safety gate checks.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt: cachedPlan.last_synced_at,
      expiresAt: cachedPlan.expires_at,
    };
  }

  return validateZoneAndRouteAssignment(
    p,
    zoneId,
    cachedPlan.last_synced_at,
    cachedPlan.expires_at
  );
}

function validateZoneAndRouteAssignment(
  plan: EvacuationPlanResponse,
  zoneId: string | undefined,
  lastSyncedAt: string | null,
  expiresAt: string | null
): HouseholdGuidanceEvaluation {
  if (!zoneId) {
    return {
      status: "UNKNOWN",
      reason: "Household zone assignment is unknown.",
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt,
      expiresAt,
    };
  }

  const zoneTts =
    plan.zone_tts_results.find((z) => z.zone_id === zoneId) ?? null;
  if (!zoneTts) {
    return {
      status: "UNAVAILABLE",
      reason: `Approved plan ${plan.plan_id} contains no verified assessment for ${zoneId}.`,
      plan: null,
      zoneTts: null,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt,
      expiresAt,
    };
  }

  if (
    zoneTts.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
    !zoneTts.recommended_route_id
  ) {
    return {
      status: "UNAVAILABLE",
      reason: `Zone ${zoneId} has status ${zoneTts.evacuation_status} and no recommended evacuation route.`,
      plan,
      zoneTts,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt,
      expiresAt,
    };
  }

  // Exact recommended_route_id match ONLY — never select a route merely by zone_id.
  const assignedRoute =
    plan.route_assessments.find(
      (r) =>
        r.route_id === zoneTts.recommended_route_id &&
        r.zone_id === zoneId &&
        r.is_available === true
    ) ?? null;

  if (!assignedRoute) {
    return {
      status: "UNAVAILABLE",
      reason: `Recommended route ${zoneTts.recommended_route_id} for ${zoneId} is unavailable or missing.`,
      plan,
      zoneTts,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt,
      expiresAt,
    };
  }

  const assignedShelter =
    plan.shelter_allocations.find(
      (s) =>
        s.zone_id === zoneId &&
        s.shelter_id === assignedRoute.destination_shelter_id
    ) ?? null;

  if (!assignedShelter) {
    return {
      status: "UNAVAILABLE",
      reason: `Verified shelter allocation for ${assignedRoute.destination_shelter_id} (${zoneId}) is missing.`,
      plan,
      zoneTts,
      assignedShelter: null,
      assignedRoute: null,
      isZoneLevelOnly: true,
      lastSyncedAt,
      expiresAt,
    };
  }

  return {
    status: "ELIGIBLE",
    reason: `Verified zone-level guidance active for ${zoneId} via ${assignedRoute.route_id}.`,
    plan,
    zoneTts,
    assignedShelter,
    assignedRoute,
    isZoneLevelOnly: true,
    lastSyncedAt,
    expiresAt,
  };
}

const DB_NAME = "tts_offline_pwa_v3";
const DB_VERSION = 2;
const STORE_PLANS = "approved_plans";
const STORE_PACKS = "village_packs";
const STORE_REPORTS = "pending_reports";
const STORE_INVALIDATED = "invalidated_plans";

export interface OfflineStorageAdapter {
  saveApprovedPlan(record: Omit<CachedApprovedPlan, "integrity_hash">): Promise<CachedApprovedPlan>;
  getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null>;
  listApprovedPlans(): Promise<CachedApprovedPlan[]>;
  saveVillagePack(pack: Omit<OfflineVillagePack, "integrity_hash">): Promise<OfflineVillagePack>;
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

export class InMemoryOfflineStorage implements OfflineStorageAdapter {
  private readonly plans = new Map<string, CachedApprovedPlan>();
  private readonly packs = new Map<string, OfflineVillagePack>();
  private readonly reports = new Map<string, QueuedFieldReport>();
  private readonly invalidated = new Map<string, InvalidatedPlanNotice>();

  async saveApprovedPlan(
    record: Omit<CachedApprovedPlan, "integrity_hash">
  ): Promise<CachedApprovedPlan> {
    if (
      record.approval_status !== "APPROVED_FOR_PUBLICATION" ||
      !record.payload.safety_verification.passed ||
      record.payload.official_approval?.decision !== "APPROVE"
    ) {
      throw new Error(
        "Only safety-verified APPROVED_FOR_PUBLICATION plans may be cached."
      );
    }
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
    if (
      record.approval_status !== "APPROVED_FOR_PUBLICATION" ||
      !record.payload.safety_verification.passed ||
      record.payload.official_approval?.decision !== "APPROVE"
    ) {
      throw new Error(
        "Only safety-verified APPROVED_FOR_PUBLICATION plans may be cached."
      );
    }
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
