"""Pluggable Prediction Provider interface owned by Intelligence (`dev/intelligence`)."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from tts_contracts import (
    HazardFeedSnapshot,
    ProviderType,
    ScenarioDataset,
    ScenarioMetadata,
)


@runtime_checkable
class PredictionProviderPort(Protocol):
    """Abstract contract for historical replay, synthetic, or sandboxed prediction providers."""

    @property
    def provider_id(self) -> str:
        """Unique provider identifier."""

    @property
    def provider_type(self) -> ProviderType:
        """Provider category."""

    def list_scenarios(self) -> list[ScenarioMetadata]:
        """Return available scenario catalog entries for this provider."""

    def load_dataset(self, scenario_id: str) -> ScenarioDataset:
        """Load scenario zone, road network, and shelter topology."""

    def fetch_snapshot(
        self,
        scenario_id: str,
        severity_multiplier: float = 1.0,
        blocked_road_segment_ids: list[str] | None = None,
    ) -> HazardFeedSnapshot:
        """Return an immutable hazard snapshot with explicit provenance tags."""
