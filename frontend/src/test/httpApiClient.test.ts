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
});
