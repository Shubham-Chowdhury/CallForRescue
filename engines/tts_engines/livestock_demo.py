"""Deterministic livestock planning on explicitly surveyed synthetic corridors."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from math import ceil

from pydantic import Field
from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    HazardImpactResult,
    RoadSegment,
    RoadSegmentStatus,
    ScenarioDataset,
    StrictContractModel,
)
from tts_contracts.livestock import (
    LivestockHoldingUse,
    LivestockMovement,
    LivestockPlan,
)


class Herd(StrictContractModel):
    group_id: str
    zone_id: str
    animal_type: str
    head_count: int = Field(gt=0)
    ready_at_minutes: int = Field(ge=0)
    fodder_kg_per_head: int = Field(gt=0)
    water_l_per_head: int = Field(gt=0)


class HoldingFacility(StrictContractModel):
    facility_id: str
    name: str
    node_id: str
    head_capacity: int = Field(gt=0)
    fodder_capacity_kg: int = Field(gt=0)
    water_capacity_l: int = Field(gt=0)


class Corridor(StrictContractModel):
    zone_id: str
    facility_id: str
    segment_ids: list[str] = Field(min_length=1)


class LivestockInputs(StrictContractModel):
    herds: list[Herd] = Field(min_length=1)
    holding_facilities: list[HoldingFacility] = Field(min_length=1)
    corridors: list[Corridor] = Field(min_length=1)
    stock_transport_time_factor: float = Field(ge=1)


def _route_schedule(
    corridor: Corridor,
    start: int,
    destination: str,
    roads: dict[str, RoadSegment],
    occupied_until: dict[str, float],
    closures: dict[str, float],
    deadline: float,
    safety_buffer: float,
    time_factor: float,
) -> tuple[float, float] | None:
    node = corridor.zone_id
    time = float(start)
    departure = time
    for i, segment_id in enumerate(corridor.segment_ids):
        segment = roads.get(segment_id)
        if segment is None:
            return None
        if segment.from_node == node:
            node = segment.to_node
        elif segment.to_node == node and not segment.is_one_way:
            node = segment.from_node
        else:
            return None
        time = max(time, occupied_until.get(segment_id, 0))
        if i == 0:
            departure = time
        time += ceil(segment.base_travel_minutes * time_factor)
        if time + safety_buffer >= closures.get(segment_id, float("inf")):
            return None
    if node != destination or time + safety_buffer >= deadline:
        return None
    return departure, time


def plan_synthetic_livestock(
    inputs: LivestockInputs,
    dataset: ScenarioDataset,
    impacts: list[HazardImpactResult],
    blocked_segments: set[str],
    scheduled_closures: dict[str, float],
    human_clearance: dict[str, float],
    safety_buffer: float,
) -> tuple[LivestockPlan, EngineCalculationReceipt]:
    """Allocate whole herds and preserve human priority on every shared segment."""
    roads = {
        s.segment_id: s
        for s in dataset.road_segments
        if s.status == RoadSegmentStatus.OPEN and s.segment_id not in blocked_segments
    }
    closures = {
        s.segment_id: s.closure_time_minutes
        for s in roads.values()
        if s.closure_time_minutes is not None
    }
    for segment_id, time in scheduled_closures.items():
        closures[segment_id] = min(time, closures.get(segment_id, time))
    occupied_until = dict(human_clearance)
    deadlines = {item.zone_id: item.time_to_impact_minutes for item in impacts}
    facilities = {item.facility_id: item for item in inputs.holding_facilities}
    usage = {key: [0, 0, 0] for key in facilities}
    movements: list[LivestockMovement] = []

    for herd in sorted(
        inputs.herds, key=lambda item: (deadlines.get(item.zone_id, 0), item.group_id)
    ):
        eligible: list[tuple[float, float, str, tuple[str, ...]]] = []
        resource_limited = False
        fodder = herd.fodder_kg_per_head * herd.head_count
        water = herd.water_l_per_head * herd.head_count
        for path in inputs.corridors:
            facility = facilities.get(path.facility_id)
            if path.zone_id != herd.zone_id or facility is None:
                continue
            schedule = _route_schedule(
                path,
                herd.ready_at_minutes,
                facility.node_id,
                roads,
                occupied_until,
                closures,
                deadlines.get(herd.zone_id, 0),
                safety_buffer,
                inputs.stock_transport_time_factor,
            )
            if schedule is None:
                continue
            heads_used, fodder_used, water_used = usage[facility.facility_id]
            if (
                heads_used + herd.head_count > facility.head_capacity
                or fodder_used + fodder > facility.fodder_capacity_kg
                or water_used + water > facility.water_capacity_l
            ):
                resource_limited = True
                continue
            departure, arrival = schedule
            eligible.append(
                (arrival, departure, facility.facility_id, tuple(path.segment_ids))
            )

        if not eligible:
            reason = (
                "Holding, fodder or water capacity is insufficient."
                if resource_limited
                else "No compatible route clears human traffic and flood deadlines."
            )
            movements.append(
                LivestockMovement(
                    group_id=herd.group_id,
                    zone_id=herd.zone_id,
                    animal_type=herd.animal_type,
                    head_count=herd.head_count,
                    unresolved_reason=reason,
                )
            )
            continue
        arrival, departure, facility_id, segments = min(eligible)
        used = usage[facility_id]
        usage[facility_id] = [
            used[0] + herd.head_count,
            used[1] + fodder,
            used[2] + water,
        ]
        # Reserve the whole selected route through arrival before planning another herd.
        occupied_until.update(dict.fromkeys(segments, arrival))
        movements.append(
            LivestockMovement(
                group_id=herd.group_id,
                zone_id=herd.zone_id,
                animal_type=herd.animal_type,
                head_count=herd.head_count,
                facility_id=facility_id,
                segment_ids=list(segments),
                departure_minutes=departure,
                arrival_minutes=arrival,
            )
        )

    holdings = [
        LivestockHoldingUse(
            **facility.model_dump(exclude={"node_id"}),
            assigned_heads=usage[key][0],
            fodder_used_kg=usage[key][1],
            water_used_l=usage[key][2],
        )
        for key, facility in sorted(facilities.items())
    ]
    payload = {
        "inputs": inputs.model_dump(mode="json"),
        "deadlines": deadlines,
        "closures": closures,
        "roads": [r.model_dump(mode="json") for r in roads.values()],
        "human_clearance": human_clearance,
        "safety_buffer": safety_buffer,
    }
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
    receipt = EngineCalculationReceipt(
        engine_run_id=f"eng-04-livestock-{digest[:12]}",
        engine_id=EngineId.SHELTER_ENGINE,
        engine_version="3.0.0-livestock-simulation",
        input_digest=digest,
        computed_at=datetime.now(UTC),
        deterministic=True,
    )
    return LivestockPlan(
        movements=movements,
        holding_facilities=holdings,
        calculation_ref=receipt.engine_run_id,
    ), receipt
