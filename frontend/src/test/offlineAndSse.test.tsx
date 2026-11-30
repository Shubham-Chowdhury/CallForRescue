import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { HouseholdPortal } from "../features/household/HouseholdPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import {
  InMemoryOfflineStorage,
  computeOfflineIntegrityHash,
  evaluateHouseholdGuidanceEligibility,
  type CachedApprovedPlan,
} from "../offline/indexedDbStore";
import {
  ChiefEventStreamProcessor,
  type ChiefSseEvent,
} from "../services/sseClient";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("Household Guidance Eligibility & Offline PWA Security", () => {
  const verified = verifiedPlanFixture as EvacuationPlanResponse;
  const approvedPlan: EvacuationPlanResponse = {
    ...verified,
    lifecycle_status: "APPROVED_FOR_PUBLICATION",
    official_approval: {
      approval_id: "APR-001",
      plan_id: verified.plan_id,
      official_id: "OFF-IC-104",
      official_name: "Capt. R. Nair",
      official_role: "Incident Commander",
      decision: "APPROVE",
      rationale: "Verified safety gate and corridor capacity.",
      acknowledges_simulation_prototype: true,
      decided_at: "2026-11-30T07:05:00Z",
      plan_digest: "digest-1234567890abcdef",
    },
  };

  function makeCached(
    overrides: Partial<Omit<CachedApprovedPlan, "integrity_hash">> = {}
  ): CachedApprovedPlan {
    const base: Omit<CachedApprovedPlan, "integrity_hash"> = {
      plan_id: approvedPlan.plan_id,
      plan_version: approvedPlan.contract_version,
      world_state_version: "ws-1",
      last_synced_at: "2026-11-30T07:06:00Z",
      expires_at: "2026-11-30T08:06:00Z",
      approval_status: "APPROVED_FOR_PUBLICATION",
      source_classification: "simulated",
      is_simulated: true,
      payload: approvedPlan,
      ...overrides,
    };
    return {
      ...base,
      integrity_hash: computeOfflineIntegrityHash(base),
    };
  }

  it("rejects route fallback by zone_id when recommended_route_id is unavailable", () => {
    const planWithUnavailableRecommended: EvacuationPlanResponse = {
      ...approvedPlan,
      route_assessments: [
        // Exact recommended route marked unavailable
        {
          ...approvedPlan.route_assessments[0]!,
          is_available: false,
        },
        // Another route in the SAME zone that IS available — must NOT be silently picked!
        {
          ...approvedPlan.route_assessments[0]!,
          route_id: "RTE-ALT-UNASSIGNED",
          is_available: true,
        },
      ],
    };

    const result = evaluateHouseholdGuidanceEligibility({
      livePlan: planWithUnavailableRecommended,
      cachedPlan: null,
      zoneId: "ZONE-BAY-01",
      invalidatedPlanIds: [],
    });
    expect(result.status).toBe("UNAVAILABLE");
    expect(result.assignedRoute).toBeNull();
  });

  it("blocks invalidated, superseded, tampered, and expired cached plans without silent fallback", async () => {
    const store = new InMemoryOfflineStorage();
    const cached = await store.saveApprovedPlan({
      plan_id: approvedPlan.plan_id,
      plan_version: approvedPlan.contract_version,
      world_state_version: "ws-1",
      last_synced_at: "2026-11-30T07:06:00Z",
      expires_at: "2026-11-30T08:06:00Z",
      approval_status: "APPROVED_FOR_PUBLICATION",
      source_classification: "simulated",
      is_simulated: true,
      payload: approvedPlan,
    });

    const validNow = new Date("2026-11-30T07:30:00Z");

    // 1. Valid when non-expired and matching world-state
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: null,
        cachedPlan: cached,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        latestWorldStateVersion: "ws-1",
        now: validNow,
      }).status
    ).toBe("ELIGIBLE");

    // 2. Invalidated plan is blocked
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: null,
        cachedPlan: cached,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [approvedPlan.plan_id],
        now: validNow,
      }).status
    ).toBe("INVALIDATED");

    // 3. Superseded world-state version is blocked
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: null,
        cachedPlan: cached,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        latestWorldStateVersion: "ws-2",
        now: validNow,
      }).status
    ).toBe("INVALIDATED");

    // 4. Tampered cache fails integrity verification
    const tampered: CachedApprovedPlan = {
      ...cached,
      integrity_hash: "0000000000000000",
    };
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: null,
        cachedPlan: tampered,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        now: validNow,
      }).status
    ).toBe("UNAVAILABLE");

    // 5. Expired cached plan renders EXPIRED in HouseholdPortal
    const expired = makeCached({ expires_at: "2026-11-30T07:10:00Z" });
    const html = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={null}
        cachedPlan={expired}
        villagePacks={[]}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isOnline={false}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(html).toContain("Guidance Status: EXPIRED");
    expect(html).toContain("DRAFT — NOT APPROVED FOR HOUSEHOLD GUIDANCE");
  });

  it("blocks private household PII in public village packs and deduplicates queued reports", async () => {
    const store = new InMemoryOfflineStorage();

    await expect(
      store.saveVillagePack({
        pack_id: "PACK-BAD",
        zone_id: "ZONE-BAY-01",
        village_name: "Sonapur",
        pack_version: "3.0.0",
        bound_plan_id: approvedPlan.plan_id,
        bound_plan_version: "3.0.0",
        last_synced_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        public_shelters: [],
        public_route_summaries: [],
        approved_instructions_en: "Proceed",
        approved_instructions_as: "আগবাঢ়ক",
        // @ts-expect-error testing runtime PII rejection
        household_id: "HH-PRIVATE-01",
      })
    ).rejects.toThrow(/never contain private household identifiers/);

    const first = await store.enqueueReport({
      client_submission_id: "SUB-001",
      category: "ROAD_CLOSURE",
      target_id: "SEG-BRIDGE-SOUTH",
      summary: "Causeway flooded",
      severity: "CRITICAL",
      verification_state: "PENDING_VERIFICATION",
      sync_status: "QUEUED",
      created_at: new Date().toISOString(),
      last_attempt_at: null,
      conflict_reason: null,
    });
    const duplicate = await store.enqueueReport({
      client_submission_id: "SUB-001",
      category: "ROAD_CLOSURE",
      target_id: "SEG-BRIDGE-SOUTH",
      summary: "Causeway flooded",
      severity: "CRITICAL",
      verification_state: "PENDING_VERIFICATION",
      sync_status: "QUEUED",
      created_at: new Date().toISOString(),
      last_attempt_at: null,
      conflict_reason: null,
    });

    expect(first.inserted).toBe(true);
    expect(duplicate.inserted).toBe(false);
    expect((await store.listReports()).length).toBe(1);
  });
});

describe("ChiefEventStreamProcessor (SSE validation, isolation, conflict & gap detection)", () => {
  it("validates schemas, isolates execution_id, detects sequence conflicts, and orders events", () => {
    const processor = new ChiefEventStreamProcessor();
    const makeEvt = (
      sequence: number,
      event_id: string,
      execution_id = "EXEC-1"
    ): ChiefSseEvent => ({
      event_id,
      execution_id,
      sequence,
      type: "agent_completed",
      plan_id: "PLAN-1",
      agent_id: "AGT-02",
      summary: `Event ${sequence}`,
      timestamp: "2026-11-30T07:00:00Z",
    });

    // Malformed payload rejected
    expect(processor.ingest({ bogus: true }).invalidPayload).toBe(true);

    // #2 out-of-order buffered -> gapDetected
    const r2 = processor.ingest(makeEvt(2, "e2"));
    expect(r2.orderedEvents).toHaveLength(0);
    expect(r2.gapDetected).toBe(true);

    // Foreign execution_id isolated & ignored
    const foreign = processor.ingest(makeEvt(1, "e-foreign", "EXEC-OTHER"));
    expect(foreign.ignoredForeignExecution).toBe(true);

    // #1 arrives -> flushes #1 and #2
    const r1 = processor.ingest(makeEvt(1, "e1"));
    expect(r1.orderedEvents.map((e) => e.sequence)).toEqual([1, 2]);
    expect(r1.gapDetected).toBe(false);

    // Duplicate #2 suppressed
    const dup = processor.ingest(makeEvt(2, "e2"));
    expect(dup.orderedEvents).toHaveLength(0);
    expect(dup.conflictDetected).toBe(false);

    // Conflicting sequence #2 with DIFFERENT event_id flagged
    const conflict = processor.ingest(makeEvt(2, "e2-conflicting"));
    expect(conflict.conflictDetected).toBe(true);
  });
});
