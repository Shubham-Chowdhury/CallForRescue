"""Unit and benchmark tests for ENG-01 (Hazard Impact Engine)."""

from datetime import datetime, timezone

from tts_contracts import (
    DataProvenance,
    EngineId,
    GeoPoint,
    HazardFeedSnapshot,
    PopulationZone,
    ProviderType,
    ZoneHazardSignal,
)
from tts_engines import DeterministicHazardEngine, HazardEngineProtocol


def _make_sample_inputs() -> tuple[list[PopulationZone], HazardFeedSnapshot]:
    zones = [
        PopulationZone(
            zone_id="ZONE-ALPHA",
            name="Alpha Flats",
            centroid=GeoPoint(lat=26.1, lon=91.7),
            total_population=3000,
            vulnerable_population=600,
            critical_facilities=["Clinic A"],
            baseline_mobilization_minutes=15.0,
            baseline_clearance_minutes=25.0,
        ),
        PopulationZone(
            zone_id="ZONE-BETA",
            name="Beta Heights",
            centroid=GeoPoint(lat=26.2, lon=91.8),
            total_population=5000,
            vulnerable_population=400,
            critical_facilities=[],
            baseline_mobilization_minutes=20.0,
            baseline_clearance_minutes=30.0,
        ),
    ]

    snapshot = HazardFeedSnapshot(
        snapshot_id="snap-test-01",
        scenario_id="scen-test-01",
        provider_id="test-provider",
        provider_type=ProviderType.HISTORICAL_REPLAY,
        data_provenance=DataProvenance.HISTORICAL_REPLAY,
        is_simulated=True,
        provenance_label="Test Provenance",
        generated_at=datetime.now(timezone.utc),
        zone_signals=[
            ZoneHazardSignal(
                zone_id="ZONE-ALPHA",
                projected_arrival_minutes=60.0,
                raw_intensity_score=0.85,
                peak_metric_label="Surge 2.5m",
            ),
            ZoneHazardSignal(
                zone_id="ZONE-BETA",
                projected_arrival_minutes=120.0,
                raw_intensity_score=0.40,
                peak_metric_label="Surge 1.0m",
            ),
        ],
    )
    return zones, snapshot


def test_hazard_engine_protocol_and_evaluation() -> None:
    engine = DeterministicHazardEngine()
    assert isinstance(engine, HazardEngineProtocol)

    zones, snapshot = _make_sample_inputs()
    results, receipt = engine.evaluate_impacts(zones, snapshot, severity_multiplier=1.0)

    assert len(results) == 2
    assert receipt.engine_id == EngineId.HAZARD_ENGINE
    assert receipt.deterministic is True
    assert len(receipt.input_digest) == 64

    res_alpha = next(r for r in results if r.zone_id == "ZONE-ALPHA")
    assert res_alpha.time_to_impact_minutes == 60.0
    assert res_alpha.hazard_severity_index == 0.85
    assert res_alpha.impact_level == "SEVERE"
    assert res_alpha.calculation_ref == receipt.engine_run_id

    res_beta = next(r for r in results if r.zone_id == "ZONE-BETA")
    assert res_beta.time_to_impact_minutes == 120.0
    assert res_beta.hazard_severity_index == 0.40
    assert res_beta.impact_level == "MODERATE"


def test_hazard_engine_severity_multiplier_scaling() -> None:
    engine = DeterministicHazardEngine()
    zones, snapshot = _make_sample_inputs()

    # 2x multiplier cuts arrival time in half and doubles raw intensity
    results, _ = engine.evaluate_impacts(zones, snapshot, severity_multiplier=2.0)
    res_alpha = next(r for r in results if r.zone_id == "ZONE-ALPHA")
    assert res_alpha.time_to_impact_minutes == 30.0
    assert res_alpha.hazard_severity_index == 1.0  # capped at 1.0
    assert res_alpha.impact_level == "CRITICAL"


def test_hazard_engine_missing_signal_fails_closed_to_unknown() -> None:
    """Step 8: Missing hazard data fails closed with UNKNOWN_HAZARD classification."""
    engine = DeterministicHazardEngine()
    zones, snapshot = _make_sample_inputs()

    # Add a zone with no corresponding signal in snapshot
    unmonitored_zone = PopulationZone(
        zone_id="ZONE-GAMMA-UNMONITORED",
        name="Gamma Rural Sector",
        centroid=GeoPoint(lat=26.3, lon=91.9),
        total_population=1500,
        vulnerable_population=300,
        baseline_mobilization_minutes=15.0,
        baseline_clearance_minutes=20.0,
    )
    zones_with_gamma = zones + [unmonitored_zone]

    results, _ = engine.evaluate_impacts(zones_with_gamma, snapshot, severity_multiplier=1.0)
    res_gamma = next(r for r in results if r.zone_id == "ZONE-GAMMA-UNMONITORED")
    assert res_gamma.impact_level == "UNKNOWN_HAZARD"
    assert res_gamma.hazard_severity_index == 1.0
    assert res_gamma.time_to_impact_minutes == 0.0


def test_hazard_engine_digest_sensitivity() -> None:
    """Changing multiplier or signals changes input digest."""
    engine = DeterministicHazardEngine()
    zones, snapshot = _make_sample_inputs()

    _, receipt_1 = engine.evaluate_impacts(zones, snapshot, severity_multiplier=1.0)
    _, receipt_2 = engine.evaluate_impacts(zones, snapshot, severity_multiplier=1.5)

    assert receipt_1.input_digest != receipt_2.input_digest
    assert receipt_1.engine_run_id != receipt_2.engine_run_id
