"""Five Intelligence Divisions contract owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import AgentRoleId, DivisionAssessment, DivisionId

FIVE_DIVISIONS: dict[DivisionId, tuple[str, AgentRoleId]] = {
    DivisionId.DIV_01: ("Environmental Intelligence", AgentRoleId.EXPOSURE_ASSESSOR),
    DivisionId.DIV_02: ("Human Evacuation", AgentRoleId.SHELTER_ALLOCATOR),
    DivisionId.DIV_03: ("Livestock and Resources", AgentRoleId.OPERATIONS_PLANNER),
    DivisionId.DIV_04: ("Communication and Accessibility", AgentRoleId.PUBLIC_BRIEFING_LIAISON),
    DivisionId.DIV_05: ("Independent Safety and Verification", AgentRoleId.SAFETY_VERIFIER),
}


@runtime_checkable
class IntelligenceDivisionPort(Protocol):
    """Interface implemented by each of the five intelligence divisions."""

    division_id: DivisionId
    lead_agent: AgentRoleId

    def assess(self, context: dict) -> DivisionAssessment:
        """Execute division assessment grounded in deterministic tool receipts."""
