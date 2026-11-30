import { describe, expect, it } from "vitest";
import { TimeToSafetyApiError } from "../services/httpApiClient";
import { FixtureMockApiClient } from "../services/mockApiClient";

describe("FixtureMockApiClient (isolated local mock adapter)", () => {
  it("loads health and filters scenarios by provider_type", async () => {
    const client = new FixtureMockApiClient();
    const health = await client.getHealth();
    expect(health.status).toBe("ok");
    expect(health.prototype_mode).toBe(true);

    const all = await client.listScenarios();
    expect(all.total).toBe(2);

    const historical = await client.listScenarios("historical_replay");
    expect(historical.total).toBe(1);
    expect(historical.scenarios[0]?.provider_type).toBe("historical_replay");
  });

  it("runs verified and safety-blocked drills and enforces 409 on blocked approval", async () => {
    const client = new FixtureMockApiClient();

    const verifiedPlan = await client.runScenario({
      scenario_id: "coastal-cyclone-sim-01",
      provider_type: "synthetic_simulation",
      requested_by: "eoc-analyst-01",
      severity_multiplier: 1.0,
      blocked_road_segment_ids: ["SEG-BRIDGE-SOUTH"],
      safety_buffer_minutes: 10,
    });
    expect(verifiedPlan.lifecycle_status).toBe("PENDING_OFFICIAL_APPROVAL");
    expect(verifiedPlan.safety_verification.passed).toBe(true);
    expect(verifiedPlan.is_simulated).toBe(true);

    const digest = client.getPlanDigest(verifiedPlan.plan_id);
    const approval = await client.submitOfficialApproval(
      verifiedPlan.plan_id,
      {
        official_id: "OFF-IC-104",
        official_name: "Capt. R. Nair",
        official_role: "Incident Commander",
        decision: "APPROVE",
        rationale: "Safety gate passed and routes are verified.",
        acknowledges_simulation_prototype: true,
      },
      {
        officialToken: "mock-only-official-ic-104",
        expectedPlanDigest: digest,
      }
    );
    expect(approval.lifecycle_status).toBe("APPROVED_FOR_PUBLICATION");

    await expect(
      client.submitOfficialApproval(
        verifiedPlan.plan_id,
        {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "REJECT",
          rationale: "Attempt duplicate decision on finalized plan.",
          acknowledges_simulation_prototype: true,
        },
        { officialToken: "mock-only-official-ic-104" }
      )
    ).rejects.toMatchObject({ status: 409, code: "PLAN_ALREADY_FINALIZED" });

    const blockedPlan = await client.runScenario({
      scenario_id: "coastal-cyclone-sim-01",
      provider_type: "synthetic_simulation",
      requested_by: "eoc-analyst-01",
      severity_multiplier: 2.0,
    });
    expect(blockedPlan.lifecycle_status).toBe("SAFETY_CHECK_BLOCKED");
    expect(blockedPlan.safety_verification.passed).toBe(false);

    await expect(
      client.submitOfficialApproval(
        blockedPlan.plan_id,
        {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "APPROVE",
          rationale: "Attempting override on blocked plan should fail.",
          acknowledges_simulation_prototype: true,
        },
        { officialToken: "mock-only-official-ic-104" }
      )
    ).rejects.toMatchObject({ status: 409, code: "SAFETY_GATE_BLOCKED" });
  });

  it("simulates outage errors when network failure mode is toggled", async () => {
    const client = new FixtureMockApiClient({ simulateNetworkFailure: true });
    await expect(client.getHealth()).rejects.toBeInstanceOf(TimeToSafetyApiError);
  });

  it("enforces official token authorization and digest matching in mock adapter", async () => {
    const client = new FixtureMockApiClient();
    const plan = await client.runScenario({
      scenario_id: "coastal-cyclone-sim-01",
      provider_type: "synthetic_simulation",
      requested_by: "eoc-analyst-01",
    });

    await expect(
      client.submitOfficialApproval(plan.plan_id, {
        official_id: "OFF-IC-104",
        official_name: "Capt. R. Nair",
        official_role: "Incident Commander",
        decision: "APPROVE",
        rationale: "Missing credential should fail closed.",
        acknowledges_simulation_prototype: true,
      })
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED_OFFICIAL" });

    await expect(
      client.submitOfficialApproval(
        plan.plan_id,
        {
          official_id: "eoc-analyst-01",
          official_name: "EOC Simulation Analyst",
          official_role: "EOC Simulation Analyst",
          decision: "APPROVE",
          rationale: "Analyst should not be permitted to approve plans.",
          acknowledges_simulation_prototype: true,
        },
        { officialToken: "mock-only-analyst-01" }
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN_OFFICIAL_ROLE" });

    await expect(
      client.submitOfficialApproval(
        plan.plan_id,
        {
          official_id: "OFF-IC-104",
          official_name: "Capt. R. Nair",
          official_role: "Incident Commander",
          decision: "APPROVE",
          rationale: "Stale digest mismatch must be rejected.",
          acknowledges_simulation_prototype: true,
        },
        {
          officialToken: "mock-only-official-ic-104",
          expectedPlanDigest: "stale-digest",
        }
      )
    ).rejects.toMatchObject({ status: 409, code: "STALE_OR_EXPIRED_PLAN" });
  });
});
