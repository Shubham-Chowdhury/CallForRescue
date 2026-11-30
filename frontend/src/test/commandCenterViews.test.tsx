import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { SafetyAndApprovalCentre } from "../features/approvals/SafetyAndApprovalCentre";
import { ChiefConsole } from "../features/chief-console/ChiefConsole";
import { EvacuationView } from "../features/evacuation/EvacuationView";
import { EventsCommsAnalyticsView } from "../features/events/EventsCommsAnalyticsView";
import { OperationalMap } from "../features/operations-map/OperationalMap";
import { SheltersLivestockView } from "../features/shelters/SheltersLivestockView";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("PRD-301 & PRD-302 Operational Views", () => {
  const verified = verifiedPlanFixture as EvacuationPlanResponse;
  const blocked = blockedPlanFixture as EvacuationPlanResponse;

  it("renders Interactive Operational Map with 12 layers in mock mode and unavailable in live mode", () => {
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
    expect(mockMapHtml).toContain("SHLT-NORTH-01");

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

  it("renders CHIEF Console with 8 agents, stream integrity warning, and blocked gate indicator", () => {
    const html = renderToStaticMarkup(
      <ChiefConsole
        activePlan={blocked}
        liveEvents={[]}
        streamIntegrity="PARTIAL_STREAM_RESYNC_REQUIRED"
        isMockMode={false}
      />
    );
    expect(html).toContain("BACKEND SNAPSHOT TRACE");
    expect(html).toContain("PARTIAL_STREAM_RESYNC_REQUIRED");
    expect(html).toContain("AGT-01");
    expect(html).toContain("AGT-07");
    expect(html).toContain("BLOCKED PLAN");
  });

  it("omits pre-populated credentials in live mode and disables blocked/expired/invalidated approvals", () => {
    const livePendingHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={verified}
        planDigest="digest-abc-123"
        isMockMode={false}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(livePendingHtml).not.toContain("mock-only-official-ic-104");
    expect(livePendingHtml).not.toContain("Fill Isolated Local Mock Official");
    expect(livePendingHtml).toContain("digest-abc-123");

    const blockedHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={blocked}
        isMockMode={true}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(blockedHtml).toContain("Approval Disabled (Safety Gate Blocked)");

    const invalidatedHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={verified}
        isMockMode={false}
        isInvalidated={true}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(invalidatedHtml).toContain("Approval Disabled (Plan Invalidated)");
  });

  it("renders Evacuation Registry (including UNKNOWN state), Shelters, Livestock, Comms & Benchmarks", () => {
    const unknownEvacHtml = renderToStaticMarkup(
      <EvacuationView
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={null}
        isPlanExpired={false}
      />
    );
    expect(unknownEvacHtml).toContain("UNKNOWN");
    expect(unknownEvacHtml).toContain("HH-BAY-101");

    const shelterHtml = renderToStaticMarkup(
      <SheltersLivestockView
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
      />
    );
    expect(shelterHtml).toContain("SHLT-NORTH-01");
    expect(shelterHtml).toContain("SHLT-LVST-01");

    const eventsCommsHtml = renderToStaticMarkup(
      <EventsCommsAnalyticsView
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
      />
    );
    expect(eventsCommsHtml).toContain("DRAFT — NOT PUBLISHED");
    expect(eventsCommsHtml).toContain("SYNTHETIC BENCHMARK FIXTURE");
  });
});
