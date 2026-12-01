"""Five Intelligence Divisions implementation (INT-201).

DIV-01: Environmental Intelligence (Sensing + Forecast)
DIV-02: Human Evacuation (Routing + TTS + Shelter via EngineAdapterPort)
DIV-03: Livestock and Resources (explicit unresolved status if livestock data absent)
DIV-04: Communication and Accessibility (grounded EN/AS/Bodo briefing drafts)
DIV-05: Independent Safety and Verification (non-overridable SafetyVerifier)
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel
from tts_contracts import (
    AgentRoleId,
    DivisionAssessment,
    DivisionId,
    EngineCalculationReceipt,
    EvacuationPlanResponse,
    EvacuationWave,
    HazardFeedSnapshot,
    HazardImpactResult,
    RouteAssessment,
    SafetyVerificationReport,
    ScenarioDataset,
    ScenarioRunRequest,
    ShelterAllocation,
    ZoneEvacuationStatus,
    ZoneTimeToSafetyResult,
)
from tts_contracts.livestock import LivestockPlan
from tts_engines.livestock_demo import LivestockInputs, plan_synthetic_livestock

from app.agents import DeterministicToolRegistry
from app.providers import (
    LLMProviderError,
    LLMProviderPort,
    PredictionProviderRegistry,
)
from app.safety import SafetyVerifierPort


class BriefingSummaryDraft(BaseModel):
    """Structured LLM output for DIV-04 communication summary."""

    english_summary: str
    assamese_summary: str | None = None


class EnvironmentalIntelligenceDivision:
    """DIV-01: Environmental Intelligence (AGT-03 Sensing + AGT-04 Forecast)."""

    division_id = DivisionId.DIV_01
    lead_agent = AgentRoleId.EXPOSURE_ASSESSOR

    def __init__(
        self,
        provider_registry: PredictionProviderRegistry,
        tool_registry: DeterministicToolRegistry,
    ) -> None:
        self._providers = provider_registry
        self._tools = tool_registry

    def run(
        self, request: ScenarioRunRequest
    ) -> tuple[ScenarioDataset, HazardFeedSnapshot, list[HazardImpactResult], EngineCalculationReceipt, DivisionAssessment]:
        dataset = self._providers.resolve_dataset(request.scenario_id, request.provider_type)
        provider = self._providers.get_by_type(request.provider_type)
        # Fetch baseline unscaled snapshot; ENG-01 applies severity_multiplier exactly once.
        snapshot = provider.fetch_snapshot(
            request.scenario_id,
            severity_multiplier=1.0,
            blocked_road_segment_ids=request.blocked_road_segment_ids,
        )

        res = self._tools.invoke(
            AgentRoleId.EXPOSURE_ASSESSOR,
            "engine.hazard.evaluate",
            {
                "dataset": dataset,
                "snapshot": snapshot,
                "severity_multiplier": request.severity_multiplier,
            },
        )
        impacts: list[HazardImpactResult] = res.output.impacts
        receipt: EngineCalculationReceipt = res.receipt  # type: ignore[assignment]

        warnings: list[str] = []
        if snapshot.is_simulated:
            warnings.append(f"Provenance: {snapshot.provenance_label}")

        assessment = DivisionAssessment(
            division_id=self.division_id,
            lead_agent=self.lead_agent,
            summary=(
                f"Processed {len(impacts)} zone hazard signal(s) via ENG-01 "
                f"({receipt.engine_run_id}) from {snapshot.provider_id}."
            ),
            referenced_calculation_ids=[receipt.engine_run_id],
            warnings=warnings,
            completed_at=datetime.now(UTC),
        )
        return dataset, snapshot, impacts, receipt, assessment


class HumanEvacuationDivision:
    """DIV-02: Human Evacuation (AGT-05 Evacuation Planner)."""

    division_id = DivisionId.DIV_02
    lead_agent = AgentRoleId.SHELTER_ALLOCATOR

    def __init__(self, tool_registry: DeterministicToolRegistry) -> None:
        self._tools = tool_registry

    def run(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        hazard_impacts: list[HazardImpactResult],
        safety_buffer_minutes: float,
        segment_closure_times: dict[str, float] | None = None,
    ) -> tuple[
        list[RouteAssessment],
        list[ZoneTimeToSafetyResult],
        list[ShelterAllocation],
        list[EngineCalculationReceipt],
        DivisionAssessment,
    ]:
        blocked = sorted(
            set(snapshot.blocked_segment_ids)
            | {
                seg.segment_id
                for seg in dataset.road_segments
                if seg.status.value in ("CLOSED", "FLOODED")
            }
        )
        closure_times = {
            seg.segment_id: seg.closure_time_minutes
            for seg in dataset.road_segments
            if seg.closure_time_minutes is not None
        }
        if segment_closure_times:
            closure_times.update(segment_closure_times)
        route_res = self._tools.invoke(
            AgentRoleId.SHELTER_ALLOCATOR,
            "engine.routing.compute",
            {
                "dataset": dataset,
                "blocked_segment_ids": blocked,
                "segment_closure_times": closure_times,
                "safety_buffer_minutes": safety_buffer_minutes,
            },
        )
        routes: list[RouteAssessment] = route_res.output.routes
        route_receipt: EngineCalculationReceipt = route_res.receipt  # type: ignore[assignment]

        tts_res = self._tools.invoke(
            AgentRoleId.SHELTER_ALLOCATOR,
            "engine.tts.compute",
            {
                "dataset": dataset,
                "hazard_impacts": hazard_impacts,
                "routes": routes,
                "safety_buffer_minutes": safety_buffer_minutes,
            },
        )
        tts_results: list[ZoneTimeToSafetyResult] = tts_res.output.zone_tts_results
        tts_receipt: EngineCalculationReceipt = tts_res.receipt  # type: ignore[assignment]

        shelter_res = self._tools.invoke(
            AgentRoleId.SHELTER_ALLOCATOR,
            "engine.shelter.allocate",
            {
                "dataset": dataset,
                "routes": routes,
                "hazard_impacts": hazard_impacts,
                "safety_buffer_minutes": safety_buffer_minutes,
            },
        )
        allocations: list[ShelterAllocation] = shelter_res.output.allocations
        shelter_receipt: EngineCalculationReceipt = shelter_res.receipt  # type: ignore[assignment]

        # Step 7: Final assigned-route timing verification aligned to allocated shelters
        final_tts_res = self._tools.invoke(
            AgentRoleId.SHELTER_ALLOCATOR,
            "engine.tts.compute",
            {
                "dataset": dataset,
                "hazard_impacts": hazard_impacts,
                "routes": routes,
                "safety_buffer_minutes": safety_buffer_minutes,
                "shelter_allocations": allocations,
            },
        )
        tts_results = final_tts_res.output.zone_tts_results
        tts_receipt = final_tts_res.receipt  # type: ignore[assignment]

        warnings: list[str] = []
        available_pairs = {
            (r.zone_id, r.destination_shelter_id) for r in routes if r.is_available
        }
        for alloc in allocations:
            if alloc.assigned_population > 0 and (alloc.zone_id, alloc.shelter_id) not in available_pairs:
                warnings.append(
                    f"Unreachable shelter assignment: {alloc.zone_id} -> {alloc.shelter_id} has no open route."
                )
            if alloc.unassigned_overflow > 0:
                warnings.append(
                    f"Shelter overflow in {alloc.zone_id}: {alloc.unassigned_overflow} residents unassigned."
                )
        for tts in tts_results:
            if tts.evacuation_status in (
                ZoneEvacuationStatus.CRITICAL_DEFICIT,
                ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED,
            ):
                warnings.append(
                    f"{tts.zone_id} status={tts.evacuation_status.value} (margin={tts.safety_margin_minutes}m)."
                )

        refs = [route_receipt.engine_run_id, tts_receipt.engine_run_id, shelter_receipt.engine_run_id]
        assessment = DivisionAssessment(
            division_id=self.division_id,
            lead_agent=self.lead_agent,
            summary=(
                f"Computed {len(routes)} route(s), {len(tts_results)} TTS margin(s), and "
                f"{len(allocations)} shelter allocation(s) via ENG-02/03/04."
            ),
            referenced_calculation_ids=refs,
            warnings=warnings,
            completed_at=datetime.now(UTC),
        )
        return (
            routes,
            tts_results,
            allocations,
            [route_receipt, tts_receipt, shelter_receipt],
            assessment,
        )


class LivestockAndResourcesDivision:
    """DIV-03: Livestock and Resources (AGT-06).

    Never fabricates livestock counts or fodder capacities when dedicated livestock
    computational datasets are unavailable; reports explicit unresolved status.
    """

    division_id = DivisionId.DIV_03
    lead_agent = AgentRoleId.OPERATIONS_PLANNER

    @staticmethod
    def has_synthetic_inputs(dataset: ScenarioDataset) -> bool:
        return (
            dataset.metadata.is_simulated
            and dataset.metadata.scenario_id == "brahmaputra-flood-response-demo"
        )

    def run_demo(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
        impacts: list[HazardImpactResult],
        human_routes: list[RouteAssessment],
        human_allocations: list[ShelterAllocation],
        human_tts: list[ZoneTimeToSafetyResult],
        request: ScenarioRunRequest,
    ) -> tuple[DivisionAssessment, LivestockPlan, EngineCalculationReceipt]:
        source = Path(__file__).resolve().parents[3] / "data/scenarios/brahmaputra-flood-response-demo-livestock.json"
        inputs = LivestockInputs.model_validate_json(source.read_text(encoding="utf-8-sig"))
        populated = {(a.zone_id, a.shelter_id) for a in human_allocations if a.assigned_population > 0}
        clearance_by_zone = {
            z.zone_id: z.time_to_safety_minutes for z in human_tts
        }
        human_clearance: dict[str, float] = {}
        for route in human_routes:
            if not route.is_available or (route.zone_id, route.destination_shelter_id) not in populated:
                continue
            clearance = clearance_by_zone.get(route.zone_id)
            for segment in route.segment_ids:
                human_clearance[segment] = max(
                    human_clearance.get(segment, 0), clearance if clearance is not None else float("inf")
                )

        plan, receipt = plan_synthetic_livestock(
            inputs, dataset, impacts,
            set(snapshot.blocked_segment_ids) | set(request.blocked_road_segment_ids),
            request.segment_closure_times, human_clearance, request.safety_buffer_minutes,
        )
        assigned = sum(m.head_count for m in plan.movements if m.facility_id is not None)
        unresolved = sum(m.head_count for m in plan.movements if m.facility_id is None)
        return (
            DivisionAssessment(
                division_id=self.division_id, lead_agent=self.lead_agent,
                summary=f"Synthetic livestock: {assigned:,} assigned and {unresolved:,} unresolved. Human routes have priority.",
                referenced_calculation_ids=[receipt.engine_run_id],
                warnings=[f"{m.group_id}: {m.unresolved_reason}" for m in plan.movements if m.unresolved_reason],
                completed_at=receipt.computed_at,
            ),
            plan,
            receipt,
        )

    def run(
        self,
        dataset: ScenarioDataset,
        referenced_calculation_ids: list[str],
    ) -> DivisionAssessment:
        return DivisionAssessment(
            division_id=self.division_id,
            lead_agent=self.lead_agent,
            summary=(
                f"Livestock and fodder sub-model unavailable for scenario '{dataset.metadata.scenario_id}'; "
                "shared corridor constraints deferred without fabricating animal capacity figures."
            ),
            referenced_calculation_ids=referenced_calculation_ids[:1],
            warnings=[
                "LIVESTOCK_DATA_UNAVAILABLE: Dedicated livestock shelter/fodder dataset not yet supplied by Engines."
            ],
            completed_at=datetime.now(UTC),
        )


def _validate_briefing_facts(
    english_summary: str,
    deterministic_briefing: str,
    waves: list[EvacuationWave],
) -> list[str]:
    """Validate LLM-generated briefing facts independently of JSON schema validation."""
    import re

    errors: list[str] = []
    allowed_numbers = {
        round(float(tok), 4) for tok in re.findall(r"-?\d+(?:\.\d+)?", deterministic_briefing)
    }
    generated_numbers = [
        round(float(tok), 4) for tok in re.findall(r"-?\d+(?:\.\d+)?", english_summary)
    ]
    ungrounded = [num for num in generated_numbers if num not in allowed_numbers]
    if ungrounded:
        errors.append(f"Ungrounded numeric values in generated briefing: {ungrounded}")

    for wave in waves:
        for zone_id in wave.zone_ids:
            if zone_id not in english_summary:
                errors.append(f"Missing required zone_id '{zone_id}' in generated briefing")
    return errors


class CommunicationAndAccessibilityDivision:
    """DIV-04: Communication and Accessibility (AGT-08)."""

    division_id = DivisionId.DIV_04
    lead_agent = AgentRoleId.PUBLIC_BRIEFING_LIAISON

    def __init__(self, llm_provider: LLMProviderPort | None = None) -> None:
        self._llm = llm_provider

    def run(
        self,
        dataset: ScenarioDataset,
        waves: list[EvacuationWave],
        referenced_calculation_ids: list[str],
    ) -> tuple[str, DivisionAssessment, str]:
        deterministic_briefing = (
            f"PROTOTYPE SIMULATION BRIEFING ({dataset.metadata.title}): "
            + " ".join(w.instruction_summary for w in waves)
        )
        used_mode = "chief_deterministic_fallback"
        briefing_text = deterministic_briefing
        warnings: list[str] = []

        if self._llm is not None and self._llm.is_live_provider:
            try:
                draft = self._llm.generate_structured(
                    (
                        "Summarize this verified evacuation plan strictly using the provided "
                        "wave summaries without changing any numbers, zone IDs, or feasibility statuses: "
                        f"{deterministic_briefing}"
                    ),
                    BriefingSummaryDraft,
                )
                fact_errors = _validate_briefing_facts(
                    draft.english_summary, deterministic_briefing, waves
                )
                if fact_errors:
                    warnings.extend(fact_errors)
                    briefing_text = deterministic_briefing
                    used_mode = "chief_deterministic_fallback"
                else:
                    briefing_text = f"PROTOTYPE SIMULATION BRIEFING: {draft.english_summary}"
                    used_mode = f"chief_llm:{self._llm.provider_name}"
            except LLMProviderError:
                # Fail safely back to deterministic briefing without altering numeric facts
                briefing_text = deterministic_briefing
                used_mode = "chief_deterministic_fallback"

        assessment = DivisionAssessment(
            division_id=self.division_id,
            lead_agent=self.lead_agent,
            summary=(
                f"Prepared structured English briefing grounded in {len(waves)} verified wave(s) "
                f"(mode={used_mode})."
            ),
            referenced_calculation_ids=referenced_calculation_ids,
            warnings=warnings,
            completed_at=datetime.now(UTC),
        )
        return briefing_text, assessment, used_mode


class IndependentSafetyDivision:
    """DIV-05: Independent Safety and Verification (AGT-07)."""

    division_id = DivisionId.DIV_05
    lead_agent = AgentRoleId.SAFETY_VERIFIER

    def __init__(self, verifier: SafetyVerifierPort) -> None:
        self._verifier = verifier

    def run(
        self,
        candidate_plan: EvacuationPlanResponse,
        dataset: ScenarioDataset,
    ) -> tuple[SafetyVerificationReport, DivisionAssessment]:
        report = self._verifier.verify_plan(candidate_plan, dataset)
        assessment = DivisionAssessment(
            division_id=self.division_id,
            lead_agent=self.lead_agent,
            summary=(
                "Independent safety gate PASSED all 6 invariants."
                if report.passed
                else f"Independent safety gate BLOCKED plan ({len(report.blocking_reasons)} violation(s))."
            ),
            referenced_calculation_ids=[r.engine_run_id for r in candidate_plan.engine_receipts],
            warnings=list(report.blocking_reasons),
            completed_at=datetime.now(UTC),
        )
        return report, assessment
