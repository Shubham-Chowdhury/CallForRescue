import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.PLAYWRIGHT_SCREENSHOT_DIR ?? "test-results/screenshots-integrated";

test.describe("Real Full-Stack Integration vs rc/v3.0-integrated (Unmocked)", () => {
  test("full unmocked CHIEF+Engine workflow, SSE replay, auth, approval, world-state invalidation, offline, expiry & 10 UI screenshots", async ({
    page,
    context,
    request,
  }) => {
    await page.goto("/");

    // Switch UI explicitly from Fixture Mock to real Integrated Backend (/api/v1)
    await page.getByLabel("Execution Mode").selectOption("live");
    await expect(
      page.getByText("CHIEF DETERMINISTIC FALLBACK (/api/v1)", { exact: true })
    ).toBeVisible();

    // 1. Run real Feasible Cyclone Scenario (coastal-cyclone-hist-01, severity=0.5, buffer=5.0)
    await page.getByRole("button", { name: "1. Feasible Evacuation" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await expect(
      page.getByText("PENDING OFFICIAL APPROVAL").first()
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/01-district-command-centre.png`,
      fullPage: true,
    });

    // Capture generated plan_id for later invalidation verification
    const previewText = await page
      .getByRole("region", { name: "Evacuation plan preview" })
      .innerText();
    const planIdMatch = previewText.match(/PLAN-[A-Z0-9-]+/);
    expect(planIdMatch).not.toBeNull();
    const approvedPlanId = planIdMatch![0];

    // 2. Operational Map (Scenario-consistent topology, zero SHLT-NORTH-01 contamination)
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-hist-01")
    ).toBeVisible();
    await expect(page.getByText("SHLT-NORTH-01")).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/02-operational-map.png`,
      fullPage: true,
    });

    // 3. CHIEF Console (Real Execution ID + SSE Replay + 5 Divisions / 8 Agents)
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByText("COMPLETED EXECUTION REPLAY (SSE)")
    ).toBeVisible();
    await expect(page.getByText("ENG-01").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/03-chief-console.png`,
      fullPage: true,
    });

    // 4. Evacuation Planning (Actual engine numbers: ZONE-INLAND-02 +30.6 min SAFE_MARGIN)
    await page.getByRole("button", { name: "Evacuation & Receipts" }).click();
    await expect(page.getByText("ZONE-INLAND-02").first()).toBeVisible();
    await expect(page.getByText("SAFE MARGIN").first()).toBeVisible();
    await expect(page.getByText("+30.6 min").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/04-evacuation-planning.png`,
      fullPage: true,
    });

    // 5. Shelter Management (SHLT-HIGH-GROUND-01 6,200 assigned / 13,000 avail)
    await page.getByRole("button", { name: "Shelters & Livestock" }).click();
    await expect(page.getByText("SHLT-HIGH-GROUND-01").first()).toBeVisible();
    await expect(page.getByText("6200 / 13000").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/05-shelter-management.png`,
      fullPage: true,
    });

    // 6. Safety & Approvals: reject unauthorized token first, then approve with authorized Bearer token
    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await page
      .getByLabel(/Authenticated Official Credential/i)
      .fill("unauthorized-token");
    await page.getByLabel("Official ID").fill("OFF-IC-104");
    await page.getByLabel("Official Name").fill("Capt. R. Nair");
    await page.getByLabel("Official Role").fill("Incident Commander");
    await page
      .getByLabel(/Auditable Decision Rationale/i)
      .fill("Testing unauthorized token rejection against live SQLite backend.");
    await page
      .getByLabel(/I acknowledge this is a simulated\/historical prototype output/i)
      .check();
    await page
      .getByLabel(/I confirm my authoritative decision/i)
      .check();
    await page.getByRole("button", { name: "Submit Official Approval" }).click();
    await expect(page.getByText("UNAUTHORIZED_OFFICIAL")).toBeVisible();

    // Now submit valid credential (`ic-e2e-token`)
    await page
      .getByLabel(/Authenticated Official Credential/i)
      .fill("ic-e2e-token");
    await page
      .getByLabel(/Auditable Decision Rationale/i)
      .fill("Verified real ENG-01..ENG-04 receipts and AGT-07 safety report.");
    await page.getByRole("button", { name: "Submit Official Approval" }).click();
    await expect(
      page.getByText("APPROVED FOR PUBLICATION").first()
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/06-safety-and-approvals.png`,
      fullPage: true,
    });

    // 7 & 8. Events & Communications + Analytics Verified Benchmarks
    await page
      .getByRole("button", { name: "Events, Comms & Analytics" })
      .click();
    await expect(page.getByText(/APPROVED ARTIFACT \(APR-/).first()).toBeVisible();
    await expect(page.getByText(/BRIEF-/).first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/07-events-and-comms.png`,
      fullPage: false,
    });
    const analyticsSection = page.getByRole("region", {
      name: "Simulation benchmark analytics",
    });
    await analyticsSection.scrollIntoViewIfNeeded();
    await expect(
      analyticsSection.getByText("VERIFIED SYNTHETIC BENCHMARKS ONLY")
    ).toBeVisible();
    await analyticsSection.screenshot({
      path: `${SCREENSHOT_DIR}/08-analytics-benchmarks.png`,
    });

    // 9. Household Mobile Portal (390x844): withhold ZONE-COASTAL-01, verify ZONE-INLAND-02, save offline & verify offline persistence
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Household Portal" }).click();
    const zoneSelect = page.getByLabel(/Select Zone/i);
    await zoneSelect.selectOption("ZONE-COASTAL-01");
    await expect(page.getByText("Guidance Status: UNAVAILABLE")).toBeVisible();

    await zoneSelect.selectOption("ZONE-INLAND-02");
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();
    await page.getByRole("button", { name: "Save Approved Plan Offline" }).click();
    await expect(page.getByText(/Valid Offline Public Village Packs \(2\)/i)).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/09-household-mobile-portal.png`,
      fullPage: true,
    });

    // 10. Field Operations Mobile Portal (390x844): enqueue offline report
    await page.getByRole("button", { name: "Field Operations" }).click();
    await page
      .getByLabel("Target Segment / Shelter / Household ID")
      .fill("SEG-DIRECT-ESCAPE-4");
    await page
      .getByLabel("Field Observation Summary")
      .fill("Live verification check: embankment access clear at KM 4");
    await page
      .getByRole("button", { name: "Queue Offline Field Report" })
      .click();
    await expect(
      page.getByText("Live verification check: embankment access clear at KM 4")
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/10-field-ops-mobile-portal.png`,
      fullPage: true,
    });

    // Switch back to Desktop for Dynamic Road Closure & Server World-State Invalidation checks
    await page.setViewportSize({ width: 1280, height: 800 });

    // Offline startup & cached persistence check (persists live mode & IndexedDB plan offline)
    await page.reload();
    await context.setOffline(true);
    await page.getByRole("button", { name: "Household Portal" }).click();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-INLAND-02");
    await expect(page.getByText("OFFLINE (CACHED MODE)")).toBeVisible();
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();

    // Cached-data expiry check: advance browser clock +60 min (past server 30m expires_at) & reload
    await page.addInitScript(() => {
      const RealDate = Date;
      const offsetMs = 60 * 60 * 1000;
      class ShiftedDate extends RealDate {
        constructor(...args: ConstructorParameters<typeof Date>) {
          if (args.length === 0) {
            super(RealDate.now() + offsetMs);
          } else {
            super(...args);
          }
        }
        static now(): number {
          return RealDate.now() + offsetMs;
        }
      }
      window.Date = ShiftedDate as DateConstructor;
    });
    await page.reload();
    await page.getByRole("button", { name: "Household Portal" }).click();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-INLAND-02");
    await expect(page.getByText("Guidance Status: EXPIRED")).toBeVisible();
    await context.setOffline(false);

    // Advance World State via real authenticated API -> invalidates approvedPlanId (HTTP 409 on re-approval)
    const wsAdvance = await request.post(
      "http://127.0.0.1:8000/api/v1/scenarios/coastal-cyclone-hist-01/world-state",
      {
        headers: { Authorization: "Bearer ic-e2e-token" },
        data: { newly_blocked_segments: ["SEG-DIRECT-ESCAPE-4"] },
      }
    );
    expect(wsAdvance.status()).toBe(200);
    const staleApprove = await request.post(
      `http://127.0.0.1:8000/api/v1/plans/${approvedPlanId}/approval`,
      {
        headers: { Authorization: "Bearer ic-e2e-token" },
        data: {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "APPROVE",
          rationale: "Attempting approval after world-state invalidation.",
          acknowledges_simulation_prototype: true,
        },
      }
    );
    expect(staleApprove.status()).toBe(409);
    const staleBody = (await staleApprove.json()) as {
      detail?: string | { error_code?: string; message?: string };
    };
    const detailText =
      typeof staleBody.detail === "string"
        ? staleBody.detail
        : JSON.stringify(staleBody.detail ?? staleBody);
    expect(detailText).toMatch(/invalidated|world_state_version|STATE_TRANSITION_CONFLICT/i);

    // Dynamic Road Closure scenario (`flash-flood-sim-02` blocking `SEG-EMBANKMENT-ACCESS-1`)
    await page.getByRole("button", { name: "District Command Centre" }).click();
    await expect(page.getByText("flash-flood-sim-02").first()).toBeVisible();
    await page.getByRole("button", { name: "3. Safety Gate Rejected" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await expect(
      page.getByText("SHELTER IN PLACE REQUIRED").first()
    ).toBeVisible();
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (flash-flood-sim-02")
    ).toBeVisible();
    await expect(
      page.getByText("SEG-EMBANKMENT-ACCESS-1").first()
    ).toBeVisible();
  });
});
