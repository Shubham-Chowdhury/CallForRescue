import { expect, test } from "@playwright/test";
import verifiedPlan from "../../fixtures/api/evacuation_plan_response.sample.json" with { type: "json" };
import healthSample from "../../fixtures/api/health_response.sample.json" with { type: "json" };
import scenarioCatalog from "../../fixtures/api/scenario_catalog_response.sample.json" with { type: "json" };

const SCREENSHOT_DIR =
  process.env.PLAYWRIGHT_SCREENSHOT_DIR ?? "test-results/screenshots";

test.describe("Time-to-Safety V3.0 E2E & Offline PWA Verification", () => {
  test("mock command centre: launch scenario, render MapLibre/schematic map, CHIEF console, and official approval", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByText("FRONTEND FIXTURE MOCK", { exact: true })
    ).toBeVisible();

    // Wait for catalog load & launch Feasible Cyclone Scenario via Schedule closure drawer
    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await expect(
      page.getByText("PENDING OFFICIAL APPROVAL").first()
    ).toBeVisible();

    // Operational Map (MapLibre GL vector canvas or SVG schematic fallback)
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByRole("heading", { name: /District Operational Map/i })
    ).toBeVisible();

    const maplibreVisible = await page
      .getByTestId("maplibre-vector-canvas")
      .isVisible()
      .catch(() => false);
    if (maplibreVisible) {
      await expect(page.getByTestId("maplibre-vector-canvas")).toBeVisible();
    } else {
      await expect(
        page.getByRole("img", { name: /Interactive Bay Harbor District GeoJSON/i })
      ).toBeVisible();
    }
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/01-command-center-map.png`,
      fullPage: true,
    });

    // Switch to SVG Schematic fallback and inspect zone feature
    const toggleBtn = page.getByRole("button", { name: "Toggle map renderer" });
    if (await toggleBtn.textContent().then((t) => t?.includes("SVG Schematic"))) {
      await toggleBtn.click();
    }
    await expect(
      page.getByRole("img", { name: /Interactive Bay Harbor District GeoJSON/i })
    ).toBeVisible();

    // CHIEF Console inspection
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByRole("heading", { name: /CHIEF Hierarchical Multi-Agent Console/i })
    ).toBeVisible();
    await expect(page.getByText("AGT-01").first()).toBeVisible();
    await expect(page.getByText("AGT-07").first()).toBeVisible();

    // Safety & Approval workflow
    await page.getByRole("button", { name: "Safety & Approvals" }).click();
    await expect(
      page.getByRole("button", { name: /Fill Isolated Local Mock Official/i })
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Fill Isolated Local Mock Official/i })
      .click();
    await page
      .getByLabel(/Auditable Decision Rationale/i)
      .fill("Safety gate passed and shelters verified ready for publication.");
    await page
      .getByLabel(/I acknowledge this is a simulated\/historical prototype output/i)
      .check();
    await page
      .getByLabel(/I confirm my authoritative decision/i)
      .check();
    await page.getByRole("button", { name: /APPROVE & PUBLISH/i }).click();
    await page.getByRole("button", { name: "Submit Official Approval" }).click();

    await expect(page.getByText("APPROVED FOR PUBLICATION").first()).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/02-safety-approval-authorized.png`,
      fullPage: true,
    });

    // Save offline pack & test Household Portal on mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Household Portal" }).click();
    await expect(
      page.getByRole("heading", { name: /Household Evacuation Portal/i })
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save Approved Plan Offline" })
      .click();
    await expect(page.getByText(/Approved Zone-Level Guidance/i)).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/03-household-mobile-offline.png`,
      fullPage: true,
    });

    // Field Ops Volunteer Portal mobile screenshot + offline report enqueue
    await page.getByRole("button", { name: "Field Operations" }).click();
    await expect(
      page.getByRole("heading", { name: /Field Operations & Shelter Staff Portal/i })
    ).toBeVisible();
    await page
      .getByLabel("Field Observation Summary")
      .fill("Embankment seepage near Sector B culvert");
    await page
      .getByRole("button", { name: "Queue Offline Field Report" })
      .click();
    await expect(
      page.getByText("Embankment seepage near Sector B culvert")
    ).toBeVisible();
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/04-field-ops-mobile.png`,
      fullPage: true,
    });
  });

  test("integrated backend mode: reads X-TTS-Execution-Id, SSE replay, and scenario-consistent topology without mock leakage", async ({
    page,
  }) => {
    const cyclonePlan = {
      ...verifiedPlan,
      plan_id: "PLAN-INT-CYCLONE-01",
      scenario_id: "coastal-cyclone-hist-01",
      lifecycle_status: "PENDING_OFFICIAL_APPROVAL",
      official_approval: null,
      zone_tts_results: [
        {
          ...verifiedPlan.zone_tts_results[0],
          zone_id: "ZONE-COASTAL-01",
          recommended_route_id: "RTE-COASTAL-01",
        },
      ],
      route_assessments: [
        {
          route_id: "RTE-COASTAL-01",
          zone_id: "ZONE-COASTAL-01",
          destination_shelter_id: "SHLT-HIGH-GROUND-01",
          segment_ids: ["SEG-COASTAL-LINK-1", "SEG-MAIN-HIGHWAY-2"],
          total_distance_km: 22.7,
          estimated_transit_minutes: 40,
          congestion_factor: 1.0,
          is_available: true,
          blocked_segments: [],
          calculation_ref: "eng-02-run-int-1",
        },
      ],
      shelter_allocations: [
        {
          shelter_id: "SHLT-HIGH-GROUND-01",
          zone_id: "ZONE-COASTAL-01",
          assigned_population: 4500,
          shelter_available_capacity: 13000,
          utilization_ratio: 0.35,
          unassigned_overflow: 0,
          calculation_ref: "eng-04-run-int-1",
        },
      ],
    };

    await page.route("http://127.0.0.1:8000/api/v1/health", async (route) => {
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Expose-Headers":
            "X-TTS-Execution-Mode, X-TTS-Execution-Id, X-Plan-Digest, X-World-State-Version, X-Plan-Expires-At",
          "X-TTS-Execution-Mode": "chief_llm:gemini-2.5-flash",
        },
        body: JSON.stringify(healthSample),
      });
    });

    await page.route("http://127.0.0.1:8000/api/v1/scenarios**", async (route) => {
      if (route.request().url().endsWith("/scenarios/run")) {
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers":
              "X-TTS-Execution-Mode, X-TTS-Execution-Id, X-Plan-Digest, X-World-State-Version, X-Plan-Expires-At",
            "X-TTS-Execution-Mode": "chief_llm:gemini-2.5-flash",
            "X-TTS-Execution-Id": "EXEC-LIVE-55",
            "X-Plan-Digest": "digest-live-55",
            "X-World-State-Version": "ws-live-55",
            "X-Plan-Expires-At": "2099-11-30T10:00:00Z",
          },
          body: JSON.stringify(cyclonePlan),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "X-TTS-Execution-Mode": "chief_llm:gemini-2.5-flash",
        },
        body: JSON.stringify(scenarioCatalog),
      });
    });

    await page.route(
      "http://127.0.0.1:8000/api/v1/executions/EXEC-LIVE-55/events**",
      async (route) => {
        const sseBody = [
          "id: 1",
          "event: execution.started",
          `data: ${JSON.stringify({
            sequence: 1,
            event_id: "evt-live-1",
            execution_id: "EXEC-LIVE-55",
            event_type: "execution.started",
            state: "RUNNING",
            task_id: null,
            agent_id: "AGT-01",
            timestamp: "2026-11-30T08:00:00Z",
            payload: { scenario: "coastal-cyclone-hist-01" },
          })}`,
          "",
          "id: 2",
          "event: execution.completed",
          `data: ${JSON.stringify({
            sequence: 2,
            event_id: "evt-live-2",
            execution_id: "EXEC-LIVE-55",
            event_type: "execution.completed",
            state: "COMPLETED",
            task_id: null,
            agent_id: "AGT-01",
            timestamp: "2026-11-30T08:00:02Z",
            payload: { safety_passed: true },
          })}`,
          "",
          "",
        ].join("\n");
        await route.fulfill({
          status: 200,
          headers: {
            "Content-Type": "text/event-stream",
            "Access-Control-Allow-Origin": "*",
          },
          body: sseBody,
        });
      }
    );

    await page.goto("/");
    await page.getByLabel("Execution Mode").selectOption("live");
    await expect(
      page.getByText("CHIEF GEMINI-ASSISTED (gemini-2.5-flash)", { exact: true })
    ).toBeVisible();

    await page.getByRole("button", { name: "Schedule closure" }).click();
    await page.getByRole("button", { name: "Launch Simulation Scenario" }).click();
    await page.getByRole("button", { name: "Evidence" }).click();
    await expect(page.getByText("PLAN-INT-CYCLONE-01").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Check CHIEF Console replay distinction
    await page.getByRole("button", { name: "CHIEF Console" }).click();
    await expect(
      page.getByText("COMPLETED EXECUTION REPLAY (SSE)")
    ).toBeVisible();
    await expect(page.getByText("#2 [EXEC-LIVE-55]")).toBeVisible();

    // Check scenario-consistent topology without mock leakage
    await page.getByRole("button", { name: "Operational Map" }).click();
    await expect(
      page.getByText("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-hist-01")
    ).toBeVisible();
    await expect(page.getByText("NODE-JCT-1").first()).toBeVisible();
    await expect(page.getByText("SYNTHETIC_GEOSPATIAL_TOPOLOGY").first()).toBeVisible();
    await expect(page.getByText("SHLT-NORTH-01")).toHaveCount(0);

    await page.screenshot({
      path: `${SCREENSHOT_DIR}/05-integrated-cyclone-topology.png`,
      fullPage: true,
    });
  });
});
