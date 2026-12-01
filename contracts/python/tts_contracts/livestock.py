"""Structured synthetic livestock planning evidence."""

from pydantic import Field

from .common import StrictContractModel


class LivestockMovement(StrictContractModel):
    """A complete herd movement or an explicitly unresolved group."""

    group_id: str
    zone_id: str
    animal_type: str
    head_count: int = Field(gt=0)
    facility_id: str | None = None
    segment_ids: list[str] = Field(default_factory=list)
    departure_minutes: float | None = None
    arrival_minutes: float | None = None
    unresolved_reason: str | None = None


class LivestockHoldingUse(StrictContractModel):
    """Dedicated holding capacity and one-day provision usage."""

    facility_id: str
    name: str
    head_capacity: int = Field(ge=0)
    assigned_heads: int = Field(ge=0)
    fodder_capacity_kg: int = Field(ge=0)
    fodder_used_kg: int = Field(ge=0)
    water_capacity_l: int = Field(ge=0)
    water_used_l: int = Field(ge=0)


class LivestockPlan(StrictContractModel):
    """Simulation-only animal allocations backed by a deterministic receipt."""

    movements: list[LivestockMovement] = Field(min_length=1)
    holding_facilities: list[LivestockHoldingUse] = Field(min_length=1)
    calculation_ref: str
