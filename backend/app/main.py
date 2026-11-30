"""Phase 00 FastAPI entrypoint shell (full routing deferred to Phase 01 PRD-101)."""

from __future__ import annotations

from datetime import UTC, datetime

from tts_contracts import CANONICAL_SIMULATION_NOTICE, HealthResponse

from app.core import AppSettings


def build_phase00_health(settings: AppSettings | None = None) -> HealthResponse:
    """Return canonical Phase 00 health contract payload without launching full app."""
    cfg = settings or AppSettings()
    return HealthResponse(
        status="ok",
        service=cfg.service_name,
        version=cfg.contract_version,
        contract_version=cfg.contract_version,
        prototype_mode=cfg.prototype_mode,
        simulation_notice=CANONICAL_SIMULATION_NOTICE,
        timestamp=datetime.now(UTC),
    )
