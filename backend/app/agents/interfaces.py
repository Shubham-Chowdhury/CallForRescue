"""Eight Core Agent Roles contract owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import AgentExecutionTraceEntry, AgentRoleId

EIGHT_AGENT_ROLES: dict[AgentRoleId, str] = {
    AgentRoleId.CHIEF_COORDINATOR: "chief_coordinator",
    AgentRoleId.HAZARD_ANALYST: "hazard_analyst",
    AgentRoleId.EXPOSURE_ASSESSOR: "exposure_assessor",
    AgentRoleId.ROUTE_STRATEGIST: "route_strategist",
    AgentRoleId.SHELTER_ALLOCATOR: "shelter_allocator",
    AgentRoleId.OPERATIONS_PLANNER: "operations_planner",
    AgentRoleId.SAFETY_VERIFIER: "safety_verifier",
    AgentRoleId.PUBLIC_BRIEFING_LIAISON: "public_briefing_liaison",
}


@runtime_checkable
class AgentRolePort(Protocol):
    """Interface for role-scoped agents enforcing deterministic tool provenance."""

    role_id: AgentRoleId
    role_key: str

    def record_trace(
        self,
        action: str,
        tool_invocations: list[str] | None = None,
    ) -> AgentExecutionTraceEntry:
        """Emit an auditable agent execution trace entry."""
