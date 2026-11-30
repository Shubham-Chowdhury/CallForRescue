"""Base Prediction Provider implementation and common scenario loading."""

from __future__ import annotations

import json
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path

from tts_contracts import (
    DataProvenance,
    GeoPoint,
    HazardFeedSnapshot,
    PopulationZone,
    ProviderType,
    RoadSegment,
    RoadSegmentStatus,
    ScenarioDataset,
    ScenarioMetadata,
    ShelterFacility,
    ZoneHazardSignal,
)

from .interfaces import PredictionProviderPort


class BasePredictionProvider(ABC, PredictionProviderPort):
    """Abstract base provider with common dataset resolution and snapshot generation."""

    def __init__(self, data_root: Path | None = None) -> None:
        self._data_root = data_root or Path(__file__).resolve().parents[3] / "data"

    @property
    @abstractmethod
    def provider_id(self) -> str:
        """Unique provider identifier."""

    @property
    @abstractmethod
    def provider_type(self) -> ProviderType:
        """Provider category (historical_replay, synthetic_simulation, external_adapter)."""

    @property
    @abstractmethod
    def data_provenance(self) -> DataProvenance:
        """Source provenance enum."""

    @property
    @abstractmethod
    def provenance_label(self) -> str:
        """Human-readable provenance tag."""

    @abstractmethod
    def list_scenarios(self) -> list[ScenarioMetadata]:
        """Return available scenario catalog entries for this provider."""

    @abstractmethod
    def load_dataset(self, scenario_id: str) -> ScenarioDataset:
        """Load scenario zone, road network, and shelter topology."""

    @abstractmethod
    def fetch_snapshot(
        self,
        scenario_id: str,
        severity_multiplier: float = 1.0,
        blocked_road_segment_ids: list[str] | None = None,
    ) -> HazardFeedSnapshot:
        """Return an immutable hazard snapshot with explicit provenance tags."""

    def _try_load_from_disk(self, scenario_id: str, subfolder: str) -> ScenarioDataset | None:
        """Attempt to load scenario from data/<subfolder>/<scenario_id>.json."""
        target_file = self._data_root / subfolder / f"{scenario_id}.json"
        if not target_file.is_file():
            return None
        try:
            with target_file.open("r", encoding="utf-8") as f:
                data = json.load(f)
            return ScenarioDataset.model_validate(data)
        except Exception:
            return None
