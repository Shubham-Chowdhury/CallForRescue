import { describe, expect, it, vi } from "vitest";
import errorFixture from "../../../fixtures/api/error_response.sample.json";
import healthFixture from "../../../fixtures/api/health_response.sample.json";
import { FetchTimeToSafetyApiClient } from "../services/httpApiClient";

describe("FetchTimeToSafetyApiClient (HTTP /api/v1 contract)", () => {
  it("targets canonical /api/v1 endpoints and parses JSON responses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(healthFixture), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = new FetchTimeToSafetyApiClient({
      baseUrl: "http://127.0.0.1:8000/api/v1/",
      fetchImpl: fetchMock,
    });
    const health = await client.getHealth();
    expect(health.service).toBe("time-to-safety-api");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/api/v1/health",
      expect.objectContaining({ method: "GET" })
    );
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
      client.submitOfficialApproval("PLAN-SIM-20261130-002", {
        official_id: "OFF-IC-104",
        official_name: "Capt. R. Nair",
        official_role: "Incident Commander",
        decision: "APPROVE",
        rationale: "Attempting approval on blocked fixture.",
        acknowledges_simulation_prototype: true,
      })
    ).rejects.toMatchObject({
      status: 409,
      code: "SAFETY_GATE_BLOCKED",
    });
  });
});
