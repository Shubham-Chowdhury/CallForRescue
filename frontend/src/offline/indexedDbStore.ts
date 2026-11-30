import type {
  DataProvenance,
  EvacuationPlanResponse,
  PlanLifecycleStatus,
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
  last_synced_at: string;
  expires_at: string;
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

export function isCachedPlanValidForGuidance(
  cached: CachedApprovedPlan | null,
  now: Date = new Date()
): boolean {
  if (!cached) return false;
  if (cached.approval_status !== "APPROVED_FOR_PUBLICATION") return false;
  return !isRecordExpired(cached.expires_at, now);
}

const DB_NAME = "tts_offline_pwa_v3";
const DB_VERSION = 1;
const STORE_PLANS = "approved_plans";
const STORE_PACKS = "village_packs";
const STORE_REPORTS = "pending_reports";

export interface OfflineStorageAdapter {
  saveApprovedPlan(record: CachedApprovedPlan): Promise<void>;
  getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null>;
  listApprovedPlans(): Promise<CachedApprovedPlan[]>;
  saveVillagePack(pack: OfflineVillagePack): Promise<void>;
  listVillagePacks(): Promise<OfflineVillagePack[]>;
  enqueueReport(report: QueuedFieldReport): Promise<{ inserted: boolean }>;
  updateReport(report: QueuedFieldReport): Promise<void>;
  listReports(): Promise<QueuedFieldReport[]>;
  clearAllOfflineData(): Promise<void>;
}

/**
 * In-memory offline storage fallback for SSR/Node tests where `window.indexedDB`
 * is unavailable, preserving identical uniqueness, expiry, and PII rules.
 */
export class InMemoryOfflineStorage implements OfflineStorageAdapter {
  private readonly plans = new Map<string, CachedApprovedPlan>();
  private readonly packs = new Map<string, OfflineVillagePack>();
  private readonly reports = new Map<string, QueuedFieldReport>();

  async saveApprovedPlan(record: CachedApprovedPlan): Promise<void> {
    if (record.approval_status !== "APPROVED_FOR_PUBLICATION") {
      throw new Error("Only APPROVED_FOR_PUBLICATION plans may be cached for offline guidance.");
    }
    this.plans.set(record.plan_id, record);
  }

  async getApprovedPlan(planId: string): Promise<CachedApprovedPlan | null> {
    return this.plans.get(planId) ?? null;
  }

  async listApprovedPlans(): Promise<CachedApprovedPlan[]> {
    return Array.from(this.plans.values());
  }

  async saveVillagePack(pack: OfflineVillagePack): Promise<void> {
    this.packs.set(pack.pack_id, pack);
  }

  async listVillagePacks(): Promise<OfflineVillagePack[]> {
    return Array.from(this.packs.values());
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
  }
}

/**
 * Browser IndexedDB implementation (`window.indexedDB`) with automatic schema setup.
 */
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

  async saveApprovedPlan(record: CachedApprovedPlan): Promise<void> {
    if (record.approval_status !== "APPROVED_FOR_PUBLICATION") {
      throw new Error("Only APPROVED_FOR_PUBLICATION plans may be cached for offline guidance.");
    }
    await this.runTx(STORE_PLANS, "readwrite", (s) => s.put(record));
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

  async saveVillagePack(pack: OfflineVillagePack): Promise<void> {
    await this.runTx(STORE_PACKS, "readwrite", (s) => s.put(pack));
  }

  async listVillagePacks(): Promise<OfflineVillagePack[]> {
    return this.runTx<OfflineVillagePack[]>(STORE_PACKS, "readonly", (s) =>
      s.getAll()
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
    ]);
  }
}

export function createOfflineStorage(): OfflineStorageAdapter {
  if (typeof indexedDB !== "undefined") {
    return new IndexedDbOfflineStorage();
  }
  return new InMemoryOfflineStorage();
}
