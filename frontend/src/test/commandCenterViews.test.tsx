import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { SafetyAndApprovalCentre } from "../features/approvals/SafetyAndApprovalCentre";
import { ChiefConsole } from "../features/chief-console/ChiefConsole";
import { OperationsOverview } from "../features/command-center/OperationsOverview";
import { EvacuationView } from "../features/evacuation/EvacuationView";
import { EventsCommsAnalyticsView } from "../features/events/EventsCommsAnalyticsView";
import { OperationalMap } from "../features/operations-map/OperationalMap";
import { SheltersLivestockView } from "../features/shelters/SheltersLivestockView";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("PRD-301 & PRD-302 Integrated vs Mock Isolation", () => {
  const verified = verifiedPlanFixture as EvacuationPlanResponse;
  const blocked = blockedPlanFixture as EvacuationPlanResponse;

  it("renders 12 layers in mock mode and unavailable notice in live mode", () => {
    const mockMapHtml = renderToStaticMarkup(
      <OperationalMap
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
        isMockMode={true}
      />
    );
    expect(mockMapHtml).toContain("SYNTHETIC GEOJSON SCHEMATIC");
    expect(mockMapHtml).toContain("Map Layers (12)");
    expect(mockMapHtml).toContain("Critical Infrastructure");
    expect(mockMapHtml).toContain("Fallback Routes");

    const liveMapHtml = renderToStaticMarkup(
      <OperationalMap
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
        isMockMode={false}
      />
    );
    expect(liveMapHtml).toContain("GEOGRAPHIC LAYERS UNAVAILABLE IN LIVE BACKEND");
    expect(liveMapHtml).not.toContain("SHLT-NORTH-01");
  });

  it("eliminates fixture contamination in integrated mode across all command views", () => {
    const overviewLive = renderToStaticMarkup(
      <OperationsOverview
        activePlan={verified}
        scenarios={[]}
        dataset={null}
        isMockMode={false}
      />
    );
    expect(overviewLive).toContain("API-DERIVED KPI ONLY");
    expect(overviewLive).toContain("N/A (API contract)");
    expect(overviewLive).not.toContain("South Delta Causeway Bridge Overtopped");

    const evacLive = renderToStaticMarkup(
      <EvacuationView
        dataset={null}
        activePlan={verified}
        isPlanExpired={false}
        isMockMode={false}
      />
    );
    expect(evacLive).toContain("Household-level registry unavailable in integrated backend");
    expect(evacLive).not.toContain("HH-BAY-101");

    const shelterLive = renderToStaticMarkup(
      <SheltersLivestockView
        dataset={null}
        activePlan={verified}
        isMockMode={false}
      />
    );
    expect(shelterLive).toContain("API ALLOCATIONS ONLY");
    expect(shelterLive).toContain("Livestock group telemetry unavailable");
    expect(shelterLive).not.toContain("SHLT-LVST-01");

    const eventsLive = renderToStaticMarkup(
      <EventsCommsAnalyticsView
        dataset={null}
        activePlan={{ ...verified, lifecycle_status: "APPROVED_FOR_PUBLICATION" }}
        isMockMode={false}
      />
    );
    expect(eventsLive).toContain("No approved communication artifacts in integrated mode");
    expect(eventsLive).toContain("Benchmark evaluation table unavailable in integrated mode");
    expect(eventsLive).not.toContain("Conventional Nearest-Shelter");
  });

  it("renders CHIEF Console with Developer A ExecutionEvent telemetry and stream integrity warnings", () => {
    const html = renderToStaticMarkup(
      <ChiefConsole
        activePlan={blocked}
        activeExecutionId="EXEC-101"
        liveEvents={[
          {
            event_id: "evt-1",
            execution_id: "EXEC-101",
            event_type: "safety.verified",
            state: "SAFETY_BLOCKED",
            task_id: "div5_safety",
            agent_id: "AGT-07",
            timestamp: "2026-11-30T07:01:00Z",
            payload: { passed: false },
          },
        ]}
        streamIntegrity="PARTIAL_STREAM_RESYNC_REQUIRED"
        isMockMode={false}
      />
    );
    expect(html).toContain("EXEC-101");
    expect(html).toContain("safety.verified");
    expect(html).toContain("PARTIAL_STREAM_RESYNC_REQUIRED");
    expect(html).toContain("BLOCKED PLAN");
  });

  it("omits pre-populated credentials in live mode and renders server metadata", () => {
    const livePendingHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={verified}
        planDigest="digest-abc-123"
        worldStateVersion="ws-server-42"
        planExpiresAt="2026-11-30T08:00:00Z"
        isMockMode={false}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(livePendingHtml).not.toContain("mock-only-official-ic-104");
    expect(livePendingHtml).not.toContain("Fill Isolated Local Mock Official");
    expect(livePendingHtml).toContain("digest-abc-123");
    expect(livePendingHtml).toContain("ws-server-42");
  });
});
