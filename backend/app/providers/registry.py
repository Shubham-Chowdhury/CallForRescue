"""Prediction Provider Registry for dispatching and catalog discovery."""

from __future__ import annotations

from typing import Iterable

from tts_contracts import ProviderType, ScenarioDataset, ScenarioMetadata

from .historical import HistoricalReplayProvider
from .interfaces import PredictionProviderPort
from .synthetic import SyntheticScenarioProvider


class PredictionProviderRegistry:
    """Registry maintaining available prediction provider plugins."""

    def __init__(self) -> None:
        self._providers_by_id: dict[str, PredictionProviderPort] = {}
        self._providers_by_type: dict[ProviderType, PredictionProviderPort] = {}

    def register(self, provider: PredictionProviderPort) -> None:
        """Register a provider instance."""
        self._providers_by_id[provider.provider_id] = provider
        self._providers_by_type[provider.provider_type] = provider

    def get_by_id(self, provider_id: str) -> PredictionProviderPort:
        """Retrieve provider by provider_id."""
        if provider_id not in self._providers_by_id:
            raise KeyError(f"No prediction provider registered with id '{provider_id}'")
        return self._providers_by_id[provider_id]

    def get_by_type(self, provider_type: ProviderType) -> PredictionProviderPort:
        """Retrieve provider by ProviderType."""
        if provider_type not in self._providers_by_type:
            raise KeyError(f"No prediction provider registered for type '{provider_type}'")
        return self._providers_by_type[provider_type]

    def list_providers(self) -> list[PredictionProviderPort]:
        """Return all registered providers."""
        return list(self._providers_by_id.values())

    def list_all_scenarios(self, provider_type: ProviderType | None = None) -> list[ScenarioMetadata]:
        """Aggregate available scenario metadata from registered providers."""
        if provider_type:
            provider = self._providers_by_type.get(provider_type)
            return provider.list_scenarios() if provider else []

        scenarios: list[ScenarioMetadata] = []
        for provider in self._providers_by_id.values():
            scenarios.extend(provider.list_scenarios())
        return scenarios

    def resolve_dataset(self, scenario_id: str, provider_type: ProviderType | None = None) -> ScenarioDataset:
        """Find and load dataset for a scenario_id across registered providers."""
        if provider_type:
            return self.get_by_type(provider_type).load_dataset(scenario_id)

        for provider in self._providers_by_id.values():
            try:
                return provider.load_dataset(scenario_id)
            except KeyError:
                continue

        raise KeyError(f"Scenario '{scenario_id}' could not be resolved by any registered prediction provider.")


_DEFAULT_REGISTRY: PredictionProviderRegistry | None = None


def get_default_provider_registry() -> PredictionProviderRegistry:
    """Return a lazily initialized default provider registry with historical and synthetic providers."""
    global _DEFAULT_REGISTRY
    if _DEFAULT_REGISTRY is None:
        registry = PredictionProviderRegistry()
        registry.register(HistoricalReplayProvider())
        registry.register(SyntheticScenarioProvider())
        _DEFAULT_REGISTRY = registry
    return _DEFAULT_REGISTRY
