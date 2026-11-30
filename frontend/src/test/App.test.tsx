import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { App } from "../App";
import { HouseholdPortal } from "../features/household/HouseholdPortal";
import { FieldOpsPortal } from "../features/volunteer/FieldOpsPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("PRD-103 & Shell Guardrails", () => {
  it("renders persistent simulation disclaimer, workspace tabs, and 3 demo presets", () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain("PROTOTYPE DECISION-SUPPORT:");
    expect(html).toContain("SIMULATED / REPLAY DATA");
    expect(html).toContain("FRONTEND FIXTURE MOCK");
    expect(html).toContain("District Command Centre");
    expect(html).toContain("Household Portal");
    expect(html).toContain("Field Operations");
    expect(html).toContain("1. Feasible Evacuation");
    expect(html).toContain("2. Tight-Margin Closure");
    expect(html).toContain("3. Safety Gate Rejected");
  });

  it("renders verified plan preview with calculation_ref lineage and AGT-07 status", () => {
    const plan = verifiedPlanFixture as EvacuationPlanResponse;
    const html = renderToStaticMarkup(<App initialPlan={plan} />);
    expect(html).toContain(plan.plan_id);
    expect(html).toContain("PENDING OFFICIAL APPROVAL");
    expect(html).toContain("eng-03-run-20261130-001");
    expect(html).toContain("SAFE MARGIN");
    expect(html).toContain("TIGHT MARGIN");
    expect(html).toContain("override_permitted: false");
  });

  it("renders safety-blocked plan details and blocking reasons explicitly", () => {
    const blocked = blockedPlanFixture as EvacuationPlanResponse;
    const html = renderToStaticMarkup(<App initialPlan={blocked} />);
    expect(html).toContain("SAFETY CHECK BLOCKED");
    expect(html).toContain("AGT-07 Independent Safety Gate: BLOCKED");
    expect(html).toContain("SAFE-04");
    expect(html).toContain("SAFE-05");
  });

  it("renders Household and Field Operations portals with unapproved and offline guardrails", () => {
    const verified = verifiedPlanFixture as EvacuationPlanResponse;
    const householdHtml = renderToStaticMarkup(
      <HouseholdPortal
        activePlan={verified}
        cachedPlan={null}
        villagePacks={[]}
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        isMockMode={true}
        isOnline={true}
        onCacheApprovedPlan={() => {}}
        onClearOfflineData={() => {}}
        onSubmitAssistanceRequest={() => {}}
      />
    );
    expect(householdHtml).toContain("Guidance Status: UNAVAILABLE");
    expect(householdHtml).toContain("DRAFT — NOT AUTHORIZED FOR HOUSEHOLD GUIDANCE");
    expect(householdHtml).toContain("অসমীয়া");
    expect(householdHtml).toContain("बड़ो");

    const fieldHtml = renderToStaticMarkup(
      <FieldOpsPortal
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        reports={[]}
        isOnline={false}
        isSyncing={false}
        onEnqueueReport={() => {}}
        onSyncReports={() => {}}
      />
    );
    expect(fieldHtml).toContain("PENDING_VERIFICATION");
    expect(fieldHtml).toContain("OFFLINE (QUEUING LOCALLY)");
  });
});
