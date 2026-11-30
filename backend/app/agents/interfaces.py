"""Eight Core Agent Roles contract owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import AgentExecutionTraceEntry, AgentRoleId

EIGHT_AGENT_ROLES: dict[AgentRoleId, str] = {
    AgentRoleId.CHIEF_COORDINATOR: "chief",
    AgentRoleId.HAZARD_ANALYST: "coordinator",
    AgentRoleId.EXPOSURE_ASSESSOR: "sensing_agent",
    AgentRoleId.ROUTE_STRATEGIST: "forecast_agent",
    AgentRoleId.SHELTER_ALLOCATOR: "evacuation_planner",
    AgentRoleId.OPERATIONS_PLANNER: "livestock_agent",
    AgentRoleId.SAFETY_VERIFIER: "safety_critic",
    AgentRoleId.PUBLIC_BRIEFING_LIAISON: "communication_agent",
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
