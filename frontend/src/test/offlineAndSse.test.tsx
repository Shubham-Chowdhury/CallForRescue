import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { HouseholdPortal } from "../features/household/HouseholdPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import {
  InMemoryOfflineStorage,
  isCachedPlanValidForGuidance,
  type CachedApprovedPlan,
} from "../offline/indexedDbStore";
import {
  ChiefEventStreamProcessor,
  type ChiefSseEvent,
} from "../services/sseClient";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("Offline PWA Storage & Expired Plan Guardrails", () => {
  const verified = verifiedPlanFixture as EvacuationPlanResponse;
  const approvedPlan: EvacuationPlanResponse = {
    ...verified,
    lifecycle_status: "APPROVED_FOR_PUBLICATION",
  };

  it("refuses to cache unapproved plans and rejects expired offline plans", async () => {
    const store = new InMemoryOfflineStorage();

    await expect(
      store.saveApprovedPlan({
        plan_id: verified.plan_id,
        plan_version: "3.0.0",
        world_state_version: "ws-1",
        last_synced_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approval_status: "PENDING_OFFICIAL_APPROVAL",
        source_classification: "simulated",
        is_simulated: true,
        payload: verified,
      })
    ).rejects.toThrow(/APPROVED_FOR_PUBLICATION/);

    const expiredRecord: CachedApprovedPlan = {
      plan_id: approvedPlan.plan_id,
      plan_version: "3.0.0",
      world_state_version: "ws-1",
      last_synced_at: "2026-11-30T06:00:00Z",
      expires_at: "2026-11-30T06:30:00Z",
      approval_status: "APPROVED_FOR_PUBLICATION",
      source_classification: "simulated",
      is_simulated: true,
      payload: approvedPlan,
    };
    await store.saveApprovedPlan(expiredRecord);

    const nowAfterExpiry = new Date("2026-11-30T07:00:00Z");
    expect(isCachedPlanValidForGuidance(expiredRecord, nowAfterExpiry)).toBe(
      false
    );

    const html = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={null}
        cachedPlan={expiredRecord}
        villagePacks={[]}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isOnline={false}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(html).toContain("EXPIRED OFFLINE PLAN");
    expect(html).not.toContain("Approved Guidance Active");
  });

  it("deduplicates offline queued reports using client_submission_id", async () => {
    const store = new InMemoryOfflineStorage();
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

describe("ChiefEventStreamProcessor (SSE ordering, dedup & gap detection)", () => {
  it("orders out-of-sequence events, drops duplicates, and flags sequence gaps", () => {
    const processor = new ChiefEventStreamProcessor();
    const makeEvt = (sequence: number, event_id: string): ChiefSseEvent => ({
      event_id,
      sequence,
      type: "agent_completed",
      plan_id: "PLAN-1",
      agent_id: "AGT-02",
      summary: `Event ${sequence}`,
      timestamp: "2026-11-30T07:00:00Z",
    });

    // Event #2 arrives before #1
    const r2 = processor.ingest(makeEvt(2, "e2"));
    expect(r2.orderedEvents).toHaveLength(0);
    expect(r2.gapDetected).toBe(false);

    // Event #1 arrives -> flushes #1 and #2 in order
    const r1 = processor.ingest(makeEvt(1, "e1"));
    expect(r1.orderedEvents.map((e) => e.sequence)).toEqual([1, 2]);

    // Duplicate #2 dropped
    const dup = processor.ingest(makeEvt(2, "e2"));
    expect(dup.orderedEvents).toHaveLength(0);

    // Large gap (#8 while at #2) triggers gapDetected
    const gap = processor.ingest(makeEvt(8, "e8"));
    expect(gap.gapDetected).toBe(true);
  });
});
