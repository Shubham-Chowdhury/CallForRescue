import { describe, expect, it } from "vitest";
import healthFixture from "../../../fixtures/api/health_response.sample.json";
import { CONTRACT_VERSION, type HealthResponse } from "./contracts";

describe("Phase 00 frontend contract alignment", () => {
  it("matches canonical health fixture contract version", () => {
    const sample: HealthResponse = healthFixture as HealthResponse;
    expect(sample.contract_version).toBe(CONTRACT_VERSION);
    expect(sample.prototype_mode).toBe(true);
  });
});
