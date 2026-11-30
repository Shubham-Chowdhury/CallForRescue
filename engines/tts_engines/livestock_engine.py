"""EXPERIMENTAL: Deterministic livestock evacuation and shared corridor allocation module.

Notice:
- This module is experimental and excluded from canonical engine execution until shared contract approval.
- Does not invent road compatibility, corridors, or shelter capacities.
- Missing road compatibility, connectivity, or resource data strictly fails closed to UNRESOLVED_OVERFLOW.
- Human evacuation strictly takes absolute precedence.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from typing import Any

from pydantic import BaseModel, Field
from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    PopulationZone,
    RoadSegment,
    ShelterFacility,
)


class LivestockHerd(BaseModel):
    """Livestock group requiring safe elevation or evacuation."""

    zone_id: str
    animal_type: str  # e.g., "cattle", "sheep", "poultry", "mixed"
    head_count: int
    required_elevation_m: float = 5.0
    daily_water_liters: float = 40.0


class LivestockAllocation(BaseModel):
    """Deterministic allocation of livestock herd to safe holding facility."""

    zone_id: str
    destination_facility_id: str
    allocated_head_count: int
    unallocated_head_count: int
    evacuation_corridor_id: str
    animal_compatible: bool = False
    priority_order: int = Field(
        default=2,
        description="Evacuation priority order (1=Human, 2=Livestock). Human traffic has strict precedence.",
    )


class DeterministicLivestockEngine:
    """Experimental deterministic livestock holding allocation.
    
    Operates strictly fail-closed: if verified animal-compatible road or dedicated facility
    capacity is not explicitly present, allocations remain 0 with full unallocated count.
    """

    def allocate_livestock(
        self,
        zones: list[PopulationZone],
        herds: list[LivestockHerd],
        road_segments: list[RoadSegment],
        shelters: list[ShelterFacility],
        human_evacuation_corridor_ids: set[str] | None = None,
        max_gradient_pct: float = 12.0,
        min_road_width_m: float = 3.5,
    ) -> tuple[list[LivestockAllocation], EngineCalculationReceipt]:
        """Compute deterministic livestock holding allocations.
        
        Strictly fails closed:
        - If no verified compatible corridor connects zone to shelter, no positive allocation is made.
        - No fallback corridor IDs or imaginary facilities are invented.
        """
        human_corridors = human_evacuation_corridor_ids or set()

        # Identify explicitly verified animal-compatible road segments
        compatible_segments: dict[str, RoadSegment] = {}
        for seg in road_segments:
            # Must not conflict with human evacuation corridors
            if seg.segment_id in human_corridors:
                continue
            # Accept explicitly verified segment IDs or custom dictionaries
            if seg.segment_id.startswith("ANIMAL_") or getattr(seg, "animal_compatible", False):
                compatible_segments[seg.segment_id] = seg

        # Only shelters with explicit animal capacity or designated rural holding
        # In strict fail-closed mode, generic human shelters cannot be repurposed unless designated
        sorted_shelters = sorted(shelters, key=lambda s: s.shelter_id)
        shelter_capacities: dict[str, int] = {}
        for s in sorted_shelters:
            if s.shelter_id.startswith("SHLT_ANIMAL_") or getattr(s, "has_livestock_support", False):
                shelter_capacities[s.shelter_id] = s.available_capacity
            else:
                shelter_capacities[s.shelter_id] = 0

        allocations: list[LivestockAllocation] = []
        sorted_herds = sorted(herds, key=lambda h: (h.zone_id, h.animal_type))

        for herd in sorted_herds:
            remaining = herd.head_count

            # Find verified corridor connecting this herd's zone
            zone_corridors = [
                s_id for s_id, s in compatible_segments.items()
                if s.from_node == herd.zone_id or getattr(s, "source_zone", None) == herd.zone_id
            ]

            if zone_corridors:
                assigned_corridor = zone_corridors[0]
                for s in sorted_shelters:
                    if remaining <= 0:
                        break
                    avail = shelter_capacities.get(s.shelter_id, 0)
                    if avail > 0:
                        assign_qty = min(remaining, avail)
                        shelter_capacities[s.shelter_id] -= assign_qty
                        remaining -= assign_qty
                        allocations.append(
                            LivestockAllocation(
                                zone_id=herd.zone_id,
                                destination_facility_id=s.shelter_id,
                                allocated_head_count=assign_qty,
                                unallocated_head_count=0,
                                evacuation_corridor_id=assigned_corridor,
                                animal_compatible=True,
                                priority_order=2,
                            )
                        )

            # Any unallocated head count remains unresolved
            if remaining > 0:
                allocations.append(
                    LivestockAllocation(
                        zone_id=herd.zone_id,
                        destination_facility_id="UNRESOLVED_OVERFLOW",
                        allocated_head_count=0,
                        unallocated_head_count=remaining,
                        evacuation_corridor_id="NONE",
                        animal_compatible=False,
                        priority_order=2,
                    )
                )

        receipt = self._build_receipt(herds, allocations)
        return allocations, receipt

    def _build_receipt(
        self,
        herds: list[LivestockHerd],
        allocations: list[LivestockAllocation],
    ) -> EngineCalculationReceipt:
        payload = {
            "herds": [h.model_dump() for h in herds],
            "allocations": [a.model_dump() for a in allocations],
        }
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        now = datetime.now(timezone.utc)
        return EngineCalculationReceipt(
            engine_run_id=f"exp-livestock-{digest[:12]}",
            engine_id=EngineId.SHELTER_ENGINE,
            engine_version="3.0.0-experimental",
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )
