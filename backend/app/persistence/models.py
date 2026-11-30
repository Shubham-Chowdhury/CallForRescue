"""SQLAlchemy 2.0 ORM models for Time-to-Safety V3.0 persistence (INT-106)."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def _utc_now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    """Declarative base for Time-to-Safety SQLite/SQLAlchemy persistence."""


class ScenarioRecord(Base):
    """Persisted scenario catalog entry."""

    __tablename__ = "scenarios"

    scenario_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    provider_type: Mapped[str] = mapped_column(String(64), nullable=False)
    data_provenance: Mapped[str] = mapped_column(String(64), nullable=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class WorldStateSnapshotRecord(Base):
    """Versioned world-state snapshot used for plan freshness and invalidation."""

    __tablename__ = "world_state_snapshots"

    version: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    snapshot_digest: Mapped[str] = mapped_column(String(128), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    state_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class EmergencyEventRecord(Base):
    """Persisted incoming emergency or scenario trigger event."""

    __tablename__ = "emergency_events"

    event_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    event_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    severity_multiplier: Mapped[str] = mapped_column(String(32), nullable=False)
    requested_by: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class AgentExecutionRecord(Base):
    """Persisted Coordinator execution audit record."""

    __tablename__ = "agent_executions"

    execution_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    event_key: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    state: Mapped[str] = mapped_column(String(64), nullable=False)
    execution_mode: Mapped[str] = mapped_column(String(64), nullable=False)
    events_json: Mapped[str] = mapped_column(Text, nullable=False)
    errors_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CalculationReceiptRecord(Base):
    """Persisted deterministic EngineCalculationReceipt for lineage auditing."""

    __tablename__ = "calculation_receipts"

    engine_run_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    plan_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    engine_id: Mapped[str] = mapped_column(String(32), nullable=False)
    engine_version: Mapped[str] = mapped_column(String(64), nullable=False)
    input_digest: Mapped[str] = mapped_column(String(128), nullable=False)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class EvacuationPlanRecord(Base):
    """Persisted evacuation plan bound to world-state version, digest, and expiry."""

    __tablename__ = "evacuation_plans"

    plan_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    lifecycle_status: Mapped[str] = mapped_column(String(64), nullable=False)
    world_state_version: Mapped[int] = mapped_column(Integer, nullable=False)
    plan_digest: Mapped[str] = mapped_column(String(128), nullable=False)
    execution_mode: Mapped[str] = mapped_column(String(64), nullable=False)
    is_fixture_backed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    plan_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class ApprovalAuditRecord(Base):
    """Immutable official approval/rejection record surviving restarts."""

    __tablename__ = "approval_records"

    approval_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    plan_id: Mapped[str] = mapped_column(
        String(128), ForeignKey("evacuation_plans.plan_id"), unique=True, nullable=False
    )
    official_id: Mapped[str] = mapped_column(String(128), nullable=False)
    official_name: Mapped[str] = mapped_column(String(256), nullable=False)
    official_role: Mapped[str] = mapped_column(String(128), nullable=False)
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    rationale: Mapped[str] = mapped_column(Text, nullable=False)
    plan_digest: Mapped[str] = mapped_column(String(128), nullable=False)
    world_state_version: Mapped[int] = mapped_column(Integer, nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class FieldReportRecord(Base):
    """Persisted field operations report (road closure, assistance request, shelter check-in)."""

    __tablename__ = "field_reports"

    report_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    client_submission_id: Mapped[str] = mapped_column(
        String(128), unique=True, index=True, nullable=False
    )
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    report_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    target_id: Mapped[str] = mapped_column(String(128), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    submitted_by: Mapped[str] = mapped_column(String(128), nullable=False)
    verification_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="PENDING_VERIFICATION"
    )
    verified_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    verification_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OperationalEventRecord(Base):
    """Persisted monotonic operational event log for replay and SSE telemetry."""

    __tablename__ = "operational_events"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    actor_id: Mapped[str] = mapped_column(String(128), nullable=False)
    plan_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    execution_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class NotificationRecipientRecord(Base):
    """Registered, explicitly opted-in emergency notification recipient."""

    __tablename__ = "notification_recipients"

    recipient_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    phone_number: Mapped[str] = mapped_column(String(32), nullable=False)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    zone_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    preferred_language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    voice_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sms_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class CommunicationDispatchRecord(Base):
    """Persistent transactional outbox & delivery/acknowledgement history."""

    __tablename__ = "communication_dispatches"

    dispatch_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    idempotency_key: Mapped[str] = mapped_column(String(256), unique=True, nullable=False)
    plan_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    plan_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    world_state_version: Mapped[int] = mapped_column(Integer, nullable=False)
    scenario_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    zone_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    recipient_id: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    channel: Mapped[str] = mapped_column(String(32), nullable=False)
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    message_text: Mapped[str] = mapped_column(Text, nullable=False)
    message_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    transport_status: Mapped[str] = mapped_column(String(32), nullable=False, default="QUEUED")
    acknowledgement_status: Mapped[str] = mapped_column(String(32), nullable=False, default="NONE")
    provider_sid: Mapped[str | None] = mapped_column(String(128), index=True, nullable=True)
    provider_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
