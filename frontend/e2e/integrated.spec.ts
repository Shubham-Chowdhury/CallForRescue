import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR =
  process.env.PLAYWRIGHT_SCREENSHOT_DIR ?? "test-results/screenshots-integrated";

test.describe("Real Full-Stack Integration vs rc/v3.0-integrated (Unmocked)", () => {
  test("full unmocked C10-C18 workflow, MapLibre WebGL, C11 field reports & PII redaction, C12 persisted events, C13 chief.plan_proposed, C15 invalidation, and first-session offline reload", async ({
    page,
    context,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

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
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page.getByRole("button", { name: "1. Feasible Evacuation" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await expect(
      page.getByText("PENDING OFFICIAL APPROVAL").first()
    ).toBeVisible();

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/01-district-command-centre.png`,
      fullPage: true,
    });

    // Open Evidence drawer to verify C10 nullable TTS & capture generated plan_id
    await page.getByRole("button", { name: "Evidence" }).click();
    await expect(
      page.getByText(/Unavailable \(Infeasible\)/i).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Unavailable \(no feasible route\)/i).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Prep only: 65\.0 min/i).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Full evacuation duration N\/A/i).first()
    ).toBeVisible();
    await expect(
      page.getByText(/No reachable shelter capacity \(4,500 residents unassigned\)/i).first()
    ).toBeVisible();

    // Capture generated plan_id for later invalidation verification
    const previewText = await page
      .getByRole("region", { name: "Evacuation plan preview" })
      .innerText();
    const planIdMatch = previewText.match(/PLAN-[A-Z0-9-]+/);
    expect(planIdMatch).not.toBeNull();
    const approvedPlanId = planIdMatch![0];
    await page.keyboard.press("Escape");

    // 2. Operational Map (C14: Real WebGL MapLibre vector map + 579a33d mapped junctions/linestrings + dynamic horizon)
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-hist-01")
    ).toBeVisible();
    await expect(
      page.getByText("SYNTHETIC_GEOSPATIAL_TOPOLOGY").first()
    ).toBeVisible();
    await expect(
      page.getByText(/validated_inundation_model: false/i).first()
    ).toBeVisible();
    await expect(page.getByText("NODE-JCT-1").first()).toBeVisible();
    await expect(
      page.getByText("MapLibre GL Vector Active (Offline Style)")
    ).toBeVisible();
    expect(
      await page.locator('[data-testid="maplibre-vector-canvas"] canvas').count()
    ).toBeGreaterThanOrEqual(1);
    const slider = page.locator("#map-timeline-slider");
    const sliderMax = await slider.getAttribute("max");
    expect(Number(sliderMax)).toBeGreaterThanOrEqual(180);
    await slider.fill("200");
    await page.getByRole("button", { name: "Zoom in map" }).click();
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.getByLabel("Search Scenario Nodes").fill("ZONE-COASTAL-01");
    await expect(page.getByText("SHLT-NORTH-01")).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/02-operational-map.png`,
      fullPage: true,
    });

    // 3. CHIEF Console (C13: chief.plan_proposed bounded evidence, deterministic fallback, DIV-03 unavailable)
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByText("COMPLETED EXECUTION REPLAY (SSE)")
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "CHIEF bounded planning evidence" })
    ).toBeVisible();
    await expect(page.getByText("deterministic_fallback").first()).toBeVisible();
    await expect(page.getByText(/Execution State:/i).first()).toBeVisible();
    await expect(page.getByText("UNAVAILABLE (DEFERRED)").first()).toBeVisible();
    await expect(
      page.getByText("COMPLETED (Deterministic)").first()
    ).toBeVisible();
    await expect(page.getByText("SKIPPED / NOT INVOKED").first()).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "CHIEF hierarchy and divisions" })
        .getByText("RUNNING", { exact: true })
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Expand DIV-01 roles and engines" })
      .click();
    await expect(page.getByText("ENG-01", { exact: true }).first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/03-chief-console.png`,
      fullPage: true,
    });

    // 4. Evacuation Planning (C10: ZONE-INLAND-02 +30.6 min SAFE_MARGIN, ZONE-COASTAL-01 Preparation Baseline Only)
    await page.getByRole("button", { name: "Evacuation & Receipts" }).click();
    await expect(
      page.getByRole("heading", { name: "EVACUATION PLANNING" })
    ).toBeVisible();
    await expect(page.getByText("ZONE-INLAND-02").first()).toBeVisible();
    await expect(page.getByText("SAFE MARGIN").first()).toBeVisible();
    await expect(page.getByText("+30.6 min").first()).toBeVisible();
    await expect(
      page.getByText("Unavailable (Infeasible)").first()
    ).toBeVisible();
    await expect(
      page.getByText(/Preparation Baseline Only \(65\.0m/i).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Route Transit: Unavailable \(no feasible route\)/i).first()
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/04-evacuation-planning.png`,
      fullPage: true,
    });

    // Page 04 — Default Evacuation Overview + Zone-wise Timeline at 1920x1080 and 1440x900
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(800);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-overview-1920x1080.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-overview-1440x900.png`,
      fullPage: false,
    });

    // Select feasible zone ZONE-INLAND-02 to verify timeline + inspector + route preview
    await page.getByRole("button", { name: /ZONE-INLAND-02/i }).first().click();
    await expect(
      page
        .getByRole("complementary", { name: "Plan inspector" })
        .getByText("ZONE-INLAND-02", { exact: true })
    ).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-feasible-inspector-1440x900.png`,
      fullPage: false,
    });

    // Select unresolved / infeasible zone ZONE-COASTAL-01
    await page.getByRole("button", { name: /ZONE-COASTAL-01/i }).first().click();
    await expect(
      page
        .getByRole("complementary", { name: "Plan inspector" })
        .getByText("Infeasible (Shelter-in-Place)")
    ).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-unresolved-1440x900.png`,
      fullPage: false,
    });

    // Allocation view (including split-zone / overflow rows)
    await page.getByRole("tab", { name: "Allocation" }).click();
    await expect(
      page.getByText(/POPULATION & SHELTER ALLOCATION/i)
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-allocation-1440x900.png`,
      fullPage: false,
    });

    // Engine Evidence view
    await page.getByRole("tab", { name: "Engine Evidence" }).click();
    await expect(
      page.getByText(/DETERMINISTIC COMPUTATIONAL EVIDENCE/i)
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-evidence-1440x900.png`,
      fullPage: false,
    });

    // Mobile 390x844 layout
    await page.getByRole("tab", { name: "Plan Overview" }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page04-evac-mobile-390x844.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    // 5. Shelter Management (SHLT-HIGH-GROUND-01 6,200 assigned / 13,000 avail)
    await page.getByRole("button", { name: "Shelters & Livestock" }).click();
    await expect(
      page.getByRole("heading", { name: /SHELTERS & RESOURCES/i })
    ).toBeVisible();
    await expect(page.getByText("SHLT-HIGH-GROUND-01").first()).toBeVisible();
    await expect(page.getByText("6200 / 13000").first()).toBeVisible();
    const livestockRegion = page.getByRole("region", {
      name: "Livestock evacuation management",
    });
    await expect(
      livestockRegion.getByText("UNAVAILABLE", { exact: true })
    ).toBeVisible();
    await expect(
      livestockRegion.getByText(
        "Livestock group telemetry unavailable for this scenario."
      )
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/05-shelter-management.png`,
      fullPage: true,
    });

    // Page 05 — Desktop & Mobile Screenshots
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page05-shelters-desktop-1920x1080.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page05-shelters-desktop-1440x900.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page05-shelters-mobile-390x844.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    // 6. Safety & Approvals (Page 06: zero autofill, unauthorized rejected, confirmation modal, valid approved)
    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await expect(
      page.getByRole("heading", { name: "OFFICIAL APPROVAL" })
    ).toBeVisible();
    await expect(page.locator("#approval-token-input")).toHaveAttribute(
      "autocomplete",
      "new-password"
    );

    // Capture Page 06 pending official approval screenshots at 1920x1080, 1440x900, and 390x844
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page06-approval-pending-1920x1080.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page06-approval-pending-1440x900.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page06-approval-mobile-390x844.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });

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
    await page.getByRole("button", { name: /APPROVE & PUBLISH/i }).click();
    await expect(
      page.getByRole("dialog", { name: /Confirm official approval/i })
    ).toBeVisible();
    await page.getByRole("button", { name: "Submit Official Approval" }).click();
    await expect(page.getByText("UNAUTHORIZED_OFFICIAL")).toBeVisible();

    await page
      .getByLabel(/Authenticated Official Credential/i)
      .fill("ic-e2e-token");
    await page
      .getByLabel(/Auditable Decision Rationale/i)
      .fill("Verified real ENG-01..ENG-04 receipts and AGT-07 safety report.");
    await page.getByRole("button", { name: /APPROVE & PUBLISH/i }).click();
    await page.getByRole("button", { name: "Submit Official Approval" }).click();
    await expect(
      page.getByText("APPROVED FOR PUBLICATION").first()
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page06-approval-published-1440x900.png`,
      fullPage: false,
    });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/06-safety-and-approvals.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 800 });

    // 7 & 8. Events, Comms & Analytics (Page 07: /api/v1/events persisted replay + EN vs AS/BRX + channels + deferred telephony + B6 analytics)
    await page
      .getByRole("button", { name: "Events, Comms & Analytics" })
      .click();
    await expect(
      page.getByRole("heading", { name: /EVENTS & COMMUNICATIONS/i })
    ).toBeVisible();
    await expect(page.getByText(/PERSISTED EVENT REPLAY/i).first()).toBeVisible();
    await expect(page.getByText(/APPROVED ARTIFACT \(APR-/).first()).toBeVisible();
    await expect(page.getByText(/BRIEF-/).first()).toBeVisible();
    await expect(page.getByText("TELEPHONY NOT CONFIGURED").first()).toBeVisible();
    await expect(page.getByText("SMS Delivery Unavailable").first()).toBeAttached();

    // Expand first event in Live Event Feed to verify inline details
    await page.locator(".tts-comms-evt__btn").first().click();

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page07-comms-desktop-1920x1080.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page07-comms-desktop-1440x900.png`,
      fullPage: false,
    });

    // Mobile 390x844 communication-first layout + separate Events tab
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page07-comms-mobile-390x844.png`,
      fullPage: true,
    });
    await page.getByRole("tab", { name: /Live Event Feed/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page07-events-mobile-390x844.png`,
      fullPage: true,
    });
    await page.getByRole("tab", { name: "Communications" }).click();
    await page.setViewportSize({ width: 1280, height: 800 });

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
    await expect(analyticsSection.getByText(/ms API/i).first()).toBeVisible();
    await expect(analyticsSection.getByText(/ms \(engine\)/i).first()).toBeVisible();
    await expect(
      analyticsSection.getByText(/coastal-cyclone-demo-v3/i).first()
    ).toBeVisible();
    await analyticsSection.screenshot({
      path: `${SCREENSHOT_DIR}/08-analytics-benchmarks.png`,
    });

    // 9. Citizen App Mobile Portal (390x844): minimal Warm-White emergency utility, focused screens, offline save
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Household Portal" }).click();
    const zoneSelect = page.getByLabel(/Select Zone/i);
    await zoneSelect.selectOption("ZONE-COASTAL-01");
    await expect(page.getByText("Guidance Status: UNAVAILABLE")).toBeVisible();
    await expect(page.getByText("No Feasible Evacuation Route")).toBeVisible();
    await expect(page.getByText(/negative margin \(85\.0m\)/i)).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/citizen-unavailable-390x844.png`,
      fullPage: true,
    });

    await zoneSelect.selectOption("ZONE-INLAND-02");
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();
    await expect(page.getByText("Evacuation Plan is Ready")).toBeVisible();
    await expect(
      page.getByText(/NOT HOUSEHOLD GPS NAVIGATION/i)
    ).toBeVisible();
    await page.getByRole("button", { name: "Save Approved Plan Offline" }).click();
    await expect(page.getByText(/Valid Offline Public Village Packs \(2\)/i)).toBeVisible();
    await expect(page.getByText(/OFFLINE PWA READY \(tts-v3-shell-v3/i)).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/citizen-home-approved-390x844.png`,
      fullPage: true,
    });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/09-household-mobile-portal.png`,
      fullPage: true,
    });

    // Focused Route screen
    await page.getByRole("button", { name: "View Route" }).click();
    await expect(page.getByText("VERIFIED CORRIDOR SUMMARY")).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/citizen-route-390x844.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Evacuation Route" }).click();

    // 10. BUG-012 / C17 FIRST-SESSION OFFLINE RELOAD (WITHOUT any 2nd online reload!)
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
    await expect(page.getByText(/callforrescue/i).first()).toBeVisible();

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

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Household Portal" }).click();
    await expect(page.getByText("OFFLINE (CACHED MODE)")).toBeVisible();
    await expect(
      page.getByText(
        /Offline guidance cannot reflect environmental changes or server plan invalidations/i
      )
    ).toBeVisible();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-COASTAL-01");
    await expect(page.getByText("Guidance Status: UNAVAILABLE")).toBeVisible();
    await page.getByLabel("Select Zone Assignment").selectOption("ZONE-INLAND-02");
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/citizen-offline-cached-390x844.png`,
      fullPage: true,
    });

    // Queue household ASSISTANCE_REQUEST via focused Request Assistance screen while offline
    await page.getByRole("button", { name: "Request Assistance" }).click();
    await page
      .getByLabel(/Report New Assistance Requirement/i)
      .fill("Need emergency boat evac near Ward 4");
    await page
      .getByRole("button", { name: "Queue Assistance Request" })
      .click();
    await expect(page.getByText("Saved offline").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/citizen-assistance-390x844.png`,
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Field Operations" }).click();
    await page
      .getByLabel("Target Segment / Shelter / Household ID")
      .fill("SEG-DIRECT-ESCAPE-4");
    await page
      .getByLabel("Field Observation Summary")
      .fill("Offline verification check: bridge abutment washed out at KM 4");
    await page
      .getByRole("button", { name: "Queue Offline Field Report" })
      .click();
    await expect(
      page.getByText("Offline verification check: bridge abutment washed out at KM 4")
    ).toBeVisible();
    await expect(page.getByText("SAVED LOCALLY").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page10-field-mobile-offline-390x844.png`,
      fullPage: true,
    });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/10-field-ops-mobile-portal.png`,
      fullPage: true,
    });

    // Reload offline a 2nd time to verify IndexedDB persistence + Cache Storage hygiene
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await page.getByRole("button", { name: "Field Operations" }).click();
    await expect(
      page.getByText("Offline verification check: bridge abutment washed out at KM 4")
    ).toBeVisible();
    await expect(
      page.getByText("Need emergency boat evac near Ward 4")
    ).toBeVisible();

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
    expect(
      cacheAudit.cachedUrls.some((p) => p.startsWith("/fonts/") && p.endsWith(".woff2"))
    ).toBe(true);

    // 11. C11 + C15 + C12: Reconnect online -> automatic sync -> PII redaction check -> official verify -> world-state invalidation
    await context.setOffline(false);

    // Auto-sync runs on reconnect (online event) and submits both queued reports to POST /api/v1/field-reports
    await expect(page.getByText("SUBMITTED").first()).toBeVisible({ timeout: 10000 });
    const registrySection = page.getByRole("region", {
      name: "Official field report verification queue",
    });
    await expect(
      registrySection.getByText("Offline verification check: bridge abutment washed out at KM 4")
    ).toBeVisible();

    // Unauthenticated view must redact ASSISTANCE_REQUEST personal details
    await expect(
      registrySection.getByText("REDACTED PRIVATE ASSISTANCE DETAILS")
    ).toBeVisible();
    await expect(
      registrySection.getByText("Need emergency boat evac near Ward 4")
    ).toHaveCount(0);

    // Authenticate official with ic-e2e-token -> assistance details revealed, verification unlocked
    await page
      .getByLabel(/Official Credential/i)
      .fill("ic-e2e-token");
    await page.getByRole("button", { name: "Authenticate Official" }).click();
    await expect(
      registrySection.getByText("Need emergency boat evac near Ward 4")
    ).toBeVisible();

    // Verify the ROAD_CLOSURE report via UI -> advances world state & invalidates prior approved plan
    await page
      .getByLabel("Official Verification Notes")
      .fill("Confirmed culvert washout via district patrol.");
    const roadClosureRow = registrySection
      .locator("tr")
      .filter({ hasText: "Offline verification check: bridge abutment washed out at KM 4" });
    await roadClosureRow.getByRole("button", { name: "Verify" }).click();
    await expect(roadClosureRow.getByText("VERIFIED")).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page10-field-desktop-verified-1440x900.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/11-field-ops-registry-verified.png`,
      fullPage: true,
    });

    // Verify repeat verification on the same report is rejected with 409 via direct API check
    const reportIdMatch = (await roadClosureRow.innerText()).match(/RPT-[A-Z0-9-]+/);
    expect(reportIdMatch).not.toBeNull();
    const dupVerify = await request.post(
      `http://127.0.0.1:8000/api/v1/field-reports/${reportIdMatch![0]}/verify`,
      {
        headers: { Authorization: "Bearer ic-e2e-token" },
        data: { decision: "VERIFIED", notes: "Duplicate check" },
      }
    );
    expect(dupVerify.status()).toBe(409);

    // C15: Verify prior plan shows WITHDRAWN in Command Centre & archived official_approval preserved while stale approval blocked (409)
    await page.getByRole("button", { name: "District Command Centre" }).click();
    await expect(
      page.getByText(/WITHDRAWN/i).first()
    ).toBeVisible();
    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await expect(
      page.getByText("WITHDRAWN", { exact: true }).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Historical Official Approval Record \(Archived/i)
    ).toBeVisible();
    await expect(page.getByText(/Capt\. R\. Nair/i).first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/12-safety-invalidated-archived-audit.png`,
      fullPage: true,
    });

    const staleApprove = await request.post(
      `http://127.0.0.1:8000/api/v1/plans/${approvedPlanId}/approval`,
      {
        headers: { Authorization: "Bearer ic-e2e-token" },
        data: {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "APPROVE",
          rationale: "Attempting approval after verified road closure world-state invalidation.",
          acknowledges_simulation_prototype: true,
        },
      }
    );
    expect(staleApprove.status()).toBe(409);

    // C12: Check /api/v1/events operational replay includes field_report.*, world_state.advanced, plan.invalidated
    await page
      .getByRole("button", { name: "Events, Comms & Analytics" })
      .click();
    await expect(page.getByText("field_report.submitted").first()).toBeVisible();
    await expect(page.getByText("field_report.verified").first()).toBeVisible();
    await expect(page.getByText("world_state.advanced").first()).toBeVisible();
    await expect(page.getByText("plan.invalidated").first()).toBeVisible();
    // Approved comms artifacts withdrawn on invalidation
    await expect(
      page.getByText("No approved communication artifacts in integrated mode")
    ).toBeVisible();

    // C15: Household Portal hides withdrawn offline packs
    await page.getByRole("button", { name: "Household Portal" }).click();
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toHaveCount(0);

    // Dynamic Road Closure scenario (`flash-flood-sim-02` blocking `SEG-EMBANKMENT-ACCESS-1`)
    await page.getByRole("button", { name: "District Command Centre" }).click();
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await expect(
      page.getByRole("button", { name: "3. Safety Gate Rejected" })
    ).toBeVisible();
    await page.getByRole("button", { name: "3. Safety Gate Rejected" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await page.getByRole("button", { name: "Evidence" }).click();
    await expect(
      page.getByRole("region", { name: "Evacuation plan preview" })
    ).toContainText("flash-flood-sim-02");
    await expect(
      page.getByText("SHELTER IN PLACE REQUIRED").first()
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (flash-flood-sim-02")
    ).toBeVisible();
    await expect(
      page.getByText("SEG-EMBANKMENT-ACCESS-1").first()
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page02-opmap-alternate-scenario-1440x900.png`,
      fullPage: false,
    });

    expect(pageErrors).toEqual([]);
  });

  test("marks cached offline guidance EXPIRED when browser clock passes expires_at (+60 min)", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto("/");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.getByLabel("Execution Mode").selectOption("live");
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page.getByRole("button", { name: "1. Feasible Evacuation" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await expect(
      page.getByText("PENDING OFFICIAL APPROVAL").first()
    ).toBeVisible();

    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await page
      .getByLabel(/Authenticated Official Credential/i)
      .fill("ic-e2e-token");
    await page.getByLabel("Official ID").fill("OFF-IC-104");
    await page.getByLabel("Official Name").fill("Capt. R. Nair");
    await page.getByLabel("Official Role").fill("Incident Commander");
    await page
      .getByLabel(/Auditable Decision Rationale/i)
      .fill("Approving fresh plan before +60m expiry verification.");
    await page
      .getByLabel(/I acknowledge this is a simulated\/historical prototype output/i)
      .check();
    await page
      .getByLabel(/I confirm my authoritative decision/i)
      .check();
    await page.getByRole("button", { name: /APPROVE & PUBLISH/i }).click();
    await page.getByRole("button", { name: "Submit Official Approval" }).click();
    await expect(
      page.getByText("APPROVED FOR PUBLICATION").first()
    ).toBeVisible();

    await page.getByRole("button", { name: "Household Portal" }).click();
    await page.getByRole("button", { name: "Save Approved Plan Offline" }).click();
    await expect(
      page.getByText(/Valid Offline Public Village Packs \(2\)/i)
    ).toBeVisible();

    await context.setOffline(true);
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
    await context.close();
  });

  test("Demo V3 workflow: baseline vs scheduled SEG-DIRECT-ESCAPE-4 @ T+180m + blocked SEG-ESTUARY-BRIDGE-5, UI-01 responsive views, before/after results, map corridors, and analytics", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await page.getByLabel("Execution Mode").selectOption("live");

    // 1. Apply Demo V3 preset (severity 1.0, buffer 10, no initial closures) & run Baseline
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page.getByRole("button", { name: /Demo V3: Baseline/i }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();

    // Verify UI-01 initial editorial metrics (12,500 / 12,500 / 0 / PASSED) & 27-feature GeoJSON badge
    const metricsStrip = page.getByRole("region", {
      name: "Authoritative district metrics",
    });
    await expect(metricsStrip).toContainText("12,500");
    await expect(metricsStrip).toContainText("PASSED");
    await expect(
      page.getByText(/GEOJSON \(27 FEATURES/i).first()
    ).toBeVisible();
    await page.waitForTimeout(450);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/ui01-desktop-baseline-1440x900.png`,
      fullPage: false,
    });

    // Verify baseline margins inside Evidence drawer
    await page.getByRole("button", { name: "Evidence" }).click();
    await expect(
      page.getByRole("region", { name: "Evacuation plan preview" })
    ).toContainText("coastal-cyclone-demo-v3");
    await expect(page.getByText("+40.5 min").first()).toBeVisible();
    await expect(page.getByText("+65.6 min").first()).toBeVisible();
    await expect(page.getByText("+53.0 min").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // 2. Schedule SEG-DIRECT-ESCAPE-4 at T+180m AND immediately block SEG-ESTUARY-BRIDGE-5
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page
      .getByLabel("Scheduled closure time for SEG-DIRECT-ESCAPE-4 in minutes")
      .fill("180");
    await page.getByRole("button", { name: "SEG-ESTUARY-BRIDGE-5" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();

    // Verify UI-01 recalculated editorial metrics (12,500 / 10,700 / 1,800 / PASSED) & live telemetry
    await expect(metricsStrip).toContainText("10,700");
    await expect(metricsStrip).toContainText("1,800");
    await expect(page.getByText(/229\.4 min/i).first()).toBeVisible();
    await expect(page.getByText(/\+30\.6 min/i).first()).toBeVisible();
    await expect(page.getByText(/SEG-ESTUARY-BRIDGE-5/i).first()).toBeVisible();
    await expect(page.getByText(/SEG-DIRECT-ESCAPE-4/i).first()).toBeVisible();

    // Capture UI-01 screenshots at 1440x900, 1920x1080, Tablet (1024x768), and Mobile (390x844)
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(1400);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/ui01-desktop-recalculated-1440x900.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/ui01-desktop-recalculated-1920x1080.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/ui01-tablet-1024x768.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/ui01-mobile-390x844.png`,
      fullPage: true,
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // Verify Before vs After Recalculation comparison inside Evidence drawer
    await page.getByRole("button", { name: "Evidence" }).click();
    const compareRegion = page.getByRole("region", {
      name: "Before vs after scenario recalculation comparison",
    });
    await expect(compareRegion).toBeVisible();
    await expect(compareRegion).toContainText("ZONE-INLAND-02");
    await expect(compareRegion).toContainText("+65.6 min");
    await expect(compareRegion).toContainText("+30.6 min");
    await expect(compareRegion).toContainText("SEG-LOWER-CAUSEWAY-3 -> SEG-MAIN-HIGHWAY-2");
    await expect(compareRegion).toContainText("ZONE-ESTUARY-03");
    await expect(compareRegion).toContainText("Unavailable (Infeasible)");
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/13-demo-v3-before-after-comparison.png`,
      fullPage: false,
    });
    await page.keyboard.press("Escape");

    // 3. Operational Map reflects updated corridors, scheduled closure, and blocked bridge
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-demo-v3")
    ).toBeVisible();
    await expect(
      page.getByText(/SEG-ESTUARY-BRIDGE-5.*\[BLOCKED\]/i)
    ).toBeVisible();
    await expect(
      page.getByText(/SEG-DIRECT-ESCAPE-4.*\[CLOSES @ T\+180m\]/i)
    ).toBeVisible();
    await expect(page.getByText("NODE-JCT-1").first()).toBeVisible();
    expect(
      await page.locator('[data-testid="maplibre-vector-canvas"] canvas').count()
    ).toBeGreaterThanOrEqual(1);
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(1400);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page02-opmap-default-1440x900.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole("button", { name: "Reset map view" }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page02-opmap-default-1920x1080.png`,
      fullPage: false,
    });

    // Expand Network Summary table & click Inspect on SEG-ESTUARY-BRIDGE-5 to verify inspector + summary
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: /Network Summary/i }).click();
    const summaryTable = page.getByRole("region", {
      name: "Detailed road network table",
    });
    await expect(summaryTable).toBeVisible();
    await summaryTable
      .locator("tr")
      .filter({ hasText: "SEG-ESTUARY-BRIDGE-5" })
      .getByRole("button", { name: "Inspect" })
      .click();
    await expect(
      page
        .getByRole("complementary", { name: "Scenario feature inspector" })
        .getByText("SEG-ESTUARY-BRIDGE-5")
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page02-opmap-inspector-summary-1440x900.png`,
      fullPage: true,
    });

    // Mobile 390x844 screenshot (bottom-sheet feature inspector + full-width map)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page02-opmap-mobile-390x844.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 3b. Page 03 — CHIEF Intelligence Console redesign verification & screenshots
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByRole("heading", { name: /CHIEF INTELLIGENCE/i })
    ).toBeVisible();
    await expect(
      page.getByRole("complementary", { name: "Execution inspector" })
    ).toBeVisible();
    await expect(page.getByText("EXECUTION SUMMARY")).toBeVisible();
    await expect(page.getByText("UNAVAILABLE —").first()).toBeVisible();
    await expect(page.getByText("PASSED ✓").first()).toBeVisible();

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page03-chief-default-1920x1080.png`,
      fullPage: false,
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page03-chief-default-1440x900.png`,
      fullPage: false,
    });

    // Expand computational division DIV-02 and inspect its roles & engine receipts
    await page
      .getByRole("button", { name: "Expand DIV-02 roles and engines" })
      .click();
    await page.getByRole("button", { name: /DIV-02/i }).first().click();
    await expect(
      page
        .getByRole("complementary", { name: "Execution inspector" })
        .getByText("DIV-02 · Human Evacuation")
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page03-chief-expanded-div02-1440x900.png`,
      fullPage: false,
    });

    // Select Independent Safety Critic (DIV-05) and verify all 6 invariants & non-overridable guardrails
    await page
      .getByRole("button", { name: /SAFETY VERIFICATION PASSED \(/i })
      .click();
    await expect(
      page
        .getByRole("complementary", { name: "Execution inspector" })
        .getByText("Independent Safety Critic")
    ).toBeVisible();
    await expect(
      page
        .getByRole("complementary", { name: "Execution inspector" })
        .getByText(/CHIEF cannot override the Safety Critic/i)
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page03-chief-safety-critic-1440x900.png`,
      fullPage: false,
    });

    // Verify Pipeline View and Evidence tabs render cleanly
    await page.getByRole("tab", { name: "Pipeline View" }).click();
    await expect(
      page.getByText(/Sequential execution dependencies recorded for/i)
    ).toBeVisible();
    await page.getByRole("tab", { name: "Evidence" }).click();
    await expect(
      page.getByText(/Deterministic Tool & Calculation Receipts/i)
    ).toBeVisible();
    await page.getByRole("tab", { name: "Execution Graph" }).click();

    // Mobile 390x844 vertical pipeline layout
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page03-chief-mobile-390x844.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 3c. Page 05 — Shelters & Resources on Demo V3 (3 zones, 2 shelters, 1,800 unresolved)
    await page.getByRole("button", { name: "Shelters & Livestock" }).click();
    await expect(
      page.getByRole("heading", { name: /SHELTERS & RESOURCES/i })
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page05-shelters-demo-v3-1440x900.png`,
      fullPage: false,
    });

    // 4. Analytics shows canonical hackathon_demo_results.json rows alongside live session KPIs
    await page.getByRole("button", { name: "Events, Comms & Analytics" }).click();
    const analyticsSection = page.getByRole("region", {
      name: "Simulation benchmark analytics",
    });
    await analyticsSection.scrollIntoViewIfNeeded();
    await expect(
      analyticsSection.getByText(/DEMO V3|Demo V3 Baseline Before Closure/i).first()
    ).toBeVisible();
    await expect(analyticsSection.getByText("12,500 / 12,500").first()).toBeVisible();
    await expect(analyticsSection.getByText("10,700 / 12,500").first()).toBeVisible();
    await expect(analyticsSection.getByText("0.604 ms (engine)").first()).toBeVisible();

    // 5. Page 08 — Dedicated Impact Analytics workspace on Demo V3 (1920x1080, 1440x900, 390x844)
    await page.getByRole("button", { name: "Impact Analytics" }).click();
    await expect(
      page.getByRole("heading", { name: "IMPACT ANALYTICS" })
    ).toBeVisible();
    await expect(page.getByText("36.0%").first()).toBeVisible();
    await expect(page.getByText("85.6%").first()).toBeVisible();
    await expect(page.getByText("+6,200").first()).toBeVisible();
    await expect(page.getByText("NO FEASIBLE ROUTE").first()).toBeVisible();

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page08-analytics-desktop-1920x1080.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page08-analytics-desktop-1440x900.png`,
      fullPage: false,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/page08-analytics-mobile-390x844.png`,
      fullPage: true,
    });

    expect(pageErrors).toEqual([]);
    await context.close();
  });
});
