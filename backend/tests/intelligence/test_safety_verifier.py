"""Unit and adversarial tests for Independent Safety Verification Gate (INT-102)."""

import json
from pathlib import Path

from app.providers import get_default_provider_registry
from app.safety import MANDATORY_SAFETY_RULES, SafetyVerifier, SafetyVerifierPort
from tts_contracts import (
    AgentRoleId,
    EvacuationPlanResponse,
    SafetyRuleSeverity,
    SafetyVerificationReport,
)


def _load_sample_fixture(filename: str) -> dict:
    fixture_path = Path(__file__).resolve().parents[3] / "fixtures" / "api" / filename
    with fixture_path.open("r", encoding="utf-8") as f:
        return json.load(f)


def test_safety_verifier_port_compliance() -> None:
    verifier = SafetyVerifier()
    assert isinstance(verifier, SafetyVerifierPort)


def test_verify_plan_on_valid_fixture() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert isinstance(report, SafetyVerificationReport)
    assert report.verified_by == AgentRoleId.SAFETY_VERIFIER
    assert report.override_permitted is False
    assert len(report.invariant_results) == 6
    assert report.passed is True
    assert len(report.blocking_reasons) == 0

    rule_ids = {r.rule_id for r in report.invariant_results}
    assert rule_ids == set(MANDATORY_SAFETY_RULES)


def test_verify_plan_on_blocked_fixture() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("safety_blocked_plan_response.sample.json")
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    # Reconstruct dataset matching fixture scenario
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    assert len(report.blocking_reasons) >= 1

    # In the sample fixture, SAFE-04 has negative margin mislabeled as SAFE_MARGIN
    failed_rules = {r.rule_id for r in report.invariant_results if not r.passed}
    assert "SAFE-04" in failed_rules


def test_adversarial_safe_01_provenance_tampering() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: claim is_simulated = False while data_provenance is simulated
    raw_plan["is_simulated"] = False
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_01 = next(r for r in report.invariant_results if r.rule_id == "SAFE-01")
    assert safe_01.passed is False
    assert safe_01.severity == SafetyRuleSeverity.CRITICAL


def test_adversarial_safe_02_missing_calculation_ref() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: change calculation_ref to a hallucinated reference not in engine receipts
    raw_plan["zone_tts_results"][0]["calculation_ref"] = "hallucinated-calc-id-999"
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_02 = next(r for r in report.invariant_results if r.rule_id == "SAFE-02")
    assert safe_02.passed is False
    assert "hallucinated-calc-id-999" in safe_02.details


def test_adversarial_safe_03_shelter_capacity_overflow() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: add a second allocation to the same shelter so total assigned exceeds dataset capacity
    # In coastal-cyclone-hist-01, SHLT-HIGH-GROUND-01 available_capacity is 10500.
    # Allocation 1 assigns 8000. Allocation 2 assigns 3000 (total 11000 > 10500).
    raw_plan["shelter_allocations"][0]["assigned_population"] = 8000
    raw_plan["shelter_allocations"][0]["shelter_available_capacity"] = 10500
    alloc_2 = dict(raw_plan["shelter_allocations"][0])
    alloc_2["zone_id"] = "ZONE-INLAND-02"
    alloc_2["assigned_population"] = 3000
    alloc_2["shelter_available_capacity"] = 10500
    raw_plan["shelter_allocations"].append(alloc_2)
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_03 = next(r for r in report.invariant_results if r.rule_id == "SAFE-03")
    assert safe_03.passed is False
    assert "exceeds" in safe_03.details


def test_adversarial_safe_04_negative_margin_concealment() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: negative margin (-25.0) mathematically consistent with (45.0 - 70.0) but labeled SAFE_MARGIN
    raw_plan["zone_tts_results"][0]["time_to_impact_minutes"] = 45.0
    raw_plan["zone_tts_results"][0]["mobilization_minutes"] = 10.0
    raw_plan["zone_tts_results"][0]["clearance_minutes"] = 10.0
    raw_plan["zone_tts_results"][0]["transit_minutes"] = 40.0
    raw_plan["zone_tts_results"][0]["safety_buffer_minutes"] = 10.0
    raw_plan["zone_tts_results"][0]["time_to_safety_minutes"] = 70.0
    raw_plan["zone_tts_results"][0]["safety_margin_minutes"] = -25.0
    raw_plan["zone_tts_results"][0]["evacuation_status"] = "SAFE_MARGIN"
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_04 = next(r for r in report.invariant_results if r.rule_id == "SAFE-04")
    assert safe_04.passed is False



def test_adversarial_safe_05_blocked_route_recommendation() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: route claims is_available=True but includes blocked segment in blocked_segments
    raw_plan["route_assessments"][0]["is_available"] = True
    raw_plan["route_assessments"][0]["blocked_segments"] = [raw_plan["route_assessments"][0]["segment_ids"][0]]
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_05 = next(r for r in report.invariant_results if r.rule_id == "SAFE-05")
    assert safe_05.passed is False


def test_adversarial_safe_06_unapproved_plan_claiming_publication() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # Tamper: candidate plan claims to be already APPROVED_FOR_PUBLICATION
    raw_plan["lifecycle_status"] = "APPROVED_FOR_PUBLICATION"
    plan = EvacuationPlanResponse.model_validate(raw_plan)

    registry = get_default_provider_registry()
    dataset = registry.resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_06 = next(r for r in report.invariant_results if r.rule_id == "SAFE-06")
    assert safe_06.passed is False


def test_regression_safe_02_unbacked_wave_calculation_ref() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    raw_plan["evacuation_waves"][0]["calculation_refs"].append("eng-99-fake-ref")
    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_02 = next(r for r in report.invariant_results if r.rule_id == "SAFE-02")
    assert safe_02.passed is False


def test_regression_safe_04_tight_margin_labeled_safe_margin() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # ZONE-PORT-02 has safety_margin_minutes=8.0 (< 15.0); labeling it SAFE_MARGIN must fail
    raw_plan["zone_tts_results"][1]["evacuation_status"] = "SAFE_MARGIN"
    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_04 = next(r for r in report.invariant_results if r.rule_id == "SAFE-04")
    assert safe_04.passed is False


def test_regression_safe_06_prepopulated_official_approval_blocked() -> None:
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    raw_plan["official_approval"] = {
        "approval_id": "APR-FAKE-001",
        "plan_id": raw_plan["plan_id"],
        "official_id": "OFF-999",
        "official_name": "Unauthorized Auto",
        "official_role": "Bot",
        "decision": "APPROVE",
        "rationale": "Bypassing official approval gate.",
        "acknowledges_simulation_prototype": True,
        "decided_at": "2026-11-30T07:05:00Z",
        "plan_digest": "e3b0c44298fc1c149afbf4c8996fb924",
    }
    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_06 = next(r for r in report.invariant_results if r.rule_id == "SAFE-06")
    assert safe_06.passed is False


def test_regression_safe_05_positive_allocation_requires_timing_evidence() -> None:
    """SAFE-05: Positive shelter allocation without Time-to-Safety timing evidence must fail."""
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    raw_plan["zone_tts_results"] = [
        z for z in raw_plan["zone_tts_results"] if z["zone_id"] != raw_plan["shelter_allocations"][0]["zone_id"]
    ]
    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_05 = next(r for r in report.invariant_results if r.rule_id == "SAFE-05")
    assert safe_05.passed is False
    assert "timing evidence" in safe_05.details


def test_regression_safe_04_infeasible_zone_cannot_claim_positive_margin_or_tts() -> None:
    """A2/SAFE-04: Infeasible zone without route cannot claim SAFE_MARGIN or positive margin."""
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    raw_plan["zone_tts_results"][0]["recommended_route_id"] = None
    raw_plan["zone_tts_results"][0]["evacuation_status"] = "SAFE_MARGIN"
    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    safe_04 = next(r for r in report.invariant_results if r.rule_id == "SAFE-04")
    assert safe_04.passed is False
    assert "recommended_route_id" in safe_04.details


def test_controlled_safety_verifier_rejects_invalid_route_timing_capacity_provenance() -> None:
    """A4: Controlled test-only fault injection across SAFE-01, SAFE-03, SAFE-04, SAFE-05."""
    verifier = SafetyVerifier()
    raw_plan = _load_sample_fixture("evacuation_plan_response.sample.json")
    # 1. Provenance violation (SAFE-01)
    raw_plan["is_simulated"] = False
    # 2. Capacity violation (SAFE-03): aggregate assigned population across zones exceeds shelter capacity
    overflow_alloc = dict(raw_plan["shelter_allocations"][0])
    overflow_alloc["zone_id"] = raw_plan["zone_tts_results"][1]["zone_id"]
    raw_plan["shelter_allocations"].append(overflow_alloc)
    # 3. Timing & honesty violation (SAFE-04)
    raw_plan["zone_tts_results"][0]["recommended_route_id"] = None
    raw_plan["zone_tts_results"][0]["evacuation_status"] = "SAFE_MARGIN"
    # 4. Route availability violation (SAFE-05)
    raw_plan["route_assessments"][0]["is_available"] = False

    plan = EvacuationPlanResponse.model_validate(raw_plan)
    dataset = get_default_provider_registry().resolve_dataset("coastal-cyclone-hist-01")

    report = verifier.verify_plan(plan, dataset)
    assert report.passed is False
    assert report.override_permitted is False
    failed_rules = {r.rule_id for r in report.invariant_results if not r.passed}
    assert {"SAFE-01", "SAFE-03", "SAFE-04", "SAFE-05"}.issubset(failed_rules)
