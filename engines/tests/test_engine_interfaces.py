"""Phase 00 boundary smoke tests for deterministic engine interfaces."""

from __future__ import annotations

from tts_engines import (
    DeterministicHazardEngine,
    DeterministicRoutingEngine,
    DeterministicShelterEngine,
    DeterministicTTSEngine,
    HazardEngineProtocol,
    RoutingEngineProtocol,
    ShelterEngineProtocol,
    TimeToSafetyEngineProtocol,
)


def test_engine_stubs_conform_to_protocols() -> None:
    assert isinstance(DeterministicHazardEngine(), HazardEngineProtocol)
    assert isinstance(DeterministicRoutingEngine(), RoutingEngineProtocol)
    assert isinstance(DeterministicTTSEngine(), TimeToSafetyEngineProtocol)
    assert isinstance(DeterministicShelterEngine(), ShelterEngineProtocol)
