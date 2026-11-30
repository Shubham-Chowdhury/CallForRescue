"""Integration tests for EngineAdapter (ENG-105)."""

import json
from datetime import UTC
from pathlib import Path

from app.engine_adapters import EngineAdapter, EngineAdapterPort
from tts_contracts import (
    EngineId,
    HazardFeedSnapshot,
    ScenarioDataset,
)


def _load_scenario_dataset(subpath: str) -> ScenarioDataset:
    data_file = Path(__file__).resolve().parents[2] / "data" / subpath
    with data_file.open("r", encoding="utf-8") as f:
        data = json.load(f)
    return ScenarioDataset.model_validate(data)


def test_engine_adapter_port_compliance() -> None:
    adapter = EngineAdapter()
    assert isinstance(adapter, EngineAdapterPort)


def test_engine_adapter_end_to_end_on_coastal_cyclone() -> None:
    adapter = EngineAdapter()
    dataset = _load_scenario_dataset("historical/coastal-cyclone-hist-01.json")

    # Construct snapshot
    from datetime import datetime

    from tts_contracts import DataProvenance, ProviderType, ZoneHazardSignal

    snapshot = HazardFeedSnapshot(
        snapshot_id="snap-test-hist-01",
        scenario_id=dataset.metadata.scenario_id,
        provider_id="test-provider",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.HISTORICAL_REPLAY,
        is_simulated=True,
        provenance_label="Historical Replay",
        generated_at=datetime.now(UTC),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-COASTAL-01",
                projected_arrival_minutes=80.0,
                raw_intensity_score=0.88,
                peak_metric_label="Surge 3.2m",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-INLAND-02",
                projected_arrival_minutes=110.0,
                raw_intensity_score=0.60,
                peak_metric_label="Flow 400 m3/s",
            ),
        ],
        blocked_segment_ids=[],
    )

    # 1. Run ENG-01 Hazard Engine
    impacts, receipt_1 = adapter.run_hazard_engine(dataset, snapshot, severity_multiplier=1.0)
    assert len(impacts) == len(dataset.zones)
    assert receipt_1.engine_id == EngineId.HAZARD_ENGINE

    # 2. Run ENG-02 Routing Engine
    routes, receipt_2 = adapter.run_routing_engine(dataset, blocked_segment_ids=[])
    assert len(routes) >= len(dataset.zones)
    assert receipt_2.engine_id == EngineId.ROUTING_ENGINE

    # 3. Run ENG-03 TTS Engine
    tts_results, receipt_3 = adapter.run_tts_engine(dataset, impacts, routes, safety_buffer_minutes=10.0)
    assert len(tts_results) == len(dataset.zones)
    assert receipt_3.engine_id == EngineId.TTS_ENGINE

    # 4. Run ENG-04 Shelter Engine
    shelter_allocs, receipt_4 = adapter.run_shelter_engine(dataset, routes)
    assert len(shelter_allocs) >= len(dataset.zones)
    assert receipt_4.engine_id == EngineId.SHELTER_ENGINE

    # Lineage verification: each calculation_ref matches respective receipt run ID
    for h in impacts:
        assert h.calculation_ref == receipt_1.engine_run_id
    for r in routes:
        assert r.calculation_ref == receipt_2.engine_run_id
    for t in tts_results:
        assert t.calculation_ref == receipt_3.engine_run_id
    for s in shelter_allocs:
        assert s.calculation_ref == receipt_4.engine_run_id
