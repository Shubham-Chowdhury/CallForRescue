"""Deterministic Coordinator Execution Engine & State Machine (INT-104, AGT-02).

Provides event deduplication, dependency-aware parallel task scheduling, bounded
retries, timeouts, cancellation, audit logging, SSE event emission, and mandatory
independent safety-gate enforcement regardless of CHIEF's generated plan.
"""

from __future__ import annotations

import copy
import json
import threading
import uuid
from collections.abc import Callable, Mapping
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import Enum
from types import MappingProxyType
from typing import Any

from pydantic import Field
from tts_contracts import AgentRoleId, StrictContractModel


class ExecutionState(str, Enum):
    """Authoritative Coordinator workflow state machine."""

    PENDING = "PENDING"
    RUNNING = "RUNNING"
    SAFETY_PENDING = "SAFETY_PENDING"
    COMPLETED = "COMPLETED"
    SAFETY_BLOCKED = "SAFETY_BLOCKED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class ExecutionEvent(StrictContractModel):
    """SSE-compatible live execution event."""

    event_id: str
    execution_id: str
    event_type: str
    state: ExecutionState
    task_id: str | None = None
    agent_id: AgentRoleId | None = None
    timestamp: datetime
    payload: dict[str, Any] = Field(default_factory=dict)

    def format_sse(self) -> str:
        """Render as standard Server-Sent Events frame."""
        data = json.dumps(self.model_dump(mode="json"), sort_keys=True)
        return f"id: {self.event_id}\nevent: {self.event_type}\ndata: {data}\n\n"


@dataclass(frozen=True)
class CoordinatorTask:
    """Scheduled unit of work managed by the DeterministicCoordinator."""

    task_id: str
    agent_id: AgentRoleId
    handler: Callable[[Mapping[str, Any]], Any]
    depends_on: tuple[str, ...] = ()
    max_retries: int = 1
    timeout_seconds: float = 5.0
    is_mandatory_safety: bool = False


@dataclass
class ExecutionRecord:
    """Audit record for a single Coordinator execution."""

    execution_id: str
    event_key: str
    state: ExecutionState = ExecutionState.PENDING
    results: dict[str, Any] = field(default_factory=dict)
    errors: dict[str, str] = field(default_factory=dict)
    events: list[ExecutionEvent] = field(default_factory=list)
    started_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    completed_at: datetime | None = None


class CoordinatorError(Exception):
    """Raised on invalid Coordinator scheduling or missing mandatory safety gate."""


class DeterministicCoordinator:
    """Deterministic execution layer for CHIEF and the five intelligence divisions."""

    def __init__(self, max_workers: int = 4) -> None:
        self._max_workers = max_workers
        self._seen_event_keys: dict[str, str] = {}
        self._cancelled_executions: set[str] = set()
        self._lock = threading.Lock()

    def cancel(self, execution_id: str) -> None:
        """Request cooperative cancellation of an active execution."""
        with self._lock:
            self._cancelled_executions.add(execution_id)

    def _emit(
        self,
        record: ExecutionRecord,
        event_type: str,
        task_id: str | None = None,
        agent_id: AgentRoleId | None = None,
        payload: dict[str, Any] | None = None,
    ) -> None:
        event = ExecutionEvent(
            event_id=f"evt-{uuid.uuid4().hex[:10]}",
            execution_id=record.execution_id,
            event_type=event_type,
            state=record.state,
            task_id=task_id,
            agent_id=agent_id,
            timestamp=datetime.now(UTC),
            payload=payload or {},
        )
        record.events.append(event)

    def execute_plan(
        self,
        event_key: str,
        tasks: list[CoordinatorTask],
        mandatory_safety_task: CoordinatorTask,
    ) -> ExecutionRecord:
        """Execute tasks with dependency resolution, parallel workers, retries, and mandatory safety."""
        with self._lock:
            if event_key in self._seen_event_keys:
                raise CoordinatorError(f"Duplicate event_key '{event_key}' rejected by deduplicator.")
            execution_id = f"exec-{uuid.uuid4().hex[:12]}"
            self._seen_event_keys[event_key] = execution_id

        record = ExecutionRecord(
            execution_id=execution_id,
            event_key=event_key,
            state=ExecutionState.RUNNING,
        )
        self._emit(record, "execution.started", payload={"event_key": event_key})

        task_map: dict[str, CoordinatorTask] = {t.task_id: t for t in tasks}
        if len(task_map) != len(tasks):
            raise CoordinatorError("Duplicate task_id in execution plan.")
        for t in tasks:
            for dep in t.depends_on:
                if dep not in task_map:
                    raise CoordinatorError(f"Task '{t.task_id}' depends on unknown task '{dep}'.")

        pending = set(task_map.keys())
        completed: set[str] = set()

        with ThreadPoolExecutor(max_workers=self._max_workers) as pool:
            while pending:
                with self._lock:
                    if execution_id in self._cancelled_executions:
                        record.state = ExecutionState.CANCELLED
                        record.completed_at = datetime.now(UTC)
                        self._emit(record, "execution.cancelled")
                        return record

                ready = [
                    task_map[tid]
                    for tid in sorted(pending)
                    if all(dep in completed for dep in task_map[tid].depends_on)
                ]
                if not ready:
                    record.state = ExecutionState.FAILED
                    record.errors["scheduler"] = "Cyclic or unresolvable task dependency."
                    record.completed_at = datetime.now(UTC)
                    self._emit(record, "execution.failed", payload=record.errors)
                    return record

                futures = {
                    pool.submit(
                        self._run_with_retries,
                        t,
                        MappingProxyType(copy.deepcopy(record.results)),
                    ): t
                    for t in ready
                }
                for future, task in futures.items():
                    pending.remove(task.task_id)
                    try:
                        result = future.result(timeout=task.timeout_seconds * (task.max_retries + 1) + 0.5)
                        with self._lock:
                            if execution_id in self._cancelled_executions:
                                record.state = ExecutionState.CANCELLED
                                record.completed_at = datetime.now(UTC)
                                self._emit(record, "execution.cancelled")
                                return record
                        record.results[task.task_id] = result
                        completed.add(task.task_id)
                        self._emit(
                            record,
                            "task.completed",
                            task_id=task.task_id,
                            agent_id=task.agent_id,
                        )
                    except Exception as exc:  # noqa: BLE001 — bounded retry captures worker error  # noqa: BLE001 — fail-closed safety gate  # noqa: BLE001 — record any worker failure cleanly
                        record.state = ExecutionState.FAILED
                        record.errors[task.task_id] = f"{type(exc).__name__}: {exc}"
                        record.completed_at = datetime.now(UTC)
                        self._emit(
                            record,
                            "execution.failed",
                            task_id=task.task_id,
                            agent_id=task.agent_id,
                            payload={"error": record.errors[task.task_id]},
                        )
                        return record

        # Independent mandatory safety task (cannot be omitted by CHIEF)
        record.state = ExecutionState.SAFETY_PENDING
        self._emit(record, "safety.started", task_id=mandatory_safety_task.task_id)
        try:
            safety_passed = bool(
                self._run_with_retries(mandatory_safety_task, dict(record.results))
            )
            record.results[mandatory_safety_task.task_id] = safety_passed
        except Exception as exc:  # noqa: BLE001 — fail-closed safety gate
            record.state = ExecutionState.SAFETY_BLOCKED
            record.errors[mandatory_safety_task.task_id] = f"Safety gate error (fail-closed): {exc}"
            record.completed_at = datetime.now(UTC)
            self._emit(record, "safety.verified", payload={"passed": False})
            return record

        record.state = ExecutionState.COMPLETED if safety_passed else ExecutionState.SAFETY_BLOCKED
        record.completed_at = datetime.now(UTC)
        self._emit(
            record,
            "safety.verified",
            task_id=mandatory_safety_task.task_id,
            agent_id=AgentRoleId.SAFETY_VERIFIER,
            payload={"passed": safety_passed},
        )
        self._emit(record, "execution.completed", payload={"state": record.state.value})
        return record

    def _run_with_retries(self, task: CoordinatorTask, context: Mapping[str, Any]) -> Any:
        last_exc: Exception | None = None
        for _attempt in range(task.max_retries + 1):
            executor = ThreadPoolExecutor(max_workers=1)
            future = executor.submit(task.handler, context)
            try:
                res = future.result(timeout=task.timeout_seconds)
                executor.shutdown(wait=True)
                return res
            except FuturesTimeoutError as exc:
                future.cancel()
                executor.shutdown(wait=False, cancel_futures=True)
                last_exc = TimeoutError(
                    f"Task '{task.task_id}' timed out after {task.timeout_seconds}s"
                )
                last_exc.__cause__ = exc
            except Exception as exc:  # noqa: BLE001 — bounded retry captures worker error  # noqa: BLE001 — fail-closed safety gate
                executor.shutdown(wait=False, cancel_futures=True)
                last_exc = exc
        assert last_exc is not None
        raise last_exc
