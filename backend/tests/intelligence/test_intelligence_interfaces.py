"""Phase 00 structural tests for Intelligence divisions, roles, and safety rules."""

from __future__ import annotations

from app.agents import EIGHT_AGENT_ROLES
from app.divisions import FIVE_DIVISIONS
from app.safety import MANDATORY_SAFETY_RULES
from tts_contracts import AgentRoleId, DivisionId


def test_five_divisions_registered() -> None:
    assert len(FIVE_DIVISIONS) == 5
    assert set(FIVE_DIVISIONS.keys()) == set(DivisionId)


def test_eight_core_agent_roles_registered() -> None:
    assert len(EIGHT_AGENT_ROLES) == 8
    assert set(EIGHT_AGENT_ROLES.keys()) == set(AgentRoleId)


def test_mandatory_safety_rules_complete() -> None:
    assert MANDATORY_SAFETY_RULES == (
        "SAFE-01",
        "SAFE-02",
        "SAFE-03",
        "SAFE-04",
        "SAFE-05",
        "SAFE-06",
    )
