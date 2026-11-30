"""CHIEF, Five Intelligence Divisions, and Eight Core Agent Role schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from .common import AgentRoleId, DivisionId, StrictContractModel


class DivisionAssessment(StrictContractModel):
    """Structured intelligence synthesis emitted by one of DIV-01..DIV-05."""

    division_id: DivisionId
    lead_agent: AgentRoleId
    summary: str = Field(..., min_length=10)
    referenced_calculation_ids: list[str] = Field(..., min_length=1)
    warnings: list[str] = Field(default_factory=list)
    completed_at: datetime


class AgentExecutionTraceEntry(StrictContractModel):
    """Audit entry recording an individual agent step within CHIEF orchestration."""

    agent_id: AgentRoleId
    scope: DivisionId | Literal["CHIEF", "INDEPENDENT_GATE", "BRIEFING_APPROVAL"]
    action: str = Field(..., min_length=5)
    tool_invocations: list[str] = Field(default_factory=list)
    timestamp: datetime


class EvacuationWave(StrictContractModel):
    """Ordered evacuation phase synthesized by DIV-05 from deterministic outputs."""

    wave_number: int = Field(..., ge=1)
    zone_ids: list[str] = Field(..., min_length=1)
    staging_start_offset_minutes: float = Field(..., ge=0.0)
    target_shelter_ids: list[str] = Field(..., min_length=1)
    instruction_summary: str = Field(..., min_length=10)
    calculation_refs: list[str] = Field(..., min_length=1)
