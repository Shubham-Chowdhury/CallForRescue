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

  it("renders Interactive Operational Map with 12 layers and synthetic fixture badge", () => {
    const html = renderToStaticMarkup(
      <OperationalMap
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
      />
    );
    expect(html).toContain("SYNTHETIC MAP FIXTURE");
    expect(html).toContain("Map Layers (12)");
    expect(html).toContain("District Boundary");
    expect(html).toContain("Flood-Risk Polygons");
    expect(html).toContain("Verified Closures");
    expect(html).toContain("SHLT-NORTH-01");
    expect(html).toContain("ZONE-PORT-02");
  });

  it("renders CHIEF Console with 8 agents, 5 divisions, and blocked gate indicator", () => {
    const html = renderToStaticMarkup(
      <ChiefConsole activePlan={blocked} liveEvents={[]} isMockMode={true} />
    );
    expect(html).toContain("FIXTURE EXECUTION TRACE");
    expect(html).toContain("AGT-01");
    expect(html).toContain("AGT-07");
    expect(html).toContain("AGT-08");
    expect(html).toContain("BLOCKED PLAN");
    expect(html).toContain("eng-03-run-20261130-002");
  });

  it("disables approval submission for blocked or expired plans in Safety & Approval Centre", () => {
    const blockedHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={blocked}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(blockedHtml).toContain("Approval Disabled (Safety Gate Blocked)");
    expect(blockedHtml).toContain("SAFE-04");
    expect(blockedHtml).toContain("disabled");

    const expiredHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={verified}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isPlanExpired={true}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(expiredHtml).toContain("Approval Disabled (Plan Expired / Stale)");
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
    expect(shelterHtml).toContain("SEG-BRIDGE-SOUTH flooded");

    const eventsCommsHtml = renderToStaticMarkup(
      <EventsCommsAnalyticsView
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
      />
    );
    expect(eventsCommsHtml).toContain("DRAFT — NOT PUBLISHED");
    expect(eventsCommsHtml).toContain("SYNTHETIC BENCHMARK FIXTURE");
    expect(eventsCommsHtml).toContain("CHIEF Dynamic Re-Planning");
  });
});
