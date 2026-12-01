"""Independent Safety Verification and Mandatory Official Approval contracts."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from .common import (
    AgentRoleId,
    ApprovalDecision,
    SafetyRuleSeverity,
    StrictContractModel,
)


class SafetyInvariantResult(StrictContractModel):
    """Outcome of evaluating a single policy invariant (SAFE-01..SAFE-06)."""

    rule_id: str = Field(..., pattern=r"^SAFE-\d{2}$")
    rule_name: str = Field(..., min_length=3)
    passed: bool
    severity: SafetyRuleSeverity
    details: str = Field(..., min_length=5)


class SafetyVerificationReport(StrictContractModel):
    """Non-overridable gate verdict emitted by AGT-07 (safety_verifier)."""

    report_id: str = Field(..., min_length=4)
    plan_id: str = Field(..., min_length=4)
    verified_by: Literal[AgentRoleId.SAFETY_VERIFIER] = AgentRoleId.SAFETY_VERIFIER
    passed: bool
    invariant_results: list[SafetyInvariantResult] = Field(..., min_length=6)
    blocking_reasons: list[str] = Field(default_factory=list)
    verified_at: datetime
    override_permitted: Literal[False] = False


class OfficialApprovalRequest(StrictContractModel):
    """Human official sign-off payload submitted to POST /api/v1/plans/{plan_id}/approval."""

    official_id: str = Field(..., min_length=3)
    official_name: str = Field(..., min_length=2)
    official_role: str = Field(..., min_length=2)
    decision: ApprovalDecision
    rationale: str = Field(..., min_length=10)
    acknowledges_simulation_prototype: Literal[True] = True
    expected_world_state_version: int | None = Field(default=None, ge=1)
    expected_plan_revision: int | None = Field(default=None, ge=1)


class OfficialApprovalRecord(StrictContractModel):
    """Immutable audit record of the authorized human official decision."""

    approval_id: str = Field(..., min_length=4)
    plan_id: str = Field(..., min_length=4)
    official_id: str = Field(..., min_length=3)
    official_name: str = Field(..., min_length=2)
    official_role: str = Field(..., min_length=2)
    decision: ApprovalDecision
    rationale: str = Field(..., min_length=10)
    acknowledges_simulation_prototype: Literal[True] = True
    expected_world_state_version: int | None = Field(default=None, ge=1)
    expected_plan_revision: int | None = Field(default=None, ge=1)
    decided_at: datetime
    plan_digest: str = Field(..., min_length=16)
