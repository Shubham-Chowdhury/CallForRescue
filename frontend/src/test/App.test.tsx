import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { App } from "../App";
import { HouseholdPortalPreview } from "../features/household/HouseholdPortalPreview";
import { FieldOpsPreview } from "../features/volunteer/FieldOpsPreview";
import type { EvacuationPlanResponse } from "../types/contracts";

describe("PRD-103 Frontend Shell & Prototype Guardrails", () => {
  it("renders persistent simulation disclaimer, workspace tabs, and launcher shell", () => {
    const html = renderToStaticMarkup(<App />);
    expect(html).toContain("PROTOTYPE DECISION-SUPPORT:");
    expect(html).toContain("SIMULATED / REPLAY DATA");
    expect(html).toContain("FIXTURE MOCK ADAPTER");
    expect(html).toContain("District Command Centre");
    expect(html).toContain("Household Portal (Preview)");
    expect(html).toContain("Field Operations (Preview)");
    expect(html).toContain("Scenario Catalog &amp; Launcher");
    expect(html).toContain("Launch Simulation Scenario");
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

  it("renders Household and Field Operations previews with safety and multilingual support", () => {
    const verified = verifiedPlanFixture as EvacuationPlanResponse;
    const householdHtml = renderToStaticMarkup(
      <HouseholdPortalPreview plan={verified} />
    );
    expect(householdHtml).toContain("No Approved Public Evacuation Order");
    expect(householdHtml).toContain("অসমীয়া");

    const fieldHtml = renderToStaticMarkup(<FieldOpsPreview />);
    expect(fieldHtml).toContain("PENDING_VERIFICATION");
    expect(fieldHtml).toContain("Reports Require Verification");
  });
});
