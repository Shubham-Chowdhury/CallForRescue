"""ENG-04: Deterministic Capacity-Constrained Global Shelter Allocation Engine.

Implements a globally optimal Minimum-Cost Maximum-Flow formulation
incorporating pre-allocation hazard deadline filtering, strict capacity bounds,
vulnerability prioritization, and strict population conservation.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime

import networkx as nx  # type: ignore[import-untyped]
from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    HazardImpactResult,
    PopulationZone,
    RouteAssessment,
    ShelterAllocation,
    ShelterFacility,
)

from .diagnostics import FeasibilityExplanation, InfeasibilityReasonCode
from .interfaces import ShelterEngineProtocol

ENGINE_VERSION = "3.2.0"


class DeterministicShelterEngine(ShelterEngineProtocol):
    """Deterministic global shelter allocator using Minimum-Cost Maximum-Flow.

    Guarantees:
    1. Zero unreachable allocation: Only shelters reachable via a verified available route
       that arrives BEFORE hazard impact can receive positive assignments.
    2. Capacity conservation: No shelter exceeds certified available capacity.
    3. Global coverage maximization: Maximizes total evacuees placed across the entire network.
    4. Vulnerability prioritization: High-vulnerability populations are prioritized.
    5. Population conservation: For every zone, sum(assigned) + unassigned_overflow = total_population.
    6. Visibility of isolated zones: Unreachable zones are preserved with 0 assigned and full overflow.
    """

    def allocate_shelters(
        self,
        zones: list[PopulationZone],
        shelters: list[ShelterFacility],
        routes: list[RouteAssessment],
        hazard_impacts: list[HazardImpactResult] | None = None,
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        buffer_min = max(0.0, float(safety_buffer_minutes))
        # TASK 2: Missing, None, or empty hazard information strictly fails closed.
        # No positive evacuation allocations may be produced without verified hazard impact windows.
        impact_map: dict[str, float] = {}
        if hazard_impacts:
            impact_map = {
                h.zone_id: float(h.time_to_impact_minutes)
                for h in hazard_impacts
                if getattr(h, "time_to_impact_minutes", None) is not None
                and h.time_to_impact_minutes >= 0
                and getattr(h, "impact_level", "") not in {"UNKNOWN_HAZARD", "UNKNOWN"}
            }

        # Step 4: Filter candidate routes before allocation
        # Must be is_available AND evacuation must finish before hazard arrival (TTS <= T_impact)
        # Authoritative rule: If hazard_impacts is None, empty, or missing a zone, that zone cannot receive positive allocations.
        zone_by_id = {z.zone_id: z for z in zones}
        available_destinations_by_zone: dict[str, set[str]] = {}
        transit_time_by_zone_shelter: dict[tuple[str, str], float] = {}
        deadline_rejected_zones: set[str] = set()
        routes_by_zone: dict[str, list[RouteAssessment]] = {}

        for r in routes:
            routes_by_zone.setdefault(r.zone_id, []).append(r)
            if not r.is_available:
                continue

            z = zone_by_id.get(r.zone_id)
            if not z:
                continue

            # Strict fail-closed check: zone MUST have a validated positive impact window
            if r.zone_id not in impact_map:
                # Missing, empty, or invalid hazard signal -> FAIL CLOSED (zero allocation)
                continue

            time_to_impact = impact_map[r.zone_id]
            tts_est = z.baseline_mobilization_minutes + z.baseline_clearance_minutes + r.estimated_transit_minutes + buffer_min
            if tts_est > time_to_impact:
                # Infeasible: cannot reach shelter before hazard strikes!
                deadline_rejected_zones.add(r.zone_id)
                continue

            available_destinations_by_zone.setdefault(r.zone_id, set()).add(
                r.destination_shelter_id
            )
            key = (r.zone_id, r.destination_shelter_id)
            if key not in transit_time_by_zone_shelter or r.estimated_transit_minutes < transit_time_by_zone_shelter[key]:
                transit_time_by_zone_shelter[key] = r.estimated_transit_minutes

        initial_capacity: dict[str, int] = {
            s.shelter_id: s.available_capacity for s in shelters
        }

        # Canonical input digest capturing all material inputs including mobilization and clearance
        canonical_input = {
            "solver": "networkx_min_cost_flow_v3.2",
            "safety_buffer_minutes": buffer_min,
            "zones": [
                {
                    "id": z.zone_id,
                    "pop": z.total_population,
                    "vuln": z.vulnerable_population,
                    "mob": z.baseline_mobilization_minutes,
                    "clr": z.baseline_clearance_minutes,
                }
                for z in sorted(zones, key=lambda z: z.zone_id)
            ],
            "shelters": [
                {"id": s.shelter_id, "cap": s.available_capacity}
                for s in sorted(shelters, key=lambda s: s.shelter_id)
            ],
            "hazard_deadlines": [
                {"zone_id": k, "t_impact": v}
                for k, v in sorted(impact_map.items(), key=lambda kv: kv[0])
            ],
            "time_feasible_corridors": [
                {
                    "z": z_id,
                    "dest": shlt_id,
                    "time": transit_time_by_zone_shelter[(z_id, shlt_id)],
                }
                for z_id, shlt_id in sorted(transit_time_by_zone_shelter.keys())
            ],
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(UTC)
        engine_run_id = f"eng-04-run-{digest[:12]}"

        if not zones:
            receipt = EngineCalculationReceipt(
                engine_run_id=engine_run_id,
                engine_id=EngineId.SHELTER_ENGINE,
                engine_version=ENGINE_VERSION,
                input_digest=digest,
                computed_at=now,
                deterministic=True,
            )
            return [], receipt

        # Build Min-Cost Max-Flow graph
        flow_graph = nx.DiGraph()
        source_node = "__SOURCE__"
        sink_node = "__SINK__"

        flow_graph.add_node(source_node)
        flow_graph.add_node(sink_node)

        for z in zones:
            z_node = f"ZONE_{z.zone_id}"
            flow_graph.add_node(z_node)
            flow_graph.add_edge(source_node, z_node, capacity=z.total_population, weight=0)

            vuln_ratio = z.vulnerable_population / max(1, z.total_population)
            base_reward = -100000
            vuln_bonus = int(-10000 * vuln_ratio)

            reachable_shelters = available_destinations_by_zone.get(z.zone_id, set())
            for shlt_id in reachable_shelters:
                s_node = f"SHLT_{shlt_id}"
                transit_min = transit_time_by_zone_shelter.get((z.zone_id, shlt_id), 0.0)
                transit_penalty = int(transit_min * 10)
                edge_cost = base_reward + vuln_bonus + transit_penalty

                flow_graph.add_edge(z_node, s_node, capacity=z.total_population, weight=edge_cost)

        for s in shelters:
            s_node = f"SHLT_{s.shelter_id}"
            flow_graph.add_node(s_node)
            flow_graph.add_edge(s_node, sink_node, capacity=s.available_capacity, weight=0)

        # Step A: Compute Maximum Flow
        max_flow_val, _ = nx.maximum_flow(flow_graph, source_node, sink_node)

        # Step B: Solve Min-Cost Flow for that exact demand
        assignments_by_zone_shelter: dict[tuple[str, str], int] = {}

        if max_flow_val > 0:
            for node in flow_graph.nodes():
                flow_graph.nodes[node]["demand"] = 0
            flow_graph.nodes[source_node]["demand"] = -max_flow_val
            flow_graph.nodes[sink_node]["demand"] = max_flow_val

            flow_dict = nx.min_cost_flow(flow_graph)

            for z in zones:
                z_node = f"ZONE_{z.zone_id}"
                if z_node in flow_dict:
                    for s_node, flow in flow_dict[z_node].items():
                        if flow > 0 and s_node.startswith("SHLT_"):
                            shlt_id = s_node.replace("SHLT_", "")
                            assignments_by_zone_shelter[(z.zone_id, shlt_id)] = flow

        assigned_totals_by_shelter: dict[str, int] = {}
        for (z_id, s_id), flow in assignments_by_zone_shelter.items():
            assigned_totals_by_shelter[s_id] = assigned_totals_by_shelter.get(s_id, 0) + flow

        allocations: list[ShelterAllocation] = []
        explanations: list[FeasibilityExplanation] = []

        # Construct allocations enforcing exact population conservation
        for zone in sorted(zones, key=lambda z: z.zone_id):
            zone_allocs: list[tuple[str, int]] = []
            for shlt in sorted(shelters, key=lambda s: s.shelter_id):
                flow = assignments_by_zone_shelter.get((zone.zone_id, shlt.shelter_id), 0)
                if flow > 0:
                    zone_allocs.append((shlt.shelter_id, flow))

            total_assigned_zone = sum(flow for _, flow in zone_allocs)
            unassigned_remainder = max(0, zone.total_population - total_assigned_zone)

            if zone_allocs:
                # Zone has one or more positive assignments
                for idx, (shlt_id, flow) in enumerate(zone_allocs):
                    is_last_allocation = (idx == len(zone_allocs) - 1)
                    # Unassigned remainder is attached to the final allocation for the zone
                    # so that sum(assigned) + unassigned = total_population
                    overflow = unassigned_remainder if is_last_allocation else 0

                    used_cap = assigned_totals_by_shelter.get(shlt_id, 0)
                    avail_cap = initial_capacity.get(shlt_id, 1)
                    util_ratio = round(min(1.0, used_cap / max(1, avail_cap)), 4)

                    allocations.append(
                        ShelterAllocation(
                            shelter_id=shlt_id,
                            zone_id=zone.zone_id,
                            assigned_population=flow,
                            shelter_available_capacity=initial_capacity[shlt_id],
                            utilization_ratio=util_ratio,
                            unassigned_overflow=overflow,
                            calculation_ref=engine_run_id,
                        )
                    )
            else:
                # Zone has ZERO assigned population (isolated, blocked, no shelters, or timing violation)
                # MUST NOT BE HIDDEN! Create explicit record with 0 assigned and full overflow
                target_shlt = shelters[0].shelter_id if shelters else "NONE"
                used_cap = assigned_totals_by_shelter.get(target_shlt, 0)
                avail_cap = initial_capacity.get(target_shlt, 0)
                util_ratio = round(min(1.0, used_cap / max(1, avail_cap)), 4)

                allocations.append(
                    ShelterAllocation(
                        shelter_id=target_shlt,
                        zone_id=zone.zone_id,
                        assigned_population=0,
                        shelter_available_capacity=avail_cap,
                        utilization_ratio=util_ratio,
                        unassigned_overflow=zone.total_population,
                        calculation_ref=engine_run_id,
                    )
                )

            # Build structured allocation explanation (B2) backed by computational evidence
            zone_reasons: list[InfeasibilityReasonCode] = []
            if unassigned_remainder > 0:
                if zone.zone_id not in impact_map:
                    zone_reasons.append(InfeasibilityReasonCode.MISSING_REQUIRED_DATA)
                elif not shelters:
                    zone_reasons.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)
                elif available_destinations_by_zone.get(zone.zone_id):
                    remaining_reachable_cap = sum(
                        max(0, initial_capacity.get(s_id, 0) - assigned_totals_by_shelter.get(s_id, 0))
                        for s_id in available_destinations_by_zone[zone.zone_id]
                    )
                    if remaining_reachable_cap == 0:
                        zone_reasons.append(InfeasibilityReasonCode.SHELTER_CAPACITY_EXHAUSTED)
                elif zone.zone_id in deadline_rejected_zones:
                    zone_reasons.append(InfeasibilityReasonCode.HAZARD_ARRIVAL_DEADLINE)
                    zone_reasons.append(InfeasibilityReasonCode.EXCESSIVE_TRAVEL_TIME)
                else:
                    z_routes = routes_by_zone.get(zone.zone_id, [])
                    blocked_entries = [b for r in z_routes for b in r.blocked_segments]
                    if any("(CLOSES_AT_" in b for b in blocked_entries):
                        zone_reasons.append(InfeasibilityReasonCode.ROAD_CLOSURE_DEADLINE)
                    if any(
                        not b.startswith(("NO_PATH_FOUND", "DISCONNECTED", "NO_PHYSICAL_CONNECTIVITY"))
                        and "(CLOSES_AT_" not in b
                        for b in blocked_entries
                    ):
                        zone_reasons.append(InfeasibilityReasonCode.BLOCKED_OR_FLOODED_ROAD)
                    if not zone_reasons:
                        zone_reasons.append(InfeasibilityReasonCode.PHYSICAL_DISCONNECTION)

            explanations.append(
                FeasibilityExplanation(
                    entity_type="allocation",
                    zone_id=zone.zone_id,
                    shelter_id=zone_allocs[0][0] if zone_allocs else (shelters[0].shelter_id if shelters else "NONE"),
                    route_id=None,
                    is_feasible=(unassigned_remainder == 0),
                    reason_codes=zone_reasons,
                    details=(
                        f"Allocated {total_assigned_zone}/{zone.total_population}"
                        if unassigned_remainder == 0
                        else f"Unassigned overflow {unassigned_remainder}/{zone.total_population}"
                    ),
                    calculation_ref=engine_run_id,
                )
            )

        self.last_explanations = explanations
        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.SHELTER_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )

        return allocations, receipt
