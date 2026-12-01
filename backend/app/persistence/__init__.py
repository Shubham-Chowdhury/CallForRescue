"""SQLite/SQLAlchemy persistence and RBAC security layer (INT-106)."""

from .database import create_sqlite_engine, init_db, transactional_session
from .models import (
    AgentExecutionRecord,
    ApprovalAuditRecord,
    Base,
    CalculationReceiptRecord,
    EmergencyEventRecord,
    EvacuationPlanRecord,
    ScenarioRecord,
    WorldStateSnapshotRecord,
)
from .repository import (
    PersistenceConflictError,
    SqlAlchemyPersistenceStore,
    compute_plan_digest,
)
from .security import (
    AUTHORIZED_APPROVAL_ROLES,
    AuthenticatedPrincipal,
    AuthError,
    TokenAuthenticator,
)

__all__ = [
    "AUTHORIZED_APPROVAL_ROLES",
    "AgentExecutionRecord",
    "ApprovalAuditRecord",
    "AuthError",
    "AuthenticatedPrincipal",
    "Base",
    "CalculationReceiptRecord",
    "EmergencyEventRecord",
    "EvacuationPlanRecord",
    "PersistenceConflictError",
    "ScenarioRecord",
    "SqlAlchemyPersistenceStore",
    "TokenAuthenticator",
    "WorldStateSnapshotRecord",
    "compute_plan_digest",
    "create_sqlite_engine",
    "init_db",
    "transactional_session",
]
