"""CHIEF Hierarchical Coordinator contract owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import EvacuationPlanResponse, ScenarioRunRequest


@runtime_checkable
class CHIEFCoordinatorPort(Protocol):
    """Top-level hierarchical coordinator port (AGT-01).

    Implementations MUST execute DIV-01..DIV-05 via deterministic EngineAdapterPort
    calls and ALWAYS submit candidate plans to SafetyVerifierPort without override.
    """

    def execute_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
        """Run hierarchical CHIEF synthesis followed by mandatory safety verification."""
