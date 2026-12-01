import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { HouseholdPortal } from "../features/household/HouseholdPortal";
import {
  InMemoryOfflineStorage,
  computeOfflineIntegrityHash,
  evaluateHouseholdGuidanceEligibility,
  type ApprovedCommunicationArtifact,
  type CachedApprovedPlan,
} from "../offline/indexedDbStore";
import {
  ChiefEventStreamProcessor,
  type ChiefExecutionEvent,
} from "../services/sseClient";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("Step 3 & Step 4: Household Guidance Safety & Version-Bound Comms", () => {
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
      plan_digest: "rev-digest-1234567890",
    },
  };

  function makeCached(
    overrides: Partial<Omit<CachedApprovedPlan, "integrity_hash">> = {}
  ): CachedApprovedPlan {
    const base: Omit<CachedApprovedPlan, "integrity_hash"> = {
      plan_id: approvedPlan.plan_id,
      plan_revision: "rev-digest-1234567890",
      world_state_version: "ws-server-01",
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

  it("withholds live guidance when server world_state_version or expires_at metadata is unavailable", () => {
    const noWs = evaluateHouseholdGuidanceEligibility({
      livePlan: approvedPlan,
      livePlanRevision: "rev-digest-1234567890",
      liveWorldStateVersion: null,
      livePlanExpiresAt: "2026-11-30T08:06:00Z",
      cachedPlan: null,
      zoneId: "ZONE-BAY-01",
      invalidatedPlanIds: [],
      now: new Date("2026-11-30T07:30:00Z"),
    });
    expect(noWs.status).toBe("UNAVAILABLE");

    const noExp = evaluateHouseholdGuidanceEligibility({
      livePlan: approvedPlan,
      livePlanRevision: "rev-digest-1234567890",
      liveWorldStateVersion: "ws-server-01",
      livePlanExpiresAt: null,
      cachedPlan: null,
      zoneId: "ZONE-BAY-01",
      invalidatedPlanIds: [],
      now: new Date("2026-11-30T07:30:00Z"),
    });
    expect(noExp.status).toBe("UNAVAILABLE");
  });

  it("rejects negative margins, zero shelter assignments, and mismatched revisions", () => {
    const negativeMarginPlan: EvacuationPlanResponse = {
      ...approvedPlan,
      zone_tts_results: [
        {
          ...approvedPlan.zone_tts_results[0]!,
          safety_margin_minutes: -5.0,
          evacuation_status: "CRITICAL_DEFICIT",
        },
      ],
    };
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: negativeMarginPlan,
        livePlanRevision: "rev-digest-1234567890",
        liveWorldStateVersion: "ws-server-01",
        livePlanExpiresAt: "2026-11-30T08:06:00Z",
        cachedPlan: null,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        now: new Date("2026-11-30T07:30:00Z"),
      }).status
    ).toBe("UNAVAILABLE");

    const zeroShelterPlan: EvacuationPlanResponse = {
      ...approvedPlan,
      shelter_allocations: [
        {
          ...approvedPlan.shelter_allocations[0]!,
          assigned_population: 0,
        },
      ],
    };
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: zeroShelterPlan,
        livePlanRevision: "rev-digest-1234567890",
        liveWorldStateVersion: "ws-server-01",
        livePlanExpiresAt: "2026-11-30T08:06:00Z",
        cachedPlan: null,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        now: new Date("2026-11-30T07:30:00Z"),
      }).status
    ).toBe("UNAVAILABLE");

    // Do not substitute contract_version ("3.0.0") for plan revision
    expect(
      evaluateHouseholdGuidanceEligibility({
        livePlan: approvedPlan,
        livePlanRevision: "3.0.0",
        liveWorldStateVersion: "ws-server-01",
        livePlanExpiresAt: "2026-11-30T08:06:00Z",
        cachedPlan: null,
        zoneId: "ZONE-BAY-01",
        invalidatedPlanIds: [],
        now: new Date("2026-11-30T07:30:00Z"),
      }).status
    ).toBe("UNAVAILABLE");
  });

  it("handles split zone allocations and requires exact route-to-shelter match", () => {
    const splitPlan: EvacuationPlanResponse = {
      ...approvedPlan,
      shelter_allocations: [
        ...approvedPlan.shelter_allocations,
        {
          shelter_id: "SHLT-HIGHLAND-02",
          zone_id: "ZONE-BAY-01",
          assigned_population: 400,
          shelter_available_capacity: 1500,
          utilization_ratio: 0.27,
          unassigned_overflow: 0,
          calculation_ref: "eng-04-run-20261130-001",
        },
      ],
    };

    const res = evaluateHouseholdGuidanceEligibility({
      livePlan: splitPlan,
      livePlanRevision: "rev-digest-1234567890",
      liveWorldStateVersion: "ws-server-01",
      livePlanExpiresAt: "2026-11-30T08:06:00Z",
      cachedPlan: null,
      zoneId: "ZONE-BAY-01",
      invalidatedPlanIds: [],
      now: new Date("2026-11-30T07:30:00Z"),
    });
    expect(res.status).toBe("ELIGIBLE");
    expect(res.hasSplitZoneAllocation).toBe(true);
    expect(res.individualAssignmentRequired).toBe(true);
    expect(res.assignedRoute).toBeNull();
    expect(res.assignedShelters).toHaveLength(2);
    expect(res.splitShelterRoutes).toHaveLength(2);

    const splitHtml = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={splitPlan}
        livePlanRevision="rev-digest-1234567890"
        liveWorldStateVersion="ws-server-01"
        livePlanExpiresAt="2099-11-30T08:00:00Z"
        cachedPlan={null}
        villagePacks={[]}
        dataset={null}
        isMockMode={false}
        isOnline={true}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(splitHtml).toContain("INDIVIDUAL WARD ASSIGNMENT REQUIRED");
    expect(splitHtml).toContain("INDIVIDUAL ROUTE GUIDANCE WITHHELD");
  });

  it("requires independently approved version-bound communication artifacts and hides expired cached plans", () => {
    const expired = makeCached({ expires_at: "2026-11-30T07:10:00Z" });
    const expiredHtml = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={null}
        cachedPlan={expired}
        villagePacks={[]}
        dataset={null}
        isMockMode={false}
        isOnline={false}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(expiredHtml).toContain("Guidance Status: EXPIRED");
    expect(expiredHtml).toContain("APPROVED COMMUNICATION ARTIFACT UNAVAILABLE");

    const approvedArtifact: ApprovedCommunicationArtifact = {
      artifact_id: "COM-APP-01",
      plan_id: approvedPlan.plan_id,
      plan_revision: "rev-digest-1234567890",
      world_state_version: "ws-server-01",
      language: "en",
      language_label: "English",
      approval_id: "APR-COM-01",
      approved_by_role: "Incident Commander",
      expires_at: "2099-11-30T08:00:00Z",
      headline: "Official Approved Evacuation Bulletin",
      body: "Proceed via RTE-BAY-NORTH-01 to SHLT-NORTH-01.",
      audio_url: null,
    };

    const eligibleHtml = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={approvedPlan}
        livePlanRevision="rev-digest-1234567890"
        liveWorldStateVersion="ws-server-01"
        livePlanExpiresAt="2099-11-30T08:00:00Z"
        cachedPlan={null}
        villagePacks={[]}
        approvedCommunications={[approvedArtifact]}
        dataset={null}
        isMockMode={false}
        isOnline={true}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(eligibleHtml).toContain("APPROVED ARTIFACT (COM-APP-01)");
    expect(eligibleHtml).toContain("Official Approved Evacuation Bulletin");
    expect(eligibleHtml).toContain("Voice Playback Disabled");
  });

  it("blocks private PII in public village packs and deduplicates queued reports", async () => {
    const store = new InMemoryOfflineStorage();

    await expect(
      store.saveVillagePack({
        pack_id: "PACK-BAD",
        zone_id: "ZONE-BAY-01",
        village_name: "Sonapur",
        pack_version: "3.0.0",
        bound_plan_id: approvedPlan.plan_id,
        bound_plan_revision: "rev-digest-1234567890",
        bound_world_state_version: "ws-server-01",
        last_synced_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        public_shelters: [],
        public_route_summaries: [],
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
    const dup = await store.enqueueReport({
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
    expect(dup.inserted).toBe(false);
    expect((await store.listReports()).length).toBe(1);
  });

  it("does not mislabel infeasible SHELTER_IN_PLACE_REQUIRED positive lead gaps as negative margins (C1)", () => {
    const sipCoastalPlan: EvacuationPlanResponse = {
      ...approvedPlan,
      zone_tts_results: [
        {
          zone_id: "ZONE-COASTAL-01",
          mobilization_minutes: 25,
          clearance_minutes: 35,
          transit_minutes: null,
          safety_buffer_minutes: 5,
          time_to_safety_minutes: null,
          time_to_impact_minutes: 150,
          safety_margin_minutes: null,
          evacuation_feasible: false,
          preparation_estimate_minutes: 65,
          evacuation_status: "SHELTER_IN_PLACE_REQUIRED",
          recommended_route_id: null,
          calculation_ref: "eng-03-run-coastal",
        },
      ],
    };

    const res = evaluateHouseholdGuidanceEligibility({
      livePlan: sipCoastalPlan,
      livePlanRevision: "rev-digest-1234567890",
      liveWorldStateVersion: "ws-server-01",
      livePlanExpiresAt: "2099-11-30T08:00:00Z",
      cachedPlan: null,
      zoneId: "ZONE-COASTAL-01",
      invalidatedPlanIds: [],
      now: new Date("2026-11-30T07:30:00Z"),
    });
    expect(res.status).toBe("UNAVAILABLE");
    expect(res.reason).toContain("no feasible evacuation route");
    expect(res.reason).not.toContain("negative margin");
  });

  it("cleans up unsupported dev SW and tts-v3-shell-* caches without touching unrelated caches or IndexedDB", async () => {
    const { cleanupUnsupportedDevServiceWorkers } = await import(
      "../offline/serviceWorkerRegistration"
    );
    const deleted: string[] = [];
    let unregistered = 0;

    const origNav = globalThis.navigator;
    const origCaches = globalThis.caches;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        ...origNav,
        serviceWorker: {
          getRegistrations: async () => [
            {
              active: { scriptURL: "http://127.0.0.1:5173/sw.js" },
              unregister: async () => {
                unregistered += 1;
                return true;
              },
            },
          ],
        },
      },
    });
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: {
        keys: async () => ["tts-v3-shell-v2", "unrelated-origin-app-cache"],
        delete: async (k: string) => {
          deleted.push(k);
          return true;
        },
      },
    });

    try {
      const res = await cleanupUnsupportedDevServiceWorkers();
      expect(res.unregisteredCount).toBe(1);
      expect(unregistered).toBe(1);
      expect(deleted).toEqual(["tts-v3-shell-v2"]);
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: origNav,
      });
      Object.defineProperty(globalThis, "caches", {
        configurable: true,
        value: origCaches,
      });
    }
  });
});

describe("ChiefEventStreamProcessor (Developer A ExecutionEvent contract)", () => {
  it("validates ExecutionEvent schema, isolates execution_id, and detects sequence conflicts", () => {
    const processor = new ChiefEventStreamProcessor();
    const makeEvt = (
      event_id: string,
      execution_id = "EXEC-1",
      sequence?: number
    ): ChiefExecutionEvent => ({
      event_id,
      execution_id,
      event_type: "division.completed",
      state: "RUNNING",
      task_id: "div1",
      agent_id: "AGT-03",
      timestamp: "2026-11-30T07:00:00Z",
      payload: { summary: "ok" },
      sequence,
    });

    expect(processor.ingest({ bogus: true }).invalidPayload).toBe(true);

    const r2 = processor.ingest(makeEvt("e2", "EXEC-1", 2));
    expect(r2.orderedEvents).toHaveLength(0);
    expect(r2.gapDetected).toBe(true);

    const foreign = processor.ingest(makeEvt("e-foreign", "EXEC-OTHER", 1));
    expect(foreign.ignoredForeignExecution).toBe(true);

    const r1 = processor.ingest(makeEvt("e1", "EXEC-1", 1));
    expect(r1.orderedEvents.map((e) => e.event_id)).toEqual(["e1", "e2"]);

    const dup = processor.ingest(makeEvt("e2", "EXEC-1", 2));
    expect(dup.orderedEvents).toHaveLength(0);

    const conflict = processor.ingest(makeEvt("e2-conflict", "EXEC-1", 2));
    expect(conflict.conflictDetected).toBe(true);

    const fromLastEventId = processor.ingest(
      {
        event_id: "e3",
        execution_id: "EXEC-1",
        event_type: "execution.completed",
        state: "COMPLETED",
        task_id: null,
        agent_id: "AGT-01",
        timestamp: "2026-11-30T07:05:00Z",
        payload: { done: true },
      },
      "3"
    );
    expect(fromLastEventId.orderedEvents[0]?.sequence).toBe(3);
    expect(fromLastEventId.completedObserved).toBe(true);
    expect(processor.getLastAppliedSequence()).toBe(3);
  });
});
