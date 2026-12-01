"""Transactional SQLAlchemy persistence & atomic approval enforcement (INT-106)."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from threading import RLock
from typing import TYPE_CHECKING, Any, Literal

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker
from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    ApprovalDecision,
    EvacuationPlanResponse,
    HazardFeedSnapshot,
    OfficialApprovalRecord,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    PlanLifecycleStatus,
    ScenarioDataset,
    ScenarioMetadata,
)

if TYPE_CHECKING:
    from app.chief.coordinator import ExecutionRecord

from .database import transactional_session
from .models import (
    AgentExecutionRecord,
    ApprovalAuditRecord,
    CalculationReceiptRecord,
    CommunicationDispatchRecord,
    EvacuationPlanRecord,
    FieldReportRecord,
    OperationalEventRecord,
    ScenarioRecord,
    WorldStateSnapshotRecord,
)
from .security import AuthenticatedPrincipal


class PersistenceConflictError(Exception):
    """Raised on safety block, stale version, expiry, digest mismatch, or race."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def compute_plan_digest(plan: EvacuationPlanResponse) -> str:
    """Compute canonical SHA-256 digest over core plan contents (excluding mutable approval)."""
    payload = plan.model_dump(mode="json", exclude={"official_approval", "lifecycle_status"})
    if plan.livestock_plan is None:
        payload.pop("livestock_plan", None)
    encoded = json.dumps(payload, sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


class SqlAlchemyPersistenceStore:
    """Transactional SQLite/SQLAlchemy store for snapshots, plans, receipts, and approvals."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._factory = session_factory
        self._lock = RLock()

    def create_world_state_snapshot(
        self,
        scenario_id: str,
        state_payload: dict[str, object],
        invalidate_existing: bool = True,
    ) -> int:
        """Create a new active world-state snapshot version, deactivating prior versions
        and invalidating prior non-finalized plans for this scenario when requested.
        """
        digest = hashlib.sha256(
            json.dumps(state_payload, sort_keys=True, default=str).encode("utf-8")
        ).hexdigest()
        now = datetime.now(UTC)
        with self._lock, transactional_session(self._factory) as session:
            session.execute(
                update(WorldStateSnapshotRecord)
                .where(WorldStateSnapshotRecord.scenario_id == scenario_id)
                .values(is_active=False)
            )
            snap = WorldStateSnapshotRecord(
                scenario_id=scenario_id,
                snapshot_digest=digest,
                is_active=True,
                state_json=json.dumps(state_payload, sort_keys=True, default=str),
            )
            session.add(snap)
            session.flush()
            session.add(
                OperationalEventRecord(
                    event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                    scenario_id=scenario_id,
                    event_type="world_state.advanced",
                    actor_id=str(state_payload.get("updated_by") or "system"),
                    payload_json=json.dumps(
                        {"world_state_version": snap.version, **state_payload},
                        sort_keys=True,
                        default=str,
                    ),
                    created_at=now,
                )
            )
            if invalidate_existing:
                prior_rows = session.execute(
                    select(EvacuationPlanRecord).where(
                        EvacuationPlanRecord.scenario_id == scenario_id
                    )
                ).scalars().all()
                for row in prior_rows:
                    plan = EvacuationPlanResponse.model_validate_json(row.plan_json)
                    if (
                        plan.world_state_version < snap.version
                        and plan.invalidated_at is None
                        and plan.lifecycle_status != PlanLifecycleStatus.REJECTED_BY_OFFICIAL
                    ):
                        # Invalidate both unapproved and previously approved plans when world state
                        # changes, while preserving official_approval & ApprovalAuditRecord history.
                        invalidated = plan.model_copy(update={"invalidated_at": now})
                        row.plan_json = invalidated.model_dump_json()
                        session.execute(
                            update(CommunicationDispatchRecord)
                            .where(
                                CommunicationDispatchRecord.plan_id == plan.plan_id,
                                CommunicationDispatchRecord.transport_status.in_(
                                    ["QUEUED", "DISPATCHING", "RINGING", "SUBMISSION_UNKNOWN", "PROVIDER_ACCEPTED"]
                                ),
                            )
                            .values(transport_status="CANCELLED", updated_at=now)
                        )
                        session.add(
                            OperationalEventRecord(
                                event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                                scenario_id=scenario_id,
                                event_type="plan.invalidated",
                                actor_id=str(state_payload.get("updated_by") or "system"),
                                plan_id=plan.plan_id,
                                execution_id=plan.execution_id,
                                payload_json=json.dumps(
                                    {
                                        "plan_id": plan.plan_id,
                                        "prior_world_state_version": plan.world_state_version,
                                        "new_world_state_version": snap.version,
                                    },
                                    sort_keys=True,
                                ),
                                created_at=now,
                            )
                        )
            return snap.version

    def get_active_world_state_digest(self, scenario_id: str) -> str | None:
        """Return latest active snapshot_digest for scenario_id."""
        with transactional_session(self._factory) as session:
            return session.execute(
                select(WorldStateSnapshotRecord.snapshot_digest)
                .where(
                    WorldStateSnapshotRecord.scenario_id == scenario_id,
                    WorldStateSnapshotRecord.is_active.is_(True),
                )
                .order_by(WorldStateSnapshotRecord.version.desc())
                .limit(1)
            ).scalar_one_or_none()

    def get_active_world_state_version(self, scenario_id: str) -> int | None:
        """Return latest active world_state_version for scenario_id."""
        with transactional_session(self._factory) as session:
            row = session.execute(
                select(WorldStateSnapshotRecord.version)
                .where(
                    WorldStateSnapshotRecord.scenario_id == scenario_id,
                    WorldStateSnapshotRecord.is_active.is_(True),
                )
                .order_by(WorldStateSnapshotRecord.version.desc())
                .limit(1)
            ).scalar_one_or_none()
            return int(row) if row is not None else None

    def get_active_world_state_payload(self, scenario_id: str) -> dict[str, Any] | None:
        """Return parsed state_json for the latest active world-state snapshot."""
        with transactional_session(self._factory) as session:
            raw = session.execute(
                select(WorldStateSnapshotRecord.state_json)
                .where(
                    WorldStateSnapshotRecord.scenario_id == scenario_id,
                    WorldStateSnapshotRecord.is_active.is_(True),
                )
                .order_by(WorldStateSnapshotRecord.version.desc())
                .limit(1)
            ).scalar_one_or_none()
            if not raw:
                return None
            return dict(json.loads(raw))

    def save_execution_record(self, record: ExecutionRecord, execution_mode: str) -> None:
        """Persist Coordinator execution record and SSE events."""
        with self._lock, transactional_session(self._factory) as session:
            row = AgentExecutionRecord(
                execution_id=record.execution_id,
                event_key=record.event_key,
                state=record.state.value,
                execution_mode=execution_mode,
                events_json=json.dumps([e.model_dump(mode="json") for e in record.events]),
                errors_json=json.dumps(record.errors),
                started_at=record.started_at,
                completed_at=record.completed_at,
            )
            session.merge(row)

    def save_plan(
        self,
        plan: EvacuationPlanResponse,
        world_state_version: int,
        execution_mode: str,
        ttl_minutes: int = 30,
        is_fixture_backed: bool = False,
        expires_at: datetime | None = None,
    ) -> str:
        """Persist evacuation plan, calculation receipts, and return plan_digest."""
        digest = compute_plan_digest(plan)
        expiry = expires_at or (datetime.now(UTC) + timedelta(minutes=ttl_minutes))
        with self._lock, transactional_session(self._factory) as session:
            plan_row = EvacuationPlanRecord(
                plan_id=plan.plan_id,
                scenario_id=plan.scenario_id,
                lifecycle_status=plan.lifecycle_status.value,
                world_state_version=world_state_version,
                plan_digest=digest,
                execution_mode=execution_mode,
                is_fixture_backed=is_fixture_backed,
                is_simulated=plan.is_simulated,
                expires_at=expiry,
                plan_json=plan.model_dump_json(),
            )
            session.merge(plan_row)
            for receipt in plan.engine_receipts:
                session.merge(
                    CalculationReceiptRecord(
                        engine_run_id=receipt.engine_run_id,
                        plan_id=plan.plan_id,
                        engine_id=receipt.engine_id.value,
                        engine_version=receipt.engine_version,
                        input_digest=receipt.input_digest,
                        computed_at=receipt.computed_at,
                    )
                )
        return digest

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse | None:
        """Load persisted EvacuationPlanResponse by plan_id."""
        with transactional_session(self._factory) as session:
            row = session.get(EvacuationPlanRecord, plan_id)
            if row is None:
                return None
            return EvacuationPlanResponse.model_validate_json(row.plan_json)

    def approve_plan_atomically(
        self,
        plan_id: str,
        principal: AuthenticatedPrincipal,
        request: OfficialApprovalRequest,
        expected_plan_digest: str | None = None,
        expected_world_state_version: int | None = None,
        expected_plan_revision: int | None = None,
    ) -> OfficialApprovalResponse:
        """Atomically verify safety, freshness, identity, and apply official decision."""
        now = datetime.now(UTC)
        with self._lock, transactional_session(self._factory) as session:
            row = session.get(EvacuationPlanRecord, plan_id)
            if row is None:
                raise PersistenceConflictError("PLAN_NOT_FOUND", f"Plan '{plan_id}' not found.")

            plan = EvacuationPlanResponse.model_validate_json(row.plan_json)

            # 1. Non-overridable safety gate check
            if (
                plan.lifecycle_status == PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
                or not plan.safety_verification.passed
            ):
                raise PersistenceConflictError(
                    "SAFETY_GATE_BLOCKED",
                    f"Plan '{plan_id}' failed independent safety verification and cannot be approved.",
                )

            # 2. Prevent double/concurrent approval
            if plan.lifecycle_status != PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL:
                raise PersistenceConflictError(
                    "PLAN_ALREADY_FINALIZED",
                    f"Plan '{plan_id}' is in status '{plan.lifecycle_status.value}' and cannot be modified.",
                )

            # 2b. Reject invalidated plans
            if plan.invalidated_at is not None:
                raise PersistenceConflictError(
                    "PLAN_INVALIDATED",
                    f"Plan '{plan_id}' was invalidated at {plan.invalidated_at.isoformat()} due to world-state changes.",
                )

            # 3. Freshness / expiry check
            if _ensure_utc(row.expires_at) <= now:
                raise PersistenceConflictError(
                    "PLAN_EXPIRED",
                    f"Plan '{plan_id}' expired at {row.expires_at.isoformat()} and requires re-evaluation.",
                )

            # 4. World-state version freshness check (mandatory exact match)
            active_version = session.execute(
                select(WorldStateSnapshotRecord.version)
                .where(
                    WorldStateSnapshotRecord.scenario_id == row.scenario_id,
                    WorldStateSnapshotRecord.is_active.is_(True),
                )
                .order_by(WorldStateSnapshotRecord.version.desc())
                .limit(1)
            ).scalar_one_or_none()
            if active_version is None:
                raise PersistenceConflictError(
                    "MISSING_WORLD_STATE",
                    f"No active world-state snapshot exists for scenario '{row.scenario_id}'.",
                )
            if int(active_version) != row.world_state_version:
                raise PersistenceConflictError(
                    "STALE_WORLD_STATE",
                    f"Plan '{plan_id}' was built on world_state_version={row.world_state_version}, "
                    f"but active version is {active_version}.",
                )
            req_ws_ver = (
                expected_world_state_version
                if expected_world_state_version is not None
                else request.expected_world_state_version
            )
            if req_ws_ver is None or req_ws_ver != row.world_state_version:
                raise PersistenceConflictError(
                    "WORLD_STATE_VERSION_MISMATCH",
                    f"Exact expected_world_state_version ({row.world_state_version}) is required, got {req_ws_ver}.",
                )

            # 4b. Plan revision check (mandatory exact match)
            req_rev = (
                expected_plan_revision
                if expected_plan_revision is not None
                else request.expected_plan_revision
            )
            if req_rev is None or req_rev != plan.plan_revision:
                raise PersistenceConflictError(
                    "PLAN_REVISION_MISMATCH",
                    f"Exact expected_plan_revision ({plan.plan_revision}) is required, got {req_rev}.",
                )

            # 5. Digest verification (mandatory exact match)
            if not expected_plan_digest or expected_plan_digest.strip() != row.plan_digest:
                raise PersistenceConflictError(
                    "PLAN_DIGEST_MISMATCH",
                    "Exact expected_plan_digest matching validated plan is required.",
                )

            # 6. Derive authoritative identity strictly from server-authenticated principal
            new_status = (
                PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
                if request.decision == ApprovalDecision.APPROVE
                else PlanLifecycleStatus.REJECTED_BY_OFFICIAL
            )
            approval_record = OfficialApprovalRecord(
                approval_id=f"APR-{uuid.uuid4().hex[:10]}",
                plan_id=plan_id,
                official_id=principal.official_id,
                official_name=principal.official_name,
                official_role=principal.official_role,
                decision=request.decision,
                rationale=request.rationale,
                acknowledges_simulation_prototype=True,
                decided_at=now,
                plan_digest=row.plan_digest,
            )
            updated_plan = plan.model_copy(
                update={
                    "lifecycle_status": new_status,
                    "official_approval": approval_record,
                }
            )

            row.lifecycle_status = new_status.value
            row.plan_json = updated_plan.model_dump_json()
            session.add(
                ApprovalAuditRecord(
                    approval_id=approval_record.approval_id,
                    plan_id=plan_id,
                    official_id=principal.official_id,
                    official_name=principal.official_name,
                    official_role=principal.official_role,
                    decision=request.decision.value,
                    rationale=request.rationale,
                    plan_digest=row.plan_digest,
                    world_state_version=row.world_state_version,
                    decided_at=now,
                )
            )
            session.add(
                OperationalEventRecord(
                    event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                    scenario_id=plan.scenario_id,
                    event_type=(
                        "plan.approved"
                        if request.decision == ApprovalDecision.APPROVE
                        else "plan.rejected"
                    ),
                    actor_id=principal.official_id,
                    plan_id=plan_id,
                    execution_id=plan.execution_id,
                    payload_json=json.dumps(
                        {
                            "approval_id": approval_record.approval_id,
                            "decision": request.decision.value,
                            "world_state_version": row.world_state_version,
                            "plan_digest": row.plan_digest,
                        },
                        sort_keys=True,
                    ),
                    created_at=now,
                )
            )

            return OfficialApprovalResponse(
                plan_id=plan_id,
                lifecycle_status=new_status,
                is_simulated=updated_plan.is_simulated,
                simulation_notice=updated_plan.simulation_notice or CANONICAL_SIMULATION_NOTICE,
                approval_record=approval_record,
            )

    def append_operational_event(
        self,
        *,
        scenario_id: str,
        event_type: str,
        actor_id: str,
        payload: dict[str, Any] | None = None,
        plan_id: str | None = None,
        execution_id: str | None = None,
    ) -> dict[str, Any]:
        """Persist a monotonic operational event for replay and SSE streaming."""
        now = datetime.now(UTC)
        event_id = f"EVT-{uuid.uuid4().hex[:12].upper()}"
        with self._lock, transactional_session(self._factory) as session:
            rec = OperationalEventRecord(
                event_id=event_id,
                scenario_id=scenario_id,
                event_type=event_type,
                actor_id=actor_id,
                plan_id=plan_id,
                execution_id=execution_id,
                payload_json=json.dumps(payload or {}, sort_keys=True, default=str),
                created_at=now,
            )
            session.add(rec)
            session.flush()
            return self._operational_event_to_dict(rec)

    def list_operational_events(
        self,
        *,
        scenario_id: str | None = None,
        after_seq: int = 0,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        """List persisted operational events in monotonic sequence order."""
        with transactional_session(self._factory) as session:
            stmt = select(OperationalEventRecord).where(
                OperationalEventRecord.seq > after_seq
            )
            if scenario_id:
                stmt = stmt.where(OperationalEventRecord.scenario_id == scenario_id)
            rows = (
                session.execute(
                    stmt.order_by(OperationalEventRecord.seq.asc()).limit(limit)
                )
                .scalars()
                .all()
            )
            return [self._operational_event_to_dict(r) for r in rows]

    @staticmethod
    def _operational_event_to_dict(rec: OperationalEventRecord) -> dict[str, Any]:
        return {
            "seq": rec.seq,
            "event_id": rec.event_id,
            "scenario_id": rec.scenario_id,
            "event_type": rec.event_type,
            "actor_id": rec.actor_id,
            "plan_id": rec.plan_id,
            "execution_id": rec.execution_id,
            "stream_mode": "persisted_replay",
            "payload": json.loads(rec.payload_json) if rec.payload_json else {},
            "created_at": rec.created_at.isoformat(),
        }

    def submit_field_report(
        self,
        *,
        client_submission_id: str,
        scenario_id: str,
        report_type: Literal["ROAD_CLOSURE", "ASSISTANCE_REQUEST", "SHELTER_CHECKIN"],
        target_id: str,
        summary: str,
        submitted_by: str,
    ) -> tuple[dict[str, Any], bool]:
        """Idempotently persist a field operations report without mutating operational state."""
        now = datetime.now(UTC)
        with self._lock, transactional_session(self._factory) as session:
            existing = session.execute(
                select(FieldReportRecord).where(
                    FieldReportRecord.client_submission_id == client_submission_id
                )
            ).scalar_one_or_none()
            if existing is not None:
                return self._field_report_to_dict(existing), False

            rec = FieldReportRecord(
                report_id=f"RPT-{uuid.uuid4().hex[:10].upper()}",
                client_submission_id=client_submission_id,
                scenario_id=scenario_id,
                report_type=report_type,
                target_id=target_id,
                summary=summary,
                submitted_by=submitted_by,
                verification_status="PENDING_VERIFICATION",
                created_at=now,
            )
            session.add(rec)
            event_payload: dict[str, Any] = {
                "report_id": rec.report_id,
                "report_type": report_type,
                "verification_status": "PENDING_VERIFICATION",
            }
            if report_type == "ASSISTANCE_REQUEST":
                event_payload["redacted"] = True
            else:
                event_payload["target_id"] = target_id
            session.add(
                OperationalEventRecord(
                    event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                    scenario_id=scenario_id,
                    event_type="field_report.submitted",
                    actor_id="redacted-household" if report_type == "ASSISTANCE_REQUEST" else submitted_by,
                    payload_json=json.dumps(event_payload, sort_keys=True),
                    created_at=now,
                )
            )
            session.flush()
            return self._field_report_to_dict(rec), True

    def list_field_reports(
        self,
        *,
        scenario_id: str | None = None,
        report_type: str | None = None,
    ) -> list[dict[str, Any]]:
        """List persisted field reports ordered newest-first."""
        with transactional_session(self._factory) as session:
            stmt = select(FieldReportRecord)
            if scenario_id:
                stmt = stmt.where(FieldReportRecord.scenario_id == scenario_id)
            if report_type:
                stmt = stmt.where(FieldReportRecord.report_type == report_type)
            rows = (
                session.execute(stmt.order_by(FieldReportRecord.created_at.desc()))
                .scalars()
                .all()
            )
            return [self._field_report_to_dict(r) for r in rows]

    def verify_field_report(
        self,
        *,
        report_id: str,
        decision: Literal["VERIFIED", "REJECTED"],
        official_id: str,
        notes: str = "",
    ) -> dict[str, Any]:
        """Verify or reject a field report; only VERIFIED ROAD_CLOSURE updates world state."""
        now = datetime.now(UTC)
        scenario_to_advance: tuple[str, str] | None = None
        with self._lock, transactional_session(self._factory) as session:
            rec = session.execute(
                select(FieldReportRecord).where(FieldReportRecord.report_id == report_id)
            ).scalar_one_or_none()
            if rec is None:
                raise KeyError(f"Field report '{report_id}' not found.")
            if rec.verification_status != "PENDING_VERIFICATION":
                raise ValueError(
                    f"Field report '{report_id}' already finalized with status '{rec.verification_status}'."
                )
            rec.verification_status = decision
            rec.verified_by = official_id
            rec.verification_notes = notes
            rec.verified_at = now
            session.add(
                OperationalEventRecord(
                    event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                    scenario_id=rec.scenario_id,
                    event_type=(
                        "field_report.verified"
                        if decision == "VERIFIED"
                        else "field_report.rejected"
                    ),
                    actor_id=official_id,
                    payload_json=json.dumps(
                        {
                            "report_id": rec.report_id,
                            "report_type": rec.report_type,
                            "target_id": rec.target_id,
                            "decision": decision,
                        },
                        sort_keys=True,
                    ),
                    created_at=now,
                )
            )
            result = self._field_report_to_dict(rec)
            if decision == "VERIFIED" and rec.report_type == "ROAD_CLOSURE":
                scenario_to_advance = (rec.scenario_id, rec.target_id)

        if scenario_to_advance is not None:
            scen_id, seg_id = scenario_to_advance
            existing_payload = self.get_active_world_state_payload(scen_id) or {}
            prior_blocked = [
                str(s) for s in (existing_payload.get("newly_blocked_segments") or [])
            ]
            merged = sorted(set(prior_blocked) | {seg_id})
            new_ws = self.create_world_state_snapshot(
                scen_id,
                {
                    "newly_blocked_segments": merged,
                    "updated_by": official_id,
                    "source_report_id": report_id,
                },
                invalidate_existing=True,
            )
            result["world_state_version"] = new_ws
        return result

    @staticmethod
    def _field_report_to_dict(rec: FieldReportRecord) -> dict[str, Any]:
        return {
            "report_id": rec.report_id,
            "client_submission_id": rec.client_submission_id,
            "scenario_id": rec.scenario_id,
            "report_type": rec.report_type,
            "target_id": rec.target_id,
            "summary": rec.summary,
            "submitted_by": rec.submitted_by,
            "verification_status": rec.verification_status,
            "verified_by": rec.verified_by,
            "verification_notes": rec.verification_notes,
            "created_at": rec.created_at.isoformat(),
            "verified_at": rec.verified_at.isoformat() if rec.verified_at else None,
        }


    def save_custom_scenario(
        self,
        dataset: ScenarioDataset,
        snapshot: HazardFeedSnapshot,
    ) -> ScenarioMetadata:
        """Persist a validated custom synthetic scenario and its hazard snapshot."""
        meta = dataset.metadata
        payload = json.dumps(
            {
                "dataset": dataset.model_dump(mode="json"),
                "snapshot": snapshot.model_dump(mode="json"),
            },
            sort_keys=True,
        )
        with self._lock, transactional_session(self._factory) as session:
            existing = session.execute(
                select(ScenarioRecord).where(ScenarioRecord.scenario_id == meta.scenario_id)
            ).scalar_one_or_none()
            if existing is not None:
                existing.title = meta.title
                existing.provider_type = meta.provider_type.value
                existing.data_provenance = meta.data_provenance.value
                existing.payload_json = payload
            else:
                session.add(
                    ScenarioRecord(
                        scenario_id=meta.scenario_id,
                        title=meta.title,
                        provider_type=meta.provider_type.value,
                        data_provenance=meta.data_provenance.value,
                        payload_json=payload,
                    )
                )
        return meta

    def get_custom_scenario(
        self, scenario_id: str
    ) -> tuple[ScenarioDataset, HazardFeedSnapshot] | None:
        """Load a persisted custom scenario dataset and hazard snapshot, if present."""
        with transactional_session(self._factory) as session:
            row = session.execute(
                select(ScenarioRecord).where(ScenarioRecord.scenario_id == scenario_id)
            ).scalar_one_or_none()
            if row is None:
                return None
            raw = json.loads(row.payload_json)
            return (
                ScenarioDataset.model_validate(raw["dataset"]),
                HazardFeedSnapshot.model_validate(raw["snapshot"]),
            )

    def list_custom_scenarios(self) -> list[ScenarioMetadata]:
        """List all persisted custom synthetic scenarios."""
        with transactional_session(self._factory) as session:
            rows = session.execute(select(ScenarioRecord)).scalars().all()
            results: list[ScenarioMetadata] = []
            for row in rows:
                raw = json.loads(row.payload_json)
                results.append(ScenarioDataset.model_validate(raw["dataset"]).metadata)
            return results
