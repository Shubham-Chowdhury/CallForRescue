"""Tests for INT-104 DeterministicCoordinator and INT-105 LLMProviderPort."""

from __future__ import annotations

import pytest
from app.chief import (
    CoordinatorError,
    CoordinatorTask,
    DeterministicCoordinator,
    ExecutionState,
)
from app.providers import (
    DeterministicMockLLMProvider,
    GeminiLLMProvider,
    LLMProviderPort,
)
from pydantic import BaseModel
from tts_contracts import AgentRoleId


class _BriefingDraft(BaseModel):
    summary: str
    language: str


def test_coordinator_parallel_execution_dedup_retries_and_mandatory_safety() -> None:
    coord = DeterministicCoordinator(max_workers=2)
    attempts = {"t1": 0}

    def _flaky_task(_ctx: dict) -> str:
        attempts["t1"] += 1
        if attempts["t1"] == 1:
            raise RuntimeError("transient error")
        return "ok-t1"

    tasks = [
        CoordinatorTask(
            task_id="t1",
            agent_id=AgentRoleId.EXPOSURE_ASSESSOR,
            handler=_flaky_task,
            max_retries=1,
        ),
        CoordinatorTask(
            task_id="t2",
            agent_id=AgentRoleId.ROUTE_STRATEGIST,
            handler=lambda _ctx: "ok-t2",
        ),
        CoordinatorTask(
            task_id="t3",
            agent_id=AgentRoleId.OPERATIONS_PLANNER,
            handler=lambda ctx: f"{ctx['t1']}+{ctx['t2']}",
            depends_on=("t1", "t2"),
        ),
    ]
    safety_task = CoordinatorTask(
        task_id="safety",
        agent_id=AgentRoleId.SAFETY_VERIFIER,
        handler=lambda _ctx: True,
        is_mandatory_safety=True,
    )

    record = coord.execute_plan("evt-key-001", tasks, safety_task)
    assert record.state == ExecutionState.COMPLETED
    assert record.results["t3"] == "ok-t1+ok-t2"
    assert any(e.event_type == "safety.verified" for e in record.events)
    assert record.events[-1].format_sse().startswith("id: ")

    # Deduplication rejects identical event_key
    with pytest.raises(CoordinatorError):
        coord.execute_plan("evt-key-001", tasks, safety_task)


def test_coordinator_fails_closed_when_safety_raises() -> None:
    coord = DeterministicCoordinator()
    tasks = [
        CoordinatorTask(
            task_id="t1",
            agent_id=AgentRoleId.EXPOSURE_ASSESSOR,
            handler=lambda _ctx: "ok",
        )
    ]
    failing_safety = CoordinatorTask(
        task_id="safety",
        agent_id=AgentRoleId.SAFETY_VERIFIER,
        handler=lambda _ctx: (_ for _ in ()).throw(RuntimeError("safety db down")),
        is_mandatory_safety=True,
    )
    record = coord.execute_plan("evt-key-002", tasks, failing_safety)
    assert record.state == ExecutionState.SAFETY_BLOCKED


def test_llm_provider_protocols_and_mock() -> None:
    canned = _BriefingDraft(summary="Draft grounded in ENG-03.", language="en")
    mock = DeterministicMockLLMProvider({ _BriefingDraft: canned })
    gemini = GeminiLLMProvider()
    assert isinstance(mock, LLMProviderPort)
    assert isinstance(gemini, LLMProviderPort)
    out = mock.generate_structured("Summarize", _BriefingDraft)
    assert out.summary == "Draft grounded in ENG-03."
