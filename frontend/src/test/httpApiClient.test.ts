import { describe, expect, it, vi } from "vitest";
import errorFixture from "../../../fixtures/api/error_response.sample.json";
import healthFixture from "../../../fixtures/api/health_response.sample.json";
import verifiedPlanFixture from "../../../fixtures/api/evacuation_plan_response.sample.json";
import { FetchTimeToSafetyApiClient } from "../services/httpApiClient";

describe("FetchTimeToSafetyApiClient (HTTP /api/v1 contract)", () => {
  it("captures execution mode, plan digest, world-state, expiry, and execution ID headers", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/health")) {
        return new Response(JSON.stringify(healthFixture), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-TTS-Execution-Mode": "chief_orchestrated",
          },
        });
      }
      return new Response(JSON.stringify(verifiedPlanFixture), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-TTS-Execution-Mode": "chief_orchestrated",
          "X-Plan-Digest": "digest-server-001",
          "X-World-State-Version": "ws-server-09",
          "X-Plan-Expires-At": "2026-11-30T09:00:00Z",
          "X-Execution-Id": "EXEC-777",
        },
      });
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1/",
      fetchImpl: fetchMock,
    });
    const health = await client.getHealth();
    expect(health.service).toBe("time-to-safety-api");
    expect(client.getLastExecutionMode()).toBe("chief_orchestrated");

    const plan = await client.getPlan("PLAN-SIM-20261130-001");
    expect(client.getPlanMetadata(plan.plan_id)).toEqual({
      planDigest: "digest-server-001",
      worldStateVersion: "ws-server-09",
      expiresAt: "2026-11-30T09:00:00Z",
      executionId: "EXEC-777",
    });
    expect(client.getExecutionEventsUrl("EXEC-777")).toBe(
      "http://127.0.0.1:8000/api/v1/executions/EXEC-777/events"
    );
  });

  it("handles X-TTS-Execution-Id, chief_deterministic_fallback, chief_llm modes, and clears stale metadata", async () => {
    let callCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify(verifiedPlanFixture), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-TTS-Execution-Mode": "chief_deterministic_fallback",
            "X-Plan-Digest": "digest-first",
            "X-World-State-Version": "ws-first",
            "X-Plan-Expires-At": "2026-11-30T10:00:00Z",
            "X-TTS-Execution-Id": "EXEC-TTS-900",
          },
        });
      }
      return new Response(JSON.stringify(verifiedPlanFixture), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-TTS-Execution-Mode": "chief_llm:gemini-2.5-flash",
          "X-TTS-Execution-Id": "EXEC-TTS-901",
        },
      });
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1",
      fetchImpl: fetchMock,
    });

    const firstPlan = await client.runScenario({
      scenario_id: "coastal-cyclone-hist-01",
      provider_type: "historical_replay",
      requested_by: "eoc",
      severity_multiplier: 1,
      safety_buffer_minutes: 10,
      blocked_road_segment_ids: [],
    });
    expect(client.getLastExecutionMode()).toBe("chief_deterministic_fallback");
    expect(client.getPlanMetadata(firstPlan.plan_id)).toEqual({
      planDigest: "digest-first",
      worldStateVersion: "ws-first",
      expiresAt: "2026-11-30T10:00:00Z",
      executionId: "EXEC-TTS-900",
    });

    const secondPlan = await client.getPlan(firstPlan.plan_id);
    expect(client.getLastExecutionMode()).toBe("chief_llm:gemini-2.5-flash");
    expect(client.getPlanMetadata(secondPlan.plan_id)).toEqual({
      planDigest: null,
      worldStateVersion: null,
      expiresAt: null,
      executionId: "EXEC-TTS-901",
    });
  });

  it("extracts authoritative rc/v3.0-integrated body metadata and briefing/session endpoints", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/plans/PLAN-RC-1/briefing")) {
        return new Response(
          JSON.stringify({
            plan_id: "PLAN-RC-1",
            plan_revision: 2,
            world_state_version: 3,
            lifecycle_status: "APPROVED_FOR_PUBLICATION",
            approved_for_publication: true,
            briefing_label: "APPROVED_FOR_PUBLICATION",
            is_simulated: true,
            simulation_notice: verifiedPlanFixture.simulation_notice,
            executive_briefing: "Verified RC briefing packet.",
            evacuation_waves: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          ...verifiedPlanFixture,
          plan_id: "PLAN-RC-1",
          execution_id: "EXEC-BODY-42",
          execution_mode: "chief_deterministic_fallback",
          plan_revision: 2,
          world_state_version: 3,
          expires_at: "2099-11-30T10:00:00Z",
          invalidated_at: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json", "X-Plan-Digest": "digest-rc" } }
      );
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1",
      fetchImpl: fetchMock,
    });
    const plan = await client.getPlan("PLAN-RC-1");
    expect(client.getLastExecutionMode()).toBe("chief_deterministic_fallback");
    expect(client.getPlanMetadata(plan.plan_id)).toEqual({
      planDigest: "digest-rc",
      worldStateVersion: "3",
      expiresAt: "2099-11-30T10:00:00Z",
      executionId: "EXEC-BODY-42",
    });

    const briefing = await client.getApprovedBriefing("PLAN-RC-1");
    expect(briefing.approved_for_publication).toBe(true);
    expect(briefing.briefing_label).toBe("APPROVED_FOR_PUBLICATION");
  });

  it("normalizes canonical ErrorResponse payloads into TimeToSafetyApiError", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(errorFixture), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1",
      fetchImpl: fetchMock,
    });

    await expect(
      client.submitOfficialApproval(
        "PLAN-SIM-20261130-002",
        {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "APPROVE",
          rationale: "Attempting approval on blocked fixture.",
          acknowledges_simulation_prototype: true,
        },
        { officialToken: "tok-123", expectedPlanDigest: "digest-001" }
      )
    ).rejects.toMatchObject({
      status: 409,
      code: "SAFETY_GATE_BLOCKED",
    });
  });

  it("integrates C11 field-reports, C12 persisted events, C15 world-state advance, and FastAPI detail errors", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      if (target.endsWith("/field-reports") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            report: {
              report_id: "REP-001",
              scenario_id: "coastal-cyclone-hist-01",
              report_type: "ROAD_CLOSURE",
              target_id: "SEG-DIRECT-ESCAPE-4",
              submitted_by: "field-01",
              summary: "Culvert washed out",
              client_submission_id: "sub-1",
              verification_status: "PENDING_VERIFICATION",
              verified_by: null,
              verified_at: null,
              verification_notes: null,
              created_at: "2026-11-30T08:00:00Z",
            },
            created: true,
            is_simulated: true,
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (target.includes("/field-reports/REP-001/verify")) {
        return new Response(
          JSON.stringify({
            detail: "Field report already verified.",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } }
        );
      }
      if (target.includes("/events?")) {
        return new Response(
          JSON.stringify({
            events: [
              {
                seq: 10,
                event_id: "EVT-10",
                event_type: "field_report.submitted",
                scenario_id: "coastal-cyclone-hist-01",
                plan_id: null,
                execution_id: null,
                actor_id: "field-01",
                created_at: "2026-11-30T08:00:00Z",
                stream_mode: "persisted_replay",
                payload: {},
              },
            ],
            stream_mode: "persisted_replay",
            total: 1,
            is_simulated: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (target.endsWith("/executions/EXEC-99")) {
        return new Response(
          JSON.stringify({
            execution_id: "EXEC-99",
            state: "COMPLETED",
            execution_mode: "chief_llm:gemini:gemini-2.5-flash",
            event_count: 8,
            started_at: "2026-11-30T08:00:00Z",
            completed_at: "2026-11-30T08:01:00Z",
            chief_reasoning: {
              plan_mode: "llm_bounded_plan",
              provider_identity: "gemini:gemini-2.5-flash",
              accepted: true,
              fallback_reason: null,
              risk_assessment: "High risk.",
              prioritized_divisions: ["DIV-01", "DIV-02"],
              selected_tools: ["engine.hazard.evaluate"],
              rationale: "Prioritize routing.",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          scenario_id: "coastal-cyclone-hist-01",
          world_state_version: 4,
          prior_plans_invalidated: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1",
      fetchImpl: fetchMock,
    });

    const execStatus = await client.getExecutionStatus("EXEC-99");
    expect(execStatus.chief_reasoning?.accepted).toBe(true);
    expect(execStatus.chief_reasoning?.rationale).toBe("Prioritize routing.");

    const submitted = await client.submitFieldReport({
      scenario_id: "coastal-cyclone-hist-01",
      report_type: "ROAD_CLOSURE",
      target_id: "SEG-DIRECT-ESCAPE-4",
      submitted_by: "field-01",
      summary: "Culvert washed out",
      client_submission_id: "sub-1",
    });
    expect(submitted.report.report_id).toBe("REP-001");
    expect(submitted.created).toBe(true);

    const events = await client.listOperationalEvents({ limit: 10 });
    expect(events.stream_mode).toBe("persisted_replay");
    expect(events.events[0].event_id).toBe("EVT-10");

    const advanced = await client.advanceWorldState(
      "coastal-cyclone-hist-01",
      { newly_blocked_segments: ["SEG-DIRECT-ESCAPE-4"] },
      { officialToken: "ic-token" }
    );
    expect(advanced.prior_plans_invalidated).toBe(true);

    await expect(
      client.verifyFieldReport(
        "REP-001",
        { decision: "VERIFIED", notes: "Duplicate" },
        { officialToken: "ic-token" }
      )
    ).rejects.toMatchObject({
      status: 409,
      message: "Field report already verified.",
    });
  });
});
