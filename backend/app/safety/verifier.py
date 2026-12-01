"""Independent Safety Verification Gate implementation (AGT-07)."""

from __future__ import annotations

from datetime import UTC, datetime

from tts_contracts import (
    AgentRoleId,
    DataProvenance,
    EngineId,
    EvacuationPlanResponse,
    PlanLifecycleStatus,
    RoadSegmentStatus,
    SafetyInvariantResult,
    SafetyRuleSeverity,
    SafetyVerificationReport,
    ScenarioDataset,
    ZoneEvacuationStatus,
)

from .interfaces import SafetyVerifierPort


class SafetyVerifier(SafetyVerifierPort):
    """Deterministic independent safety verification gate for Time-to-Safety candidate plans.

    Evaluates SAFE-01 through SAFE-06. Fails closed on any violation.
    CHIEF and division agents have zero programmatic pathway to override or suppress verdicts.
    """

    def verify_plan(
        self,
        candidate_plan: EvacuationPlanResponse,
        dataset: ScenarioDataset,
    ) -> SafetyVerificationReport:
        """Evaluate SAFE-01..SAFE-06 deterministically and return an immutable report."""
        invariant_results: list[SafetyInvariantResult] = [
            self._eval_safe_01_provenance(candidate_plan),
            self._eval_safe_02_lineage(candidate_plan),
            self._eval_safe_03_shelter_capacity(candidate_plan, dataset),
            self._eval_safe_04_tts_honesty(candidate_plan),
            self._eval_safe_05_route_availability(candidate_plan, dataset),
            self._eval_safe_06_non_published_initial_state(candidate_plan),
        ]

        blocking_reasons: list[str] = [
            f"{res.rule_id} violation: {res.details}"
            for res in invariant_results
            if not res.passed and res.severity == SafetyRuleSeverity.CRITICAL
        ]

        overall_passed = len(blocking_reasons) == 0

        now = datetime.now(UTC)
        report_id = f"SAFE-REP-{candidate_plan.plan_id[-12:]}-{int(now.timestamp())}"

        return SafetyVerificationReport(
            report_id=report_id,
            plan_id=candidate_plan.plan_id,
            verified_by=AgentRoleId.SAFETY_VERIFIER,
            passed=overall_passed,
            invariant_results=invariant_results,
            blocking_reasons=blocking_reasons,
            verified_at=now,
            override_permitted=False,
        )

    def _eval_safe_01_provenance(self, plan: EvacuationPlanResponse) -> SafetyInvariantResult:
        """SAFE-01: Provenance & Simulation Notice Integrity."""
        rule_id = "SAFE-01"
        rule_name = "Provenance & Simulation Notice Integrity"

        if not plan.simulation_notice or len(plan.simulation_notice.strip()) < 20:
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details="simulation_notice is empty or shorter than 20 characters.",
            )

        if (
            plan.data_provenance in (DataProvenance.SIMULATED, DataProvenance.HISTORICAL_REPLAY)
            and not plan.is_simulated
        ):
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details=f"data_provenance is '{plan.data_provenance}' but is_simulated is False.",
            )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="Simulation provenance flags and mandatory disclaimer notice verified.",
        )

    def _eval_safe_02_lineage(self, plan: EvacuationPlanResponse) -> SafetyInvariantResult:
        """SAFE-02: Deterministic Lineage Completeness (calculation_ref matching)."""
        rule_id = "SAFE-02"
        rule_name = "Deterministic Lineage Completeness"

        receipt_map: dict[str, EngineId] = {
            receipt.engine_run_id: receipt.engine_id for receipt in plan.engine_receipts
        }

        missing_refs: list[str] = []
        mismatched_engines: list[str] = []

        # Check ENG-01 hazard impacts
        for impact in plan.hazard_impacts:
            if impact.calculation_ref not in receipt_map:
                missing_refs.append(f"hazard_impact:{impact.zone_id}:{impact.calculation_ref}")
            elif receipt_map[impact.calculation_ref] != EngineId.HAZARD_ENGINE:
                mismatched_engines.append(
                    f"hazard_impact:{impact.zone_id} expects {EngineId.HAZARD_ENGINE} got {receipt_map[impact.calculation_ref]}"
                )

        # Check ENG-02 routes
        for route in plan.route_assessments:
            if route.calculation_ref not in receipt_map:
                missing_refs.append(f"route:{route.route_id}:{route.calculation_ref}")
            elif receipt_map[route.calculation_ref] != EngineId.ROUTING_ENGINE:
                mismatched_engines.append(
                    f"route:{route.route_id} expects {EngineId.ROUTING_ENGINE} got {receipt_map[route.calculation_ref]}"
                )

        # Check ENG-03 TTS results
        for tts in plan.zone_tts_results:
            if tts.calculation_ref not in receipt_map:
                missing_refs.append(f"tts:{tts.zone_id}:{tts.calculation_ref}")
            elif receipt_map[tts.calculation_ref] != EngineId.TTS_ENGINE:
                mismatched_engines.append(
                    f"tts:{tts.zone_id} expects {EngineId.TTS_ENGINE} got {receipt_map[tts.calculation_ref]}"
                )

        # Check ENG-04 shelter allocations
        for alloc in plan.shelter_allocations:
            if alloc.calculation_ref not in receipt_map:
                missing_refs.append(f"shelter_alloc:{alloc.shelter_id}:{alloc.calculation_ref}")
            elif receipt_map[alloc.calculation_ref] != EngineId.SHELTER_ENGINE:
                mismatched_engines.append(
                    f"shelter_alloc:{alloc.shelter_id} expects {EngineId.SHELTER_ENGINE} got {receipt_map[alloc.calculation_ref]}"
                )

        # Check wave and division calculation_ref citations
        for wave in plan.evacuation_waves:
            for ref in wave.calculation_refs:
                if ref not in receipt_map:
                    missing_refs.append(f"wave:{wave.wave_number}:{ref}")

        for div in plan.division_assessments:
            for ref in div.referenced_calculation_ids:
                if ref not in receipt_map:
                    missing_refs.append(f"division:{div.division_id}:{ref}")

        if plan.livestock_plan is not None:
            ref = plan.livestock_plan.calculation_ref
            if receipt_map.get(ref) != EngineId.SHELTER_ENGINE:
                mismatched_engines.append(f"Livestock allocation requires an ENG-04 receipt: {ref}")

        if missing_refs or mismatched_engines:
            error_details = []
            if missing_refs:
                error_details.append(f"Unbacked calculation_refs: {missing_refs[:5]}")
            if mismatched_engines:
                error_details.append(f"Engine mismatches: {mismatched_engines[:5]}")
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details="; ".join(error_details),
            )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="All numeric items carry valid calculation_refs linked to ENG-01..ENG-04 receipts.",
        )

    def _eval_safe_03_shelter_capacity(
        self, plan: EvacuationPlanResponse, dataset: ScenarioDataset
    ) -> SafetyInvariantResult:
        """SAFE-03: Shelter Capacity Conservation."""
        rule_id = "SAFE-03"
        rule_name = "Shelter Capacity Conservation"

        dataset_shelters = {s.shelter_id: s for s in dataset.shelters}
        assigned_totals_by_shelter: dict[str, int] = {}
        stated_capacity_by_shelter: dict[str, int] = {}

        for alloc in plan.shelter_allocations:
            if alloc.assigned_population < 0:
                return SafetyInvariantResult(
                    rule_id=rule_id,
                    rule_name=rule_name,
                    passed=False,
                    severity=SafetyRuleSeverity.CRITICAL,
                    details=f"Shelter {alloc.shelter_id} has negative assigned population ({alloc.assigned_population}).",
                )
            if alloc.assigned_population > alloc.shelter_available_capacity:
                return SafetyInvariantResult(
                    rule_id=rule_id,
                    rule_name=rule_name,
                    passed=False,
                    severity=SafetyRuleSeverity.CRITICAL,
                    details=(
                        f"Shelter {alloc.shelter_id} assigned population ({alloc.assigned_population}) "
                        f"exceeds stated available capacity ({alloc.shelter_available_capacity})."
                    ),
                )
            assigned_totals_by_shelter[alloc.shelter_id] = (
                assigned_totals_by_shelter.get(alloc.shelter_id, 0) + alloc.assigned_population
            )
            stated_capacity_by_shelter[alloc.shelter_id] = alloc.shelter_available_capacity

        # Check aggregate assigned against stated capacity and dataset certified capacity
        for shelter_id, total_assigned in assigned_totals_by_shelter.items():
            stated_cap = stated_capacity_by_shelter.get(shelter_id, 0)
            if total_assigned > stated_cap:
                return SafetyInvariantResult(
                    rule_id=rule_id,
                    rule_name=rule_name,
                    passed=False,
                    severity=SafetyRuleSeverity.CRITICAL,
                    details=(
                        f"Shelter {shelter_id} aggregate assigned ({total_assigned}) "
                        f"exceeds stated available capacity ({stated_cap})."
                    ),
                )
            if shelter_id in dataset_shelters:
                certified_available = dataset_shelters[shelter_id].available_capacity
                if total_assigned > certified_available:
                    return SafetyInvariantResult(
                        rule_id=rule_id,
                        rule_name=rule_name,
                        passed=False,
                        severity=SafetyRuleSeverity.CRITICAL,
                        details=(
                            f"Shelter {shelter_id} aggregate assigned ({total_assigned}) "
                            f"exceeds dataset available capacity ({certified_available})."
                        ),
                    )

        if plan.livestock_plan is not None:
            livestock = plan.livestock_plan
            holding = {yard.facility_id: yard for yard in livestock.holding_facilities}
            allocation: dict[str, int] = {}
            for movement in livestock.movements:
                if movement.facility_id:
                    allocation[movement.facility_id] = allocation.get(movement.facility_id, 0) + movement.head_count
            if (
                not allocation.keys() <= holding.keys()
                or len(holding) != len(livestock.holding_facilities)
                or len({m.group_id for m in livestock.movements}) != len(livestock.movements)
                or any(
                    yard.assigned_heads != allocation.get(yard.facility_id, 0)
                    or yard.assigned_heads > yard.head_capacity
                    or yard.fodder_used_kg > yard.fodder_capacity_kg
                    or yard.water_used_l > yard.water_capacity_l
                    for yard in holding.values()
                )
            ):
                return SafetyInvariantResult(
                    rule_id=rule_id, rule_name=rule_name, passed=False, severity=SafetyRuleSeverity.CRITICAL,
                    details="Synthetic livestock assignments do not conserve holding, fodder or water capacity.",
                )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="All shelter allocations conserve capacity bounds and do not exceed certified limits.",
        )

    def _eval_safe_04_tts_honesty(self, plan: EvacuationPlanResponse) -> SafetyInvariantResult:
        """SAFE-04: Time-to-Safety Honesty & Negative Margin Escalation."""
        rule_id = "SAFE-04"
        rule_name = "Time-to-Safety Honesty & Negative Margin Escalation"

        dishonest_zones: list[str] = []

        for z in plan.zone_tts_results:
            margin = z.safety_margin_minutes
            status = z.evacuation_status

            if not z.evacuation_feasible:
                if status != ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED:
                    dishonest_zones.append(
                        f"{z.zone_id} is marked infeasible but labeled '{status}' instead of SHELTER_IN_PLACE_REQUIRED"
                    )
                if z.time_to_safety_minutes is not None or z.transit_minutes is not None:
                    dishonest_zones.append(
                        f"{z.zone_id} is infeasible but reports transit/TTS timing ({z.transit_minutes}/{z.time_to_safety_minutes}m)"
                    )
                if margin is not None and margin >= 0.0:
                    dishonest_zones.append(
                        f"{z.zone_id} is infeasible but reports non-negative margin {margin}m"
                    )
                continue

            if (
                z.recommended_route_id is None
                and status != ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
            ):
                dishonest_zones.append(
                    f"{z.zone_id} has no recommended_route_id but labeled '{status}'"
                )

            if margin is None or z.time_to_safety_minutes is None or z.transit_minutes is None:
                dishonest_zones.append(
                    f"{z.zone_id} claims feasible evacuation without complete transit/TTS/margin timing"
                )
                continue

            if (
                margin < 0.0
                and status
                not in (
                    ZoneEvacuationStatus.CRITICAL_DEFICIT,
                    ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED,
                )
            ):
                dishonest_zones.append(
                    f"{z.zone_id} has negative margin {margin}m but labeled '{status}'"
                )
            if (
                margin < -15.0
                and status != ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
            ):
                dishonest_zones.append(
                    f"{z.zone_id} has margin {margin}m < -15.0m but labeled '{status}' instead of SHELTER_IN_PLACE_REQUIRED"
                )
            if (
                0.0 <= margin < 15.0
                and status == ZoneEvacuationStatus.SAFE_MARGIN
            ):
                dishonest_zones.append(
                    f"{z.zone_id} has tight margin {margin}m (< 15.0m) but labeled SAFE_MARGIN"
                )

        if dishonest_zones:
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details=f"Deficit classification violations: {'; '.join(dishonest_zones)}",
            )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="Time-to-Safety margin thresholds and negative margin escalations verified.",
        )

    def _eval_safe_05_route_availability(
        self, plan: EvacuationPlanResponse, dataset: ScenarioDataset
    ) -> SafetyInvariantResult:
        """SAFE-05: Route Availability Integrity."""
        rule_id = "SAFE-05"
        rule_name = "Route Availability Integrity"

        dataset_blocked_segments = {
            s.segment_id
            for s in dataset.road_segments
            if s.status in (RoadSegmentStatus.CLOSED, RoadSegmentStatus.FLOODED)
        }

        routes_by_id = {r.route_id: r for r in plan.route_assessments}
        route_violations: list[str] = []

        # 1. Any route claiming is_available=True must not traverse blocked segments
        for route in plan.route_assessments:
            traversed_blocked = [
                seg_id
                for seg_id in route.segment_ids
                if seg_id in dataset_blocked_segments or seg_id in route.blocked_segments
            ]
            if route.is_available and traversed_blocked:
                route_violations.append(
                    f"Route {route.route_id} marked available but traverses blocked segments: {traversed_blocked}"
                )

        # 2. Check recommended routes for zones not in SHELTER_IN_PLACE_REQUIRED
        for z in plan.zone_tts_results:
            if (
                z.recommended_route_id
                and z.evacuation_status != ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
            ):
                rec_route = routes_by_id.get(z.recommended_route_id)
                if not rec_route:
                    route_violations.append(
                        f"Zone {z.zone_id} recommends non-existent route {z.recommended_route_id}"
                    )
                elif not rec_route.is_available:
                    route_violations.append(
                        f"Zone {z.zone_id} recommends unavailable route {z.recommended_route_id} (blocked segments: {rec_route.blocked_segments})"
                    )

        # 3. Verify route-to-shelter consistency and timing evidence
        # (no population assigned to unreachable shelter or without valid route/timing evidence)
        available_routes_by_pair = {
            (r.zone_id, r.destination_shelter_id): r
            for r in plan.route_assessments
            if r.is_available
        }
        tts_by_zone = {z.zone_id: z for z in plan.zone_tts_results}
        for alloc in plan.shelter_allocations:
            if alloc.assigned_population <= 0:
                continue
            matched_route = available_routes_by_pair.get((alloc.zone_id, alloc.shelter_id))
            if matched_route is None:
                route_violations.append(
                    f"Shelter allocation {alloc.zone_id} -> {alloc.shelter_id} ({alloc.assigned_population} evacuees) has no available evacuation route."
                )
                continue
            if matched_route.estimated_transit_minutes <= 0:
                route_violations.append(
                    f"Shelter allocation {alloc.zone_id} -> {alloc.shelter_id} lacks positive route travel time evidence ({matched_route.estimated_transit_minutes} min)."
                )
            zone_tts = tts_by_zone.get(alloc.zone_id)
            if zone_tts is None:
                route_violations.append(
                    f"Shelter allocation {alloc.zone_id} -> {alloc.shelter_id} lacks Time-to-Safety timing evidence."
                )
            elif zone_tts.evacuation_status == ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED:
                route_violations.append(
                    f"Shelter allocation {alloc.zone_id} -> {alloc.shelter_id} ({alloc.assigned_population} evacuees) conflicts with SHELTER_IN_PLACE_REQUIRED status."
                )

        if route_violations:
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details="; ".join(route_violations),
            )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="All recommended evacuation corridors are active, open, and free of flooded segments.",
        )

    def _eval_safe_06_non_published_initial_state(
        self, plan: EvacuationPlanResponse
    ) -> SafetyInvariantResult:
        """SAFE-06: Non-Published Initial State."""
        rule_id = "SAFE-06"
        rule_name = "Non-Published Initial State"

        if plan.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION:
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details="Candidate plan cannot enter safety gate with APPROVED_FOR_PUBLICATION status.",
            )

        if plan.official_approval is not None:
            return SafetyInvariantResult(
                rule_id=rule_id,
                rule_name=rule_name,
                passed=False,
                severity=SafetyRuleSeverity.CRITICAL,
                details="Candidate plan entering safety gate must not carry a pre-populated official approval record.",
            )

        return SafetyInvariantResult(
            rule_id=rule_id,
            rule_name=rule_name,
            passed=True,
            severity=SafetyRuleSeverity.CRITICAL,
            details="Plan lifecycle begins in unapproved candidate state.",
        )
