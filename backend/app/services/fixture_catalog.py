"""Fixture-backed scenario catalog loader for Phase 01 Product endpoints."""

from __future__ import annotations

from pathlib import Path

from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    ProviderType,
    ScenarioCatalogResponse,
)


class FixtureCatalogRepository:
    """Loads canonical scenario catalog metadata from `fixtures/api/`."""

    def __init__(self, fixtures_dir: Path) -> None:
        self._fixtures_dir = fixtures_dir

    def load_catalog(
        self, provider_type: ProviderType | None = None
    ) -> ScenarioCatalogResponse:
        """Return registered scenarios optionally filtered by `provider_type`."""
        catalog_path = self._fixtures_dir / "scenario_catalog_response.sample.json"
        catalog = ScenarioCatalogResponse.model_validate_json(
            catalog_path.read_text(encoding="utf-8")
        )
        if provider_type is None:
            return catalog

        filtered = [
            scenario
            for scenario in catalog.scenarios
            if scenario.provider_type == provider_type
        ]
        return ScenarioCatalogResponse(
            scenarios=filtered,
            total=len(filtered),
            simulation_notice=catalog.simulation_notice or CANONICAL_SIMULATION_NOTICE,
        )
