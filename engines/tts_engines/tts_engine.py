"""ENG-03: Deterministic Time-to-Safety (T_safety) & Margin Engine."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime

from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    HazardImpactResult,
    PopulationZone,
    RouteAssessment,
    ShelterAllocation,
    ZoneEvacuationStatus,
    ZoneTimeToSafetyResult,
)

from .diagnostics import (
    FeasibilityExplanation,
    HonestZoneTTSResult,
    InfeasibilityReasonCode,
)
from .interfaces import TimeToSafetyEngineProtocol

ENGINE_VERSION = "3.1.0"


def _classify_blocked_entries(blocked_entries: list[str]) -> list[InfeasibilityReasonCode]:
    """Map RouteAssessment.blocked_segments diagnostic tags to structured reason codes."""
    reasons: list[InfeasibilityReasonCode] = []
    if any("(CLOSES_AT_" in b for b in blocked_entries):
        reasons.append(InfeasibilityReasonCode.ROAD_CLOSURE_DEADLINE)
    if any(
        not b.startswith(("NO_PATH_FOUND", "DISCONNECTED", "NO_PHYSICAL_CONNECTIVITY")) and "(CLOSES_AT_" not in b
        for b in blocked_entries
    ):
        reasons.append(InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD)
    if not reasons:
        reasons.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)
    return reasons


class DeterministicTTSEngine(TimeToSafetyEngineProtocol):
    """Deterministic implementation of ENG-03.

    Calculates mobilization, clearance, transit, and buffer times, and computes
    exact safety margin = time_to_impact - time_to_safety with canonical status classifications.
    Strictly aligns recommended route with actual assigned shelter when allocations are provided.
    """

    def compute_tts_margins(
        self,
        zones: list[PopulationZone],
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        impact_map = {h.zone_id: h for h in hazard_impacts}
        # TASK 3: Do not allow a blocked/diagnostic route to overwrite an available route to the same destination.
        # Prefer available routes, then lower transit time, then shorter distance.
        routes_by_zone_and_shelter: dict[tuple[str, str], RouteAssessment] = {}
        for r in routes:
            key = (r.zone_id, r.destination_shelter_id)
            if key not in routes_by_zone_and_shelter:
                routes_by_zone_and_shelter[key] = r
            else:
                existing = routes_by_zone_and_shelter[key]
                if not existing.is_available and r.is_available or (
                    existing.is_available
                    and r.is_available
                    and r.estimated_transit_minutes < existing.estimated_transit_minutes
                ):
                    routes_by_zone_and_shelter[key] = r

        routes_by_zone: dict[str, list[RouteAssessment]] = {}
        for r in routes:
            routes_by_zone.setdefault(r.zone_id, []).append(r)

        # Map assigned shelter(s) per zone if allocations exist
        assigned_shelters_by_zone: dict[str, list[str]] = {}
        if shelter_allocations:
            for alloc in shelter_allocations:
                if alloc.assigned_population > 0:
                    assigned_shelters_by_zone.setdefault(alloc.zone_id, []).append(alloc.shelter_id)

        buffer_min = max(0.0, float(safety_buffer_minutes))

        # Deterministic digest of all material inputs
        canonical_input = {
            "solver": "tts_engine_v3_aligned",
            "buffer": buffer_min,
            "zones": [
                {"id": z.zone_id, "mob": z.baseline_mobilization_minutes, "clr": z.baseline_clearance_minutes}
                for z in sorted(zones, key=lambda z: z.zone_id)
            ],
            "impacts": [
                {
                    "zone_id": h.zone_id,
                    "time_to_impact": h.time_to_impact_minutes,
                    "severity": h.hazard_severity_index,
                    "calc_ref": h.calculation_ref,
                }
                for h in sorted(hazard_impacts, key=lambda h: h.zone_id)
            ],
            "routes": [
                {
                    "route_id": r.route_id,
                    "zone_id": r.zone_id,
                    "dest": r.destination_shelter_id,
                    "is_available": r.is_available,
                    "transit": r.estimated_transit_minutes,
                }
                for r in sorted(routes, key=lambda r: r.route_id)
            ],
            "assigned_shelters": [
                {"zone_id": z_id, "shelters": sorted(s_ids)}
                for z_id, s_ids in sorted(assigned_shelters_by_zone.items(), key=lambda kv: kv[0])
            ],
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(UTC)
        engine_run_id = f"eng-03-run-{digest[:12]}"

        tts_results: list[ZoneTimeToSafetyResult] = []
        honest_results: list[HonestZoneTTSResult] = []
        explanations: list[FeasibilityExplanation] = []

        allocations_by_zone: dict[str, list[ShelterAllocation]] = {}
        exhausted_shelters: set[str] = set()
        if shelter_allocations:
            for alloc in shelter_allocations:
                allocations_by_zone.setdefault(alloc.zone_id, []).append(alloc)
                if alloc.shelter_available_capacity == 0 or alloc.utilization_ratio >= 0.9999:
                    exhausted_shelters.add(alloc.shelter_id)

        for zone in zones:
            impact = impact_map.get(zone.zone_id)
            hazard_verified = (
                impact is not None
                and getattr(impact, "impact_level", "") not in {"UNKNOWN_HAZARD", "UNKNOWN"}
            )
            time_to_impact = impact.time_to_impact_minutes if impact else 0.0

            mobilization = round(zone.baseline_mobilization_minutes, 1)
            clearance = round(zone.baseline_clearance_minutes, 1)
            preparation = round(mobilization + clearance, 1)

            selected_route: RouteAssessment | None = None
            has_viable_route = False

            # If shelter allocations are provided, enforce alignment with actual assigned shelter(s)
            if shelter_allocations is not None:
                assigned_shelter_ids = assigned_shelters_by_zone.get(zone.zone_id, [])
                if assigned_shelter_ids:
                    # TASK 4: For split-zone allocations, evaluate routes to all assigned shelters independently.
                    # Use the conservative aggregate timing (maximum transit time among assigned shelters)
                    # to ensure safety guarantees hold for 100% of the evacuating population in this zone.
                    candidate_routes: list[RouteAssessment] = []
                    for shlt_id in assigned_shelter_ids:
                        cand = routes_by_zone_and_shelter.get((zone.zone_id, shlt_id))
                        if cand and cand.is_available:
                            candidate_routes.append(cand)

                    if candidate_routes and len(candidate_routes) == len(assigned_shelter_ids):
                        # All assigned shelters have verified available routes; select the conservative (longest transit) route
                        selected_route = max(candidate_routes, key=lambda r: r.estimated_transit_minutes)
                        has_viable_route = True
                    elif candidate_routes:
                        # Some assigned shelters lack available routes -> fail closed to unviable
                        selected_route = None
                        has_viable_route = False
                    else:
                        selected_route = None
                        has_viable_route = False
                else:
                    # Zone was NOT assigned to any shelter (unresolved / disconnected)
                    selected_route = None
                    has_viable_route = False
            else:
                # Standalone TTS check without pre-existing shelter allocations
                zone_routes = routes_by_zone.get(zone.zone_id, [])
                available_routes = [r for r in zone_routes if r.is_available]
                if available_routes:
                    selected_route = min(available_routes, key=lambda r: r.estimated_transit_minutes)
                    has_viable_route = True

            prep_estimate = round(mobilization + clearance + buffer_min, 4)
            if selected_route and has_viable_route:
                transit_val = round(selected_route.estimated_transit_minutes, 1)
                rec_route_id: str | None = selected_route.route_id
                tts_val = round(mobilization + clearance + transit_val + buffer_min, 4)
                margin_val = round(time_to_impact - tts_val, 4)
                transit: float | None = transit_val
                tts: float | None = tts_val
                margin: float | None = margin_val
                evacuation_feasible = True

                # Contractual classification (DATA_CONTRACTS.md)
                if margin_val < -15.0:
                    evac_status = ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
                elif -15.0 <= margin_val < 0.0:
                    evac_status = ZoneEvacuationStatus.CRITICAL_DEFICIT
                elif 0.0 <= margin_val < 15.0:
                    evac_status = ZoneEvacuationStatus.TIGHT_MARGIN
                else:
                    evac_status = ZoneEvacuationStatus.SAFE_MARGIN
            else:
                # Unreachable or unassigned zone: never represent missing transit as 0.0
                # and never emit a positive evacuation margin without a feasible route.
                transit = None
                rec_route_id = None
                has_viable_route = False
                tts = None
                margin = None
                evacuation_feasible = False
                evac_status = ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED

            tts_results.append(
                ZoneTimeToSafetyResult(
                    zone_id=zone.zone_id,
                    mobilization_minutes=mobilization,
                    clearance_minutes=clearance,
                    transit_minutes=transit,
                    safety_buffer_minutes=buffer_min,
                    time_to_safety_minutes=tts,
                    time_to_impact_minutes=time_to_impact,
                    safety_margin_minutes=margin,
                    evacuation_feasible=evacuation_feasible,
                    preparation_estimate_minutes=prep_estimate,
                    evacuation_status=evac_status,
                    recommended_route_id=rec_route_id,
                    calculation_ref=engine_run_id,
                )
            )

            # Build mathematically honest TTS diagnostic (B1 & B2)
            zone_reasons: list[InfeasibilityReasonCode] = []
            if not hazard_verified:
                zone_reasons.append(InfeasibilityReasonCode.MISSING_REQUIRED_DATA)

            if not has_viable_route:
                zone_routes_all = routes_by_zone.get(zone.zone_id, [])
                avail_zone_routes = [r for r in zone_routes_all if r.is_available]
                z_allocs = allocations_by_zone.get(zone.zone_id, [])
                if shelter_allocations is not None and not assigned_shelters_by_zone.get(zone.zone_id):
                    if avail_zone_routes:
                        # Routes exist, so zero assignment came from hazard deadline or capacity exhaustion
                        min_avail_tts = min(
                            mobilization + clearance + r.estimated_transit_minutes + buffer_min
                            for r in avail_zone_routes
                        )
                        if hazard_verified and min_avail_tts > time_to_impact:
                            zone_reasons.append(InfeasibilityReasonCode.HAZARD_ARRIVAL_DEADLINE)
                            zone_reasons.append(InfeasibilityReasonCode.EXCESSIVE_TRAVEL_TIME)
                        elif (
                            (z_allocs and all(a.shelter_available_capacity == 0 for a in z_allocs))
                            or all(r.destination_shelter_id in exhausted_shelters for r in avail_zone_routes)
                        ):
                            zone_reasons.append(InfeasibilityReasonCode.SHELTER_CAPACITY_EXHAUSTED)
                    else:
                        blocked_entries = [b for r in zone_routes_all for b in r.blocked_segments]
                        zone_reasons.extend(_classify_blocked_entries(blocked_entries))
                elif not avail_zone_routes:
                    blocked_entries = [b for r in zone_routes_all for b in r.blocked_segments]
                    zone_reasons.extend(_classify_blocked_entries(blocked_entries))

            honest_transit: float | None = transit if has_viable_route else None
            honest_tts: float | None = tts if has_viable_route else None
            honest_impact: float | None = time_to_impact if hazard_verified else None
            honest_margin: float | None = (
                margin if (has_viable_route and hazard_verified) else None
            )
            honest_available = bool(has_viable_route and hazard_verified)
            honest_detail = (
                f"Evacuation feasible via {rec_route_id} (TTS={honest_tts}m, margin={honest_margin}m)"
                if honest_available
                else (
                    f"Evacuation timing unavailable (preparation={preparation}m); "
                    f"reasons={[c.value for c in zone_reasons]}"
                )
            )
            honest_results.append(
                HonestZoneTTSResult(
                    zone_id=zone.zone_id,
                    mobilization_minutes=mobilization,
                    clearance_minutes=clearance,
                    preparation_minutes=preparation,
                    transit_minutes=honest_transit,
                    safety_buffer_minutes=buffer_min,
                    time_to_safety_minutes=honest_tts,
                    time_to_impact_minutes=honest_impact,
                    safety_margin_minutes=honest_margin,
                    evacuation_timing_available=honest_available,
                    evacuation_status=evac_status,
                    recommended_route_id=rec_route_id,
                    infeasibility_reasons=zone_reasons,
                    explanation=honest_detail,
                    calculation_ref=engine_run_id,
                )
            )
            explanations.append(
                FeasibilityExplanation(
                    entity_type="tts",
                    zone_id=zone.zone_id,
                    shelter_id=None,
                    route_id=rec_route_id,
                    is_feasible=honest_available and evac_status != ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED,
                    reason_codes=zone_reasons,
                    details=honest_detail,
                    calculation_ref=engine_run_id,
                )
            )

        self.last_honest_results = honest_results
        self.last_explanations = explanations
        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.TTS_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )

        return tts_results, receipt

    def compute_tts_honest(
        self,
        zones: list[PopulationZone],
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
        shelter_allocations: list[ShelterAllocation] | None = None,
    ) -> tuple[list[HonestZoneTTSResult], EngineCalculationReceipt]:
        """Compute mathematically honest Time-to-Safety results where unavailable transit/margin are None."""
        _, receipt = self.compute_tts_margins(
            zones=zones,
            hazard_impacts=hazard_impacts,
            routes=routes,
            safety_buffer_minutes=safety_buffer_minutes,
            shelter_allocations=shelter_allocations,
        )
        return list(self.last_honest_results), receipt
