"""Independent Safety Verification Gate contract (AGT-07)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import (
    EvacuationPlanResponse,
    SafetyVerificationReport,
    ScenarioDataset,
)

MANDATORY_SAFETY_RULES: tuple[str, ...] = (
    "SAFE-01",
    "SAFE-02",
    "SAFE-03",
    "SAFE-04",
    "SAFE-05",
    "SAFE-06",
)


@runtime_checkable
class SafetyVerifierPort(Protocol):
    """Non-overridable independent safety verifier interface (AGT-07).

    CHIEF and division agents cannot modify, suppress, or bypass verdicts emitted
    by implementations of this protocol.
    """

    def verify_plan(
        self,
        candidate_plan: EvacuationPlanResponse,
        dataset: ScenarioDataset,
    ) -> SafetyVerificationReport:
        """Evaluate SAFE-01..SAFE-06 deterministically and return an immutable report."""
