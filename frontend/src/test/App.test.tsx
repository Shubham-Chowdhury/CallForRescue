import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { App } from "../App";
import { HouseholdPortal } from "../features/household/HouseholdPortal";
import { FieldOpsPortal } from "../features/volunteer/FieldOpsPortal";
import { SYNTHETIC_DISTRICT_MAP_FIXTURE } from "../fixtures/districtMapFixture";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("PRD-103 & UI-00/UI-01 Shell Guardrails", () => {
  it("renders persistent simulation disclaimer, Swiss editorial rail, and UI-01 command controls", () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain("PROTOTYPE DECISION-SUPPORT:");
    expect(html).toContain("SIMULATED / REPLAY DATA");
    expect(html).toContain("FRONTEND FIXTURE MOCK");
    expect(html).toContain("District Command Centre");
    expect(html).toContain("Household Portal");
    expect(html).toContain("Field Operations");
    expect(html).toContain("Schedule closure");
    expect(html).toContain("Report blocked road");
    expect(html).toContain("Recalculate");
    expect(html).toContain("Evidence");
    expect(html).toContain("EXECUTION GRAPH");
  });

  it("renders verified plan editorial metrics and CHIEF execution graph evidence", () => {
    const plan = verifiedPlanFixture as EvacuationPlanResponse;
    const html = renderToStaticMarkup(<App initialPlan={plan} />);
    expect(html).toContain("PENDING OFFICIAL APPROVAL");
    expect(html).toContain("POPULATION AT RISK");
    expect(html).toContain("FEASIBLE ASSIGNMENTS");
    expect(html).toContain("UNRESOLVED");
    expect(html).toContain("PASSED");
    expect(html).toContain("SAFETY VERIFY");
  });

  it("renders safety-blocked plan editorial verdict explicitly", () => {
    const blocked = blockedPlanFixture as EvacuationPlanResponse;
    const html = renderToStaticMarkup(<App initialPlan={blocked} />);
    expect(html).toContain("SAFETY CHECK BLOCKED");
    expect(html).toContain("BLOCKED");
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
