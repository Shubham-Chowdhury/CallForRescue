"""ENG-04: Deterministic Capacity-Constrained Shelter & Resource Allocation Engine."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    PopulationZone,
    RouteAssessment,
    ShelterAllocation,
    ShelterFacility,
)

from .interfaces import ShelterEngineProtocol

ENGINE_VERSION = "3.0.0"


class DeterministicShelterEngine(ShelterEngineProtocol):
    """Deterministic implementation of ENG-04.

    Allocates evacuating populations to designated emergency shelters under strict
    capacity invariants (assigned <= available_capacity), prioritizing vulnerable cohorts
    and load balancing without ever hallucinating bed availability.
    """

    def allocate_shelters(
        self,
        zones: list[PopulationZone],
        shelters: list[ShelterFacility],
        routes: list[RouteAssessment],
    ) -> tuple[list[ShelterAllocation], EngineCalculationReceipt]:
        # Track dynamic remaining capacities
        remaining_capacity: dict[str, int] = {
            s.shelter_id: s.available_capacity for s in shelters
        }
        initial_capacity: dict[str, int] = {
            s.shelter_id: s.available_capacity for s in shelters
        }

        # Map available routes per zone
        available_destinations_by_zone: dict[str, list[str]] = {}
        for r in routes:
            if r.is_available:
                available_destinations_by_zone.setdefault(r.zone_id, []).append(
                    r.destination_shelter_id
                )

        # Deterministic input digest
        canonical_input = {
            "zones": sorted(
                [{"id": z.zone_id, "pop": z.total_population, "vuln": z.vulnerable_population} for z in zones],
                key=lambda x: x["id"],
            ),
            "shelters": sorted(
                [{"id": s.shelter_id, "cap": s.available_capacity} for s in shelters],
                key=lambda x: x["id"],
            ),
            "available_corridors": sorted(
                [{"z": r.zone_id, "dest": r.destination_shelter_id} for r in routes if r.is_available],
                key=lambda x: (x["z"], x["dest"]),
            ),
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(timezone.utc)
        engine_run_id = f"eng-04-run-{digest[:12]}"

        allocations: list[ShelterAllocation] = []

        # Sort zones by vulnerability ratio (most vulnerable served first)
        sorted_zones = sorted(
            zones,
            key=lambda z: (z.vulnerable_population / max(1, z.total_population)),
            reverse=True,
        )

        for zone in sorted_zones:
            unassigned = zone.total_population
            candidate_shelter_ids = available_destinations_by_zone.get(zone.zone_id, [])

            # Fallback to any shelter in dataset if no route was specifically labeled available
            if not candidate_shelter_ids and shelters:
                candidate_shelter_ids = [s.shelter_id for s in shelters]

            assigned_for_zone = False

            for shlt_id in candidate_shelter_ids:
                avail_cap = remaining_capacity.get(shlt_id, 0)
                if avail_cap <= 0:
                    continue

                allocated_pop = min(unassigned, avail_cap)
                remaining_capacity[shlt_id] -= allocated_pop
                unassigned -= allocated_pop

                init_cap = max(1, initial_capacity.get(shlt_id, 1))
                used_so_far = initial_capacity[shlt_id] - remaining_capacity[shlt_id]
                util_ratio = round(min(1.0, used_so_far / init_cap), 4)

                allocations.append(
                    ShelterAllocation(
                        shelter_id=shlt_id,
                        zone_id=zone.zone_id,
                        assigned_population=allocated_pop,
                        shelter_available_capacity=initial_capacity.get(shlt_id, 0),
                        utilization_ratio=util_ratio,
                        unassigned_overflow=unassigned,
                        calculation_ref=engine_run_id,
                    )
                )
                assigned_for_zone = True

                if unassigned == 0:
                    break

            # If shelter capacity was exhausted and no assignment could be made
            if not assigned_for_zone:
                fallback_shlt = shelters[0].shelter_id if shelters else "SHLT-NONE"
                allocations.append(
                    ShelterAllocation(
                        shelter_id=fallback_shlt,
                        zone_id=zone.zone_id,
                        assigned_population=0,
                        shelter_available_capacity=initial_capacity.get(fallback_shlt, 0),
                        utilization_ratio=1.0,
                        unassigned_overflow=zone.total_population,
                        calculation_ref=engine_run_id,
                    )
                )

        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.SHELTER_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )

        return allocations, receipt
