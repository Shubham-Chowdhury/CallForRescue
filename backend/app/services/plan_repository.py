"""Plan and official approval persistence ports and implementations (`dev/product`)."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from pathlib import Path
from threading import RLock
from typing import Protocol, runtime_checkable

from tts_contracts import EvacuationPlanResponse

from app.persistence import SqlAlchemyPersistenceStore, compute_plan_digest


@runtime_checkable
class PlanRepositoryPort(Protocol):
    """Persistence boundary for evacuation plans supporting atomic transitions."""

    def save_plan(self, plan: EvacuationPlanResponse) -> None:
        """Persist or overwrite a newly created plan."""

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse | None:
        """Retrieve a persisted plan by ID, or None if missing."""

    def atomic_update_plan(
        self,
        plan_id: str,
        updater: Callable[[EvacuationPlanResponse], EvacuationPlanResponse],
    ) -> EvacuationPlanResponse | None:
        """Atomically read, validate/transform, and persist a plan update."""


class InMemoryPlanRepository:
    """Thread-safe in-memory `PlanRepositoryPort` with atomic transition locking."""

    def __init__(self) -> None:
        self._plans: dict[str, EvacuationPlanResponse] = {}
        self._lock = RLock()

    def save_plan(self, plan: EvacuationPlanResponse) -> None:
        with self._lock:
            self._plans[plan.plan_id] = plan

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse | None:
        with self._lock:
            return self._plans.get(plan_id)

    def atomic_update_plan(
        self,
        plan_id: str,
        updater: Callable[[EvacuationPlanResponse], EvacuationPlanResponse],
    ) -> EvacuationPlanResponse | None:
        with self._lock:
            existing = self._plans.get(plan_id)
            if existing is None:
                return None
            updated = updater(existing)
            self._plans[plan_id] = updated
            return updated


class SqlitePlanRepository:
    """SQLite-backed `PlanRepositoryPort` using `BEGIN IMMEDIATE` atomic updates."""

    def __init__(self, db_path: Path) -> None:
        self._db_path = db_path
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._db_path, timeout=10.0, isolation_level=None)
        conn.execute("PRAGMA journal_mode=WAL;")
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS evacuation_plans (
                    plan_id TEXT PRIMARY KEY,
                    lifecycle_status TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )

    def save_plan(self, plan: EvacuationPlanResponse) -> None:
        payload = plan.model_dump_json()
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE;")
            try:
                conn.execute(
                    """
                    INSERT INTO evacuation_plans (plan_id, lifecycle_status, payload_json, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(plan_id) DO UPDATE SET
                        lifecycle_status = excluded.lifecycle_status,
                        payload_json = excluded.payload_json,
                        updated_at = excluded.updated_at
                    """,
                    (
                        plan.plan_id,
                        plan.lifecycle_status.value,
                        payload,
                        plan.created_at.isoformat(),
                    ),
                )
                conn.execute("COMMIT;")
            except Exception:
                conn.execute("ROLLBACK;")
                raise

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT payload_json FROM evacuation_plans WHERE plan_id = ?",
                (plan_id,),
            ).fetchone()
            if row is None:
                return None
            return EvacuationPlanResponse.model_validate_json(row[0])

    def atomic_update_plan(
        self,
        plan_id: str,
        updater: Callable[[EvacuationPlanResponse], EvacuationPlanResponse],
    ) -> EvacuationPlanResponse | None:
        with self._lock, self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE;")
            try:
                row = conn.execute(
                    "SELECT payload_json FROM evacuation_plans WHERE plan_id = ?",
                    (plan_id,),
                ).fetchone()
                if row is None:
                    conn.execute("ROLLBACK;")
                    return None
                existing = EvacuationPlanResponse.model_validate_json(row[0])
                updated = updater(existing)
                conn.execute(
                    """
                    UPDATE evacuation_plans
                    SET lifecycle_status = ?, payload_json = ?, updated_at = ?
                    WHERE plan_id = ?
                    """,
                    (
                        updated.lifecycle_status.value,
                        updated.model_dump_json(),
                        updated.created_at.isoformat(),
                        plan_id,
                    ),
                )
                conn.execute("COMMIT;")
                return updated
            except Exception:
                conn.execute("ROLLBACK;")
                raise


class SqlAlchemyPlanRepository:
    """Canonical SQLAlchemy-backed `PlanRepositoryPort` consolidating persistence."""

    def __init__(self, store: SqlAlchemyPersistenceStore) -> None:
        self._store = store
        self._lock = RLock()

    @property
    def store(self) -> SqlAlchemyPersistenceStore:
        return self._store

    def save_plan(self, plan: EvacuationPlanResponse) -> None:
        with self._lock:
            ws_version = self._store.get_active_world_state_version(plan.scenario_id)
            if ws_version is None:
                ws_version = self._store.create_world_state_snapshot(
                    plan.scenario_id, {"scenario_id": plan.scenario_id}
                )
            self._store.save_plan(
                plan,
                world_state_version=ws_version,
                execution_mode="chief_orchestrated",
                is_fixture_backed=False,
            )

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse | None:
        return self._store.get_plan(plan_id)

    def atomic_update_plan(
        self,
        plan_id: str,
        updater: Callable[[EvacuationPlanResponse], EvacuationPlanResponse],
    ) -> EvacuationPlanResponse | None:
        with self._lock:
            existing = self._store.get_plan(plan_id)
            if existing is None:
                return None
            updated = updater(existing)
            ws_version = self._store.get_active_world_state_version(updated.scenario_id) or 1
            self._store.save_plan(
                updated,
                world_state_version=ws_version,
                execution_mode="chief_orchestrated",
                is_fixture_backed=False,
            )
            compute_plan_digest(updated)
            return updated
