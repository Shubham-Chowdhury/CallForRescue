"""Tests for INT-106 SQLAlchemy persistence, world-state versioning, and RBAC approval security."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from app.persistence import (
    AuthError,
    PersistenceConflictError,
    SqlAlchemyPersistenceStore,
    TokenAuthenticator,
    create_sqlite_engine,
    init_db,
)
from tts_contracts import (
    ApprovalDecision,
    EvacuationPlanResponse,
    OfficialApprovalRequest,
    PlanLifecycleStatus,
)

FIXTURES_DIR = Path(__file__).resolve().parents[3] / "fixtures" / "api"


def _load_fixture(name: str) -> EvacuationPlanResponse:
    raw = json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))
    return EvacuationPlanResponse.model_validate(raw)


def _auth() -> TokenAuthenticator:
    return TokenAuthenticator(
        {
            "cmd-secret-token": {
                "official_id": "OFF-CMD-01",
                "official_name": "Capt. R. Nair",
                "official_role": "Incident Commander",
                "can_approve": True,
            },
            "viewer-token": {
                "official_id": "VIEW-01",
                "official_name": "Observer",
                "official_role": "EOC Analyst",
                "can_approve": False,
            },
        }
    )


def _approval_req() -> OfficialApprovalRequest:
    return OfficialApprovalRequest(
        official_id="SPOOFED-ID",
        official_name="Spoofed Name",
        official_role="Spoofed Role",
        decision=ApprovalDecision.APPROVE,
        rationale="Verified all safety invariants and evacuation corridors for simulation drill.",
        acknowledges_simulation_prototype=True,
    )


def test_auth_rejects_missing_invalid_and_unprivileged_roles() -> None:
    auth = _auth()
    with pytest.raises(AuthError) as exc1:
        auth.authenticate_approval_official(None)
    assert exc1.value.status_code == 401

    with pytest.raises(AuthError) as exc2:
        auth.authenticate_approval_official("Bearer wrong-token")
    assert exc2.value.status_code == 401

    with pytest.raises(AuthError) as exc3:
        auth.authenticate_approval_official("Bearer viewer-token")
    assert exc3.value.status_code == 403

    principal = auth.authenticate_approval_official("Bearer cmd-secret-token")
    assert principal.official_id == "OFF-CMD-01"
    assert principal.official_role == "Incident Commander"


def test_approval_derives_identity_from_principal_and_survives_restart(tmp_path: Path) -> None:
    db_file = tmp_path / "cfr_test.db"
    engine1 = create_sqlite_engine(db_file)
    store1 = SqlAlchemyPersistenceStore(init_db(engine1))

    plan = _load_fixture("evacuation_plan_response.sample.json")
    v1 = store1.create_world_state_snapshot(plan.scenario_id, {"road_closures": ["SEG-1"]})
    digest = store1.save_plan(plan, world_state_version=v1, execution_mode="chief_orchestrated")

    principal = _auth().authenticate_approval_official("cmd-secret-token")
    resp = store1.approve_plan_atomically(
        plan.plan_id,
        principal=principal,
        request=_approval_req(),
        expected_plan_digest=digest,
        expected_world_state_version=v1,
        expected_plan_revision=plan.plan_revision,
    )
    # Request-supplied spoofed identity MUST be ignored in favor of authenticated principal
    assert resp.approval_record.official_id == "OFF-CMD-01"
    assert resp.approval_record.official_role == "Incident Commander"
    assert resp.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    engine1.dispose()

    # Simulate backend restart with a fresh engine/store on the same SQLite file
    engine2 = create_sqlite_engine(db_file)
    store2 = SqlAlchemyPersistenceStore(init_db(engine2))
    reloaded = store2.get_plan(plan.plan_id)
    assert reloaded is not None
    assert reloaded.lifecycle_status == PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
    assert reloaded.official_approval is not None
    assert reloaded.official_approval.official_id == "OFF-CMD-01"
    engine2.dispose()


def test_concurrent_approval_only_one_succeeds(tmp_path: Path) -> None:
    db_file = tmp_path / "cfr_race.db"
    engine = create_sqlite_engine(db_file)
    store = SqlAlchemyPersistenceStore(init_db(engine))
    plan = _load_fixture("evacuation_plan_response.sample.json")
    v1 = store.create_world_state_snapshot(plan.scenario_id, {"v": 1})
    digest = store.save_plan(plan, world_state_version=v1, execution_mode="chief_orchestrated")
    principal = _auth().authenticate_approval_official("cmd-secret-token")

    def _try_approve(_: int) -> str:
        try:
            store.approve_plan_atomically(
                plan.plan_id,
                principal,
                _approval_req(),
                expected_plan_digest=digest,
                expected_world_state_version=v1,
                expected_plan_revision=plan.plan_revision,
            )
            return "APPROVED"
        except PersistenceConflictError as exc:
            return exc.code

    with ThreadPoolExecutor(max_workers=4) as pool:
        outcomes = list(pool.map(_try_approve, range(4)))

    assert outcomes.count("APPROVED") == 1
    assert outcomes.count("PLAN_ALREADY_FINALIZED") == 3
    engine.dispose()


def test_stale_world_state_expired_digest_and_blocked_plans_rejected(tmp_path: Path) -> None:
    db_file = tmp_path / "cfr_guards.db"
    engine = create_sqlite_engine(db_file)
    store = SqlAlchemyPersistenceStore(init_db(engine))
    principal = _auth().authenticate_approval_official("cmd-secret-token")

    # 1. Safety-blocked plan cannot be approved
    blocked = _load_fixture("safety_blocked_plan_response.sample.json")
    v1 = store.create_world_state_snapshot(blocked.scenario_id, {"v": 1})
    store.save_plan(blocked, world_state_version=v1, execution_mode="chief_orchestrated")
    with pytest.raises(PersistenceConflictError, match="failed independent safety verification"):
        store.approve_plan_atomically(blocked.plan_id, principal, _approval_req())

    # 2. Expired plan rejected
    valid = _load_fixture("evacuation_plan_response.sample.json")
    store.save_plan(
        valid,
        world_state_version=v1,
        execution_mode="fixture_backed",
        is_fixture_backed=True,
        expires_at=datetime.now(UTC) - timedelta(minutes=5),
    )
    with pytest.raises(PersistenceConflictError, match="expired"):
        store.approve_plan_atomically(valid.plan_id, principal, _approval_req())

    # 3. Stale world state rejected after world state advances to v2
    store.save_plan(valid, world_state_version=v1, execution_mode="chief_orchestrated")
    store.create_world_state_snapshot(valid.scenario_id, {"v": 2})
    with pytest.raises(PersistenceConflictError, match="world_state_version|invalidated"):
        store.approve_plan_atomically(valid.plan_id, principal, _approval_req())
    engine.dispose()
