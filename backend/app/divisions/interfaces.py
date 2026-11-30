"""Five Intelligence Divisions contract owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import AgentRoleId, DivisionAssessment, DivisionId

FIVE_DIVISIONS: dict[DivisionId, tuple[str, AgentRoleId]] = {
    DivisionId.DIV_01: ("Hazard & Prediction Division", AgentRoleId.HAZARD_ANALYST),
    DivisionId.DIV_02: ("Exposure & Vulnerability Division", AgentRoleId.EXPOSURE_ASSESSOR),
    DivisionId.DIV_03: ("Routing & Accessibility Division", AgentRoleId.ROUTE_STRATEGIST),
    DivisionId.DIV_04: ("Shelter & Resource Logistics Division", AgentRoleId.SHELTER_ALLOCATOR),
    DivisionId.DIV_05: ("Operations & Command Synthesis Division", AgentRoleId.OPERATIONS_PLANNER),
}


@runtime_checkable
class IntelligenceDivisionPort(Protocol):
    """Interface implemented by each of the five intelligence divisions."""

    division_id: DivisionId
    lead_agent: AgentRoleId

    def assess(self, context: dict) -> DivisionAssessment:
        """Execute division assessment grounded in deterministic tool receipts."""
