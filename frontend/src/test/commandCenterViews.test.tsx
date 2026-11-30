import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import blockedPlanFixture from "../../../fixtures/api/safety_blocked_plan_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { ImpactAnalyticsView } from "../features/analytics/ImpactAnalyticsView";
import { SafetyAndApprovalCentre } from "../features/approvals/SafetyAndApprovalCentre";
import { ChiefConsole } from "../features/chief-console/ChiefConsole";
import { OperationsOverview } from "../features/command-center/OperationsOverview";
import { PlanPreviewPanel } from "../features/command-center/PlanPreviewPanel";
import { EvacuationView } from "../features/evacuation/EvacuationView";
import { EventsCommsAnalyticsView } from "../features/events/EventsCommsAnalyticsView";
import { OperationalMap } from "../features/operations-map/OperationalMap";
import { SheltersLivestockView } from "../features/shelters/SheltersLivestockView";
import { FieldOpsPortal } from "../features/volunteer/FieldOpsPortal";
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
    expect(mockMapHtml).toContain("Fixture Simulation · Mock");
    expect(mockMapHtml).toContain("Population zones");
    expect(mockMapHtml).toContain("Evacuation routes");
    expect(mockMapHtml).toContain("Explore the map");
    expect(mockMapHtml).toContain("Network Summary");

    const liveMapHtml = renderToStaticMarkup(
      <OperationalMap
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={verified}
        isMockMode={false}
      />
    );
    expect(liveMapHtml).toContain("GEOGRAPHIC LAYERS UNAVAILABLE IN LIVE BACKEND");
    expect(liveMapHtml).not.toContain("SHLT-NORTH-01");

    const cycloneScenarioPlan: EvacuationPlanResponse = {
      ...verified,
      scenario_id: "coastal-cyclone-hist-01",
      zone_tts_results: [
        {
          ...verified.zone_tts_results[0],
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
          calculation_ref: "eng-02-run-1",
        },
      ],
    };

    const cycloneMapHtml = renderToStaticMarkup(
      <OperationalMap
        dataset={SYNTHETIC_DISTRICT_MAP_FIXTURE}
        activePlan={cycloneScenarioPlan}
        isMockMode={false}
      />
    );
    expect(cycloneMapHtml).toContain("SCENARIO-CONSISTENT TOPOLOGY (coastal-cyclone-hist-01");
    expect(cycloneMapHtml).toContain("ZONE-COASTAL-01 (Coastal Estuary Flats)");
    expect(cycloneMapHtml).toContain("SHLT-HIGH-GROUND-01");
    expect(cycloneMapHtml).toContain("SEG-DIRECT-ESCAPE-4");
    expect(cycloneMapHtml).toContain("NODE-JCT-1");
    expect(cycloneMapHtml).toContain("SYNTHETIC_GEOSPATIAL_TOPOLOGY");
    expect(cycloneMapHtml).toContain("validated_inundation_model: false");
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
        initialView="schedule"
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
    expect(eventsLive).toContain("VERIFIED SYNTHETIC BENCHMARKS ONLY");
    expect(eventsLive).toContain("N/A (HO-INT-002)");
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

    const replayHtml = renderToStaticMarkup(
      <ChiefConsole
        activePlan={verified}
        activeExecutionId="EXEC-102"
        liveEvents={[
          {
            event_id: "evt-2",
            execution_id: "EXEC-102",
            event_type: "execution.completed",
            state: "COMPLETED",
            task_id: null,
            agent_id: "AGT-01",
            timestamp: "2026-11-30T07:05:00Z",
            payload: { done: true },
            sequence: 7,
          },
        ]}
        streamIntegrity="REPLAY_OF_COMPLETED_EXECUTION"
        isMockMode={false}
      />
    );
    expect(replayHtml).toContain("COMPLETED EXECUTION REPLAY (SSE)");
    expect(replayHtml).toContain("#7 [EXEC-102]");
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
    expect(livePendingHtml).toContain('autoComplete="off"');
    expect(livePendingHtml).toContain('autoComplete="new-password"');
  });

  it("enforces C10 nullable infeasible timing clarity and C2/C13 canonical CHIEF status", () => {
    const infeasiblePlan: EvacuationPlanResponse = {
      ...verified,
      zone_tts_results: [
        {
          zone_id: "ZONE-COASTAL-01",
          mobilization_minutes: 25,
          clearance_minutes: 35,
          transit_minutes: null,
          safety_buffer_minutes: 5,
          time_to_safety_minutes: null,
          time_to_impact_minutes: 150,
          safety_margin_minutes: null,
          evacuation_feasible: false,
          preparation_estimate_minutes: 65,
          evacuation_status: "SHELTER_IN_PLACE_REQUIRED",
          recommended_route_id: null,
          calculation_ref: "eng-03-run-coastal",
        },
      ],
      route_assessments: [
        {
          route_id: "RTE-COASTAL-01",
          zone_id: "ZONE-COASTAL-01",
          destination_shelter_id: "SHLT-HIGH-GROUND-01",
          segment_ids: ["SEG-DIRECT-ESCAPE-4"],
          total_distance_km: 18.2,
          estimated_transit_minutes: 170,
          congestion_factor: 1.4,
          is_available: false,
          blocked_segments: ["SEG-DIRECT-ESCAPE-4"],
          calculation_ref: "eng-02-run-coastal",
        },
      ],
      agent_trace: verified.agent_trace.filter(
        (t) => t.agent_id !== "AGT-02" && t.agent_id !== "AGT-04"
      ),
      division_assessments: [
        ...verified.division_assessments.filter((d) => d.division_id !== "DIV-03"),
        {
          division_id: "DIV-03",
          lead_agent: "AGT-06",
          summary:
            "Livestock and fodder sub-model unavailable for scenario; shared corridor constraints deferred.",
          referenced_calculation_ids: ["eng-01-run-001"],
          warnings: [
            "LIVESTOCK_DATA_UNAVAILABLE: Dedicated livestock shelter/fodder dataset not supplied.",
          ],
          completed_at: "2026-11-30T07:01:00Z",
        },
      ],
    };

    const evacHtml = renderToStaticMarkup(
      <EvacuationView
        dataset={null}
        activePlan={infeasiblePlan}
        isPlanExpired={false}
        isMockMode={false}
      />
    );
    expect(evacHtml).toContain("Unavailable (Infeasible)");
    expect(evacHtml).toContain("Preparation Baseline Only (65.0m");
    expect(evacHtml).toContain("Route Transit: Unavailable (no feasible route)");
    expect(evacHtml).toContain("SEG-DIRECT-ESCAPE-4");

    const chiefHtml = renderToStaticMarkup(
      <ChiefConsole
        activePlan={infeasiblePlan}
        activeExecutionId="EXEC-REAL-01"
        liveEvents={[]}
        executionStatus={{
          execution_id: "EXEC-REAL-01",
          state: "COMPLETED",
          execution_mode: "chief_llm:gemini:gemini-2.5-flash",
          event_count: 8,
          started_at: "2026-11-30T07:00:00Z",
          completed_at: "2026-11-30T07:01:00Z",
          chief_reasoning: {
            plan_mode: "llm_bounded_plan",
            provider_identity: "gemini:gemini-2.5-flash",
            accepted: true,
            fallback_reason: null,
            risk_assessment: "High coastal storm surge risk.",
            prioritized_divisions: ["DIV-01", "DIV-02", "DIV-04", "DIV-05"],
            selected_tools: ["engine.hazard.evaluate", "engine.routing.compute"],
            rationale: "Prioritize inland corridors before safety gate.",
          },
        }}
        operationalEvents={[
          {
            seq: 1,
            event_id: "EVT-1",
            event_type: "chief.plan_proposed",
            scenario_id: infeasiblePlan.scenario_id,
            plan_id: infeasiblePlan.plan_id,
            execution_id: "EXEC-REAL-01",
            actor_id: "chief_coordinator",
            created_at: "2026-11-30T07:00:00Z",
            stream_mode: "persisted_replay",
            payload: {
              plan_mode: "deterministic_fallback",
              provider_identity: "deterministic",
              accepted: false,
              fallback_reason: "GEMINI_API_KEY not configured",
            },
          },
        ]}
        streamIntegrity="REPLAY_OF_COMPLETED_EXECUTION"
        isMockMode={false}
      />
    );
    expect(chiefHtml).toContain("UNAVAILABLE (DEFERRED)");
    expect(chiefHtml).toContain("SKIPPED / NOT INVOKED");
    expect(chiefHtml).toContain("llm_bounded_plan");
    expect(chiefHtml).toContain("High coastal storm surge risk.");
    expect(chiefHtml).toContain("Prioritize inland corridors before safety gate.");
  });

  it("enforces C11 assistance redaction and C12/C16 operational replay & benchmark honesty", () => {
    const serverReports = [
      {
        report_id: "REP-ASSIST-1",
        scenario_id: "coastal-cyclone-hist-01",
        report_type: "ASSISTANCE_REQUEST" as const,
        target_id: "ZONE-COASTAL-01",
        submitted_by: "HH-901",
        summary: "Elderly resident needs wheelchair transport from Jetty Rd",
        client_submission_id: "c-assist-1",
        verification_status: "PENDING_VERIFICATION" as const,
        verified_by: null,
        verified_at: null,
        verification_notes: null,
        created_at: "2026-11-30T07:05:00Z",
      },
    ];

    const unauthFieldHtml = renderToStaticMarkup(
      <FieldOpsPortal
        dataset={null}
        reports={[]}
        serverReports={serverReports}
        isMockMode={false}
        isOnline={true}
        isSyncing={false}
        officialAuthSession={null}
        onEnqueueReport={() => {}}
        onSyncReports={() => {}}
      />
    );
    expect(unauthFieldHtml).toContain("REDACTED PRIVATE ASSISTANCE DETAILS");
    expect(unauthFieldHtml).toContain("redacted-household");
    expect(unauthFieldHtml).not.toContain("wheelchair transport");

    const authFieldHtml = renderToStaticMarkup(
      <FieldOpsPortal
        dataset={null}
        reports={[]}
        serverReports={serverReports}
        isMockMode={false}
        isOnline={true}
        isSyncing={false}
        officialAuthSession={{
          authenticated: true,
          official_id: "OFF-IC-01",
          official_name: "District IC",
          official_role: "Incident Commander",
          can_approve: true,
        }}
        onEnqueueReport={() => {}}
        onSyncReports={() => {}}
      />
    );
    expect(authFieldHtml).toContain("wheelchair transport");

    const eventsHtml = renderToStaticMarkup(
      <EventsCommsAnalyticsView
        dataset={null}
        activePlan={{ ...verified, lifecycle_status: "APPROVED_FOR_PUBLICATION" }}
        approvedCommunications={[
          {
            artifact_id: `COMMS-${verified.plan_id}-EN`,
            plan_id: verified.plan_id,
            plan_revision: "rev-1",
            world_state_version: "1",
            language: "en",
            language_label: "English (Approved Official Briefing)",
            approval_id: "APP-001",
            approved_by_role: "Incident Commander",
            expires_at: "2099-11-30T10:00:00Z",
            headline: "Official Approved English Briefing",
            body: "Evacuate via RTE-INLAND-01.",
            audio_url: null,
          },
        ]}
        operationalStreamMode="persisted_replay"
        lastScenarioLatencyMs={245}
        operationalEvents={[
          {
            seq: 2,
            event_id: "EVT-2",
            event_type: "world_state.advanced",
            scenario_id: "coastal-cyclone-hist-01",
            plan_id: verified.plan_id,
            execution_id: "EXEC-1",
            actor_id: "OFF-IC-01",
            created_at: "2026-11-30T07:06:00Z",
            stream_mode: "persisted_replay",
            payload: { world_state_version: 2 },
          },
        ]}
        isMockMode={false}
      />
    );
    expect(eventsHtml).toContain("PERSISTED EVENT REPLAY");
    expect(eventsHtml).toContain("world_state.advanced");
    expect(eventsHtml).toContain("SMS Delivery Unavailable");
    expect(eventsHtml).toContain("245 ms");
    expect(eventsHtml).toContain("Standalone Planning Strategy (B6)");
    expect(eventsHtml).toContain("ms (engine)");
    expect(eventsHtml).toContain("coastal-cyclone-demo-v3");
    expect(eventsHtml).toContain("0.604 ms (engine)");

    const invalidatedPlan: EvacuationPlanResponse = {
      ...verified,
      lifecycle_status: "APPROVED_FOR_PUBLICATION",
      invalidated_at: "2026-11-30T08:00:00Z",
    };
    const withdrawnPreviewHtml = renderToStaticMarkup(
      <PlanPreviewPanel plan={invalidatedPlan} />
    );
    expect(withdrawnPreviewHtml).toContain("WITHDRAWN");
    expect(withdrawnPreviewHtml).not.toContain(verified.executive_briefing);

    const withdrawnApprovalHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={invalidatedPlan}
        planDigest="d1"
        worldStateVersion="2"
        planExpiresAt="2099-11-30T09:00:00Z"
        isMockMode={false}
        isInvalidated={true}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(withdrawnApprovalHtml).toContain("WITHDRAWN");
    expect(withdrawnApprovalHtml).not.toContain(verified.executive_briefing);

    // Verify safety-blocked and expired states disable approval cleanly
    const blockedApprovalHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={blocked}
        planDigest="d-blocked"
        worldStateVersion="1"
        planExpiresAt="2099-11-30T09:00:00Z"
        isMockMode={false}
        isPlanExpired={false}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(blockedApprovalHtml).toContain("Approval Disabled (Safety Gate Blocked)");
    expect(blockedApprovalHtml).toContain("FAILED");

    const expiredApprovalHtml = renderToStaticMarkup(
      <SafetyAndApprovalCentre
        activePlan={verified}
        planDigest="d-expired"
        worldStateVersion="1"
        planExpiresAt="2020-01-01T00:00:00Z"
        isMockMode={false}
        isPlanExpired={true}
        isSubmitting={false}
        error={null}
        onSubmitApproval={() => {}}
      />
    );
    expect(expiredApprovalHtml).toContain("Approval Disabled (Plan Expired / Stale)");
    expect(expiredApprovalHtml).toContain("EXPIRED");

    // Verify Page 08 Impact Analytics dynamically loads Demo V3 benchmark and shows BENCHMARK NOT AVAILABLE for custom scenarios
    const demoAnalyticsHtml = renderToStaticMarkup(
      <ImpactAnalyticsView
        activePlan={{ ...verified, scenario_id: "coastal-cyclone-demo-v3" }}
        selectedScenarioId="coastal-cyclone-demo-v3"
      />
    );
    expect(demoAnalyticsHtml).toContain("36.0%");
    expect(demoAnalyticsHtml).toContain("85.6%");
    expect(demoAnalyticsHtml).toContain("+6,200");
    expect(demoAnalyticsHtml).toContain("+49.6");

    const customAnalyticsHtml = renderToStaticMarkup(
      <ImpactAnalyticsView
        activePlan={{ ...verified, scenario_id: "custom-unbenchmarked-99" }}
        selectedScenarioId="custom-unbenchmarked-99"
      />
    );
    expect(customAnalyticsHtml).toContain("BENCHMARK NOT AVAILABLE");
  });
});
