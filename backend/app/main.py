"""FastAPI application factory and entrypoint (`dev/product`)."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import FastAPI
from tts_contracts import CANONICAL_SIMULATION_NOTICE, HealthResponse

from app.api import router as api_v1_router
from app.core import AppSettings, install_middlewares, register_exception_handlers
from app.services import ScenarioOrchestrationPort, ScenarioOrchestrationService


def build_phase00_health(settings: AppSettings | None = None) -> HealthResponse:
    """Return canonical health contract payload without launching full ASGI server."""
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


def create_app(
    settings: AppSettings | None = None,
    orchestration_port: ScenarioOrchestrationPort | None = None,
) -> FastAPI:
    """Create and configure the Time-to-Safety V3.0 FastAPI application."""
    cfg = settings or AppSettings()
    application = FastAPI(
        title="Time-to-Safety V3.0 API",
        version=cfg.contract_version,
        description=(
            "Decision-support evacuation planning API (Prototype: historical/simulated "
            "data only; independent safety gate and human approval required)."
        ),
    )
    application.state.settings = cfg
    application.state.orchestration_port = orchestration_port
    application.state.orchestration_service = ScenarioOrchestrationService(
        fixtures_dir=cfg.fixtures_dir,
        delegate=orchestration_port,
    )

    install_middlewares(application, cfg)
    register_exception_handlers(application)
    application.include_router(api_v1_router, prefix=cfg.api_prefix)
    return application


app = create_app()
