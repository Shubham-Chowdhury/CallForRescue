"""Tests for INT-104 DeterministicCoordinator and INT-105 LLMProviderPort."""

from __future__ import annotations

import sys
import types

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
    LLMProviderError,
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
    assert mock.is_live_provider is False
    assert gemini.is_live_provider is True
    out = mock.generate_structured("Summarize", _BriefingDraft)
    assert out.summary == "Draft grounded in ENG-03."


def test_coordinator_detects_dependency_cycle() -> None:
    coord = DeterministicCoordinator()
    tasks = [
        CoordinatorTask(
            task_id="a",
            agent_id=AgentRoleId.EXPOSURE_ASSESSOR,
            handler=lambda _ctx: "a",
            depends_on=("b",),
        ),
        CoordinatorTask(
            task_id="b",
            agent_id=AgentRoleId.ROUTE_STRATEGIST,
            handler=lambda _ctx: "b",
            depends_on=("a",),
        ),
    ]
    safety_task = CoordinatorTask(
        task_id="safety",
        agent_id=AgentRoleId.SAFETY_VERIFIER,
        handler=lambda _ctx: True,
        is_mandatory_safety=True,
    )
    record = coord.execute_plan("evt-cycle-001", tasks, safety_task)
    assert record.state == ExecutionState.FAILED
    assert "scheduler" in record.errors


def test_gemini_provider_unavailable_key_and_malformed_response(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    gemini_no_key = GeminiLLMProvider(api_key=None)
    with pytest.raises(LLMProviderError, match="GEMINI_API_KEY"):
        gemini_no_key.generate_structured("test", _BriefingDraft)

    # Simulate malformed JSON returned by google.genai
    fake_models = types.SimpleNamespace(
        generate_content=lambda **_kwargs: types.SimpleNamespace(text="{not-valid-json")
    )
    fake_genai_mod = types.SimpleNamespace(Client=lambda **_kwargs: types.SimpleNamespace(models=fake_models))
    fake_google_pkg = types.ModuleType("google")
    fake_google_pkg.genai = fake_genai_mod  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "google", fake_google_pkg)

    gemini_bad_json = GeminiLLMProvider(api_key="test-key")
    with pytest.raises(LLMProviderError, match="Gemini structured generation failed"):
        gemini_bad_json.generate_structured("test", _BriefingDraft)
