"""Unit tests for Pluggable Prediction Providers (INT-101)."""

import pytest
from app.providers import (
    HistoricalReplayProvider,
    PredictionProviderPort,
    PredictionProviderRegistry,
    SyntheticScenarioProvider,
    get_default_provider_registry,
)
from tts_contracts import DataProvenance, ProviderType, ScenarioDataset


def test_historical_replay_provider_protocol() -> None:
    provider = HistoricalReplayProvider()
    assert isinstance(provider, PredictionProviderPort)
    assert provider.provider_type == ProviderType.HISTORICAL_REPLAY
    assert provider.data_provenance == DataProvenance.HISTORICAL_REPLAY

    scenarios = provider.list_scenarios()
    assert len(scenarios) >= 1
    sc = scenarios[0]
    assert sc.is_simulated is True
    assert sc.data_provenance == DataProvenance.HISTORICAL_REPLAY
    assert len(sc.provenance_label) >= 5

    dataset = provider.load_dataset(sc.scenario_id)
    assert isinstance(dataset, ScenarioDataset)
    assert len(dataset.zones) >= 1
    assert len(dataset.road_segments) >= 1
    assert len(dataset.shelters) >= 1

    snapshot = provider.fetch_snapshot(sc.scenario_id, severity_multiplier=1.2)
    assert snapshot.is_simulated is True
    assert snapshot.data_provenance == DataProvenance.HISTORICAL_REPLAY
    assert snapshot.provider_type == ProviderType.HISTORICAL_REPLAY
    assert len(snapshot.zone_signals) >= 1
    for sig in snapshot.zone_signals:
        assert sig.projected_arrival_minutes >= 0.0
        assert 0.0 <= sig.raw_intensity_score <= 1.0


def test_synthetic_scenario_provider_protocol() -> None:
    provider = SyntheticScenarioProvider()
    assert isinstance(provider, PredictionProviderPort)
    assert provider.provider_type == ProviderType.SYNTHETIC_SIMULATION
    assert provider.data_provenance == DataProvenance.SIMULATED

    scenarios = provider.list_scenarios()
    assert len(scenarios) >= 1
    sc = scenarios[0]
    assert sc.is_simulated is True
    assert sc.data_provenance == DataProvenance.SIMULATED

    dataset = provider.load_dataset(sc.scenario_id)
    assert len(dataset.zones) >= 1

    snapshot = provider.fetch_snapshot(sc.scenario_id, blocked_road_segment_ids=["CUSTOM-BLK-99"])
    assert "CUSTOM-BLK-99" in snapshot.blocked_segment_ids
    assert snapshot.is_simulated is True
    assert snapshot.data_provenance == DataProvenance.SIMULATED


def test_provider_registry_discovery() -> None:
    registry = get_default_provider_registry()
    providers = registry.list_providers()
    assert len(providers) >= 2

    hist = registry.get_by_type(ProviderType.HISTORICAL_REPLAY)
    assert hist.provider_type == ProviderType.HISTORICAL_REPLAY

    synth = registry.get_by_type(ProviderType.SYNTHETIC_SIMULATION)
    assert synth.provider_type == ProviderType.SYNTHETIC_SIMULATION

    all_scenarios = registry.list_all_scenarios()
    assert len(all_scenarios) >= 2

    # Dataset resolution
    resolved = registry.resolve_dataset("coastal-cyclone-hist-01")
    assert resolved.metadata.scenario_id == "coastal-cyclone-hist-01"

    with pytest.raises(KeyError):
        registry.resolve_dataset("non-existent-scenario-xyz")
