import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.PLAYWRIGHT_SCREENSHOT_DIR ?? "test-results/screenshots-integrated";

test.describe("Real Full-Stack Integration vs rc/v3.0-integrated (Unmocked)", () => {
  test("full unmocked CHIEF+Engine workflow, MapLibre WebGL, C1-C9 checks, first-session offline reload without 2nd online reload & 10 screenshots", async ({
    page,
    context,
    request,
  }) => {
    await page.goto("/");

    // Wait for production SW controller on initial visit (Visit 1 — NO 2nd reload while online).
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Seed an unrelated origin cache to verify SW activation/pruning never deletes unrelated caches.
    await page.evaluate(async () => {
      const c = await caches.open("unrelated-origin-app-cache");
      await c.put("/unrelated-marker", new Response("preserve-me"));
    });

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

    // C1: Zone Coastal must clearly indicate INFEASIBLE / Transit Unavailable instead of misleading +85m slack
    await expect(
      page.getByText(/INFEASIBLE \(Transit N\/A; Prep diff \+85\.0 min\)/i).first()
    ).toBeVisible();
    await expect(
      page.getByText("Unavailable (no viable route)").first()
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

    // 2. Operational Map (C3: Real WebGL MapLibre vector map + dynamic horizon + zero fixture bleed)
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-hist-01")
    ).toBeVisible();
    await expect(
      page.getByText("MapLibre GL Vector Active (Offline Style)")
    ).toBeVisible();
    expect(
      await page.locator('[data-testid="maplibre-vector-canvas"] canvas').count()
    ).toBeGreaterThanOrEqual(1);
    const sliderMax = await page
      .locator("#map-timeline-slider")
      .getAttribute("max");
    expect(Number(sliderMax)).toBeGreaterThanOrEqual(180);
    await page.getByRole("button", { name: "Zoom in map" }).click();
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.getByLabel("Search Scenario Nodes").fill("ZONE-COASTAL-01");
    await expect(page.getByText("SHLT-NORTH-01")).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/02-operational-map.png`,
      fullPage: true,
    });

    // 3. CHIEF Console (C2: Real Execution ID, SSE Replay, canonical DIV-03 unavailable, deterministic mode)
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByText("COMPLETED EXECUTION REPLAY (SSE)")
    ).toBeVisible();
    await expect(page.getByText("UNAVAILABLE (DEFERRED)").first()).toBeVisible();
    await expect(
      page.getByText("COMPLETED (Deterministic)").first()
    ).toBeVisible();
    await expect(page.getByText("SKIPPED / NOT INVOKED").first()).toBeVisible();
    await expect(
      page.getByRole("region", { name: "CHIEF hierarchy and divisions" }).getByText("RUNNING", { exact: true })
    ).toHaveCount(0);
    await expect(page.getByText("ENG-01").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/03-chief-console.png`,
      fullPage: true,
    });

    // 4. Evacuation Planning (C1: ZONE-INLAND-02 +30.6 min SAFE_MARGIN, ZONE-COASTAL-01 INFEASIBLE)
    await page.getByRole("button", { name: "Evacuation & Receipts" }).click();
    await expect(page.getByText("ZONE-INLAND-02").first()).toBeVisible();
    await expect(page.getByText("SAFE MARGIN").first()).toBeVisible();
    await expect(page.getByText("+30.6 min").first()).toBeVisible();
    await expect(
      page.getByText(/INFEASIBLE \(Transit N\/A; Prep diff \+85\.0 min\)/i).first()
    ).toBeVisible();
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

    // 6. Safety & Approvals (C4: zero autofill, unauthorized rejected, valid approved, duplicate disabled)
    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await expect(page.locator("#approval-token-input")).toHaveAttribute(
      "autocomplete",
      "new-password"
    );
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

    // 7 & 8. Events & Communications (C8: EN approved vs AS/BRX disabled) + Analytics Benchmarks (C9)
    await page
      .getByRole("button", { name: "Events, Comms & Analytics" })
      .click();
    await expect(page.getByText(/APPROVED ARTIFACT \(APR-/).first()).toBeVisible();
    await expect(page.getByText(/BRIEF-/).first()).toBeVisible();
    await page.getByRole("button", { name: /Assamese/i }).click();
    await expect(
      page.getByText("No approved communication artifacts in integrated mode")
    ).toBeVisible();
    await page.getByRole("button", { name: "English" }).click();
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
    await expect(
      analyticsSection.getByText(/Population Conservation/i)
    ).toBeVisible();
    await analyticsSection.screenshot({
      path: `${SCREENSHOT_DIR}/08-analytics-benchmarks.png`,
    });

    // 9. Household Mobile Portal (390x844): withhold ZONE-COASTAL-01 accurately, verify ZONE-INLAND-02, save 2 packs offline
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Household Portal" }).click();
    const zoneSelect = page.getByLabel(/Select Zone/i);
    await zoneSelect.selectOption("ZONE-COASTAL-01");
    await expect(page.getByText("Guidance Status: UNAVAILABLE")).toBeVisible();
    await expect(page.getByText(/negative margin \(85\.0m\)/i)).toHaveCount(0);

    await zoneSelect.selectOption("ZONE-INLAND-02");
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();
    await page.getByRole("button", { name: "Save Approved Plan Offline" }).click();
    await expect(page.getByText(/Valid Offline Public Village Packs \(2\)/i)).toBeVisible();
    await expect(page.getByText(/OFFLINE PWA READY \(tts-v3-shell-v3/i)).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/09-household-mobile-portal.png`,
      fullPage: true,
    });

    // BUG-012 TASK 5 MANDATORY FIRST-SESSION OFFLINE RELOAD:
    // Go offline IMMEDIATELY WITHOUT any intervening second online reload!
    await page.setViewportSize({ width: 1280, height: 800 });
    await context.setOffline(true);

    const offlineBundleResponses: Array<{ url: string; status: number }> = [];
    const onOfflineResponse = (resp: { url: () => string; status: () => number }) => {
      const u = resp.url();
      if (u.startsWith("http://127.0.0.1:4173/")) {
        offlineBundleResponses.push({ url: u, status: resp.status() });
      }
    };
    page.on("response", onOfflineResponse);

    await page.reload();
    await expect(page.locator("#root")).not.toBeEmpty();
    await expect(
      page.getByText("Time-to-Safety V3.0 — CallForRescue")
    ).toBeVisible();

    // Verify all served offline shell/asset/worker requests returned 200 (zero blank-screen 503s)
    expect(
      offlineBundleResponses.some(
        (r) => r.url.includes("/assets/index-") && r.url.endsWith(".js") && r.status === 200
      )
    ).toBe(true);
    expect(
      offlineBundleResponses.some(
        (r) => r.url.includes("/assets/index-") && r.url.endsWith(".css") && r.status === 200
      )
    ).toBe(true);
    expect(offlineBundleResponses.every((r) => r.status === 200)).toBe(true);
    page.off("response", onOfflineResponse);

    // Verify offline household guidance, withheld coastal guidance, and offline disclaimer
    await page.getByRole("button", { name: "Household Portal" }).click();
    await expect(page.getByText("OFFLINE (CACHED MODE)")).toBeVisible();
    await expect(
      page.getByText(
        /Offline guidance cannot reflect environmental changes occurring after the last synchronization/i
      )
    ).toBeVisible();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-COASTAL-01");
    await expect(page.getByText("Guidance Status: UNAVAILABLE")).toBeVisible();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-INLAND-02");
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();

    // Queue household assistance offline & field report offline, then reload offline again and verify survival
    await page
      .getByLabel(/Report New Assistance Requirement/i)
      .fill("Need emergency boat evac near Ward 4");
    await page
      .getByRole("button", { name: "Queue Assistance Request" })
      .click();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Field Operations" }).click();
    await page
      .getByLabel("Target Segment / Shelter / Household ID")
      .fill("SEG-DIRECT-ESCAPE-4");
    await page
      .getByLabel("Field Observation Summary")
      .fill("Offline verification check: embankment access clear at KM 4");
    await page
      .getByRole("button", { name: "Queue Offline Field Report" })
      .click();
    await expect(
      page.getByText("Offline verification check: embankment access clear at KM 4")
    ).toBeVisible();
    await expect(page.getByText("QUEUED").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/10-field-ops-mobile-portal.png`,
      fullPage: true,
    });

    // Reload offline again and verify both queued offline submissions persisted in IndexedDB
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await page.getByRole("button", { name: "Field Operations" }).click();
    await expect(
      page.getByText("Offline verification check: embankment access clear at KM 4")
    ).toBeVisible();
    await expect(
      page.getByText("Need emergency boat evac near Ward 4")
    ).toBeVisible();

    // Verify Cache Storage hygiene & unrelated cache preservation
    const cacheAudit = await page.evaluate(async () => {
      const cacheNames = await caches.keys();
      const hasUnrelated = cacheNames.includes("unrelated-origin-app-cache");
      const shellCache = await caches.open("tts-v3-shell-v3");
      const cachedUrls = (await shellCache.keys()).map((req) =>
        new URL(req.url).pathname
      );
      return { cacheNames, hasUnrelated, cachedUrls };
    });
    expect(cacheAudit.hasUnrelated).toBe(true);
    expect(
      cacheAudit.cachedUrls.some(
        (p) => p.startsWith("/api/") || p.includes("household")
      )
    ).toBe(false);
    expect(cacheAudit.cachedUrls).toContain("/index.html");
    expect(
      cacheAudit.cachedUrls.some((p) => p.startsWith("/assets/maplibre-gl-worker"))
    ).toBe(true);

    // Cached-data expiry check while offline: advance browser clock +60 min (past 30m expires_at) & reload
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
