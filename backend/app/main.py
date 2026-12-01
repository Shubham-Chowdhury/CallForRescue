"""FastAPI application factory and entrypoint (`dev/product`)."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from pathlib import Path

from fastapi import FastAPI
from tts_contracts import CANONICAL_SIMULATION_NOTICE, HealthResponse

from app.api import router as api_v1_router
from app.api.demo import DemoSessions
from app.api.demo import router as demo_router
from app.chief import CHIEFCoordinator
from app.core import AppSettings, install_middlewares, register_exception_handlers
from app.engine_adapters.adapter import EngineAdapter
from app.persistence import (
    SqlAlchemyPersistenceStore,
    create_sqlite_engine,
    init_db,
)
from app.providers import GeminiLLMProvider
from app.services import (
    InMemoryPlanRepository,
    PlanRepositoryPort,
    ScenarioOrchestrationPort,
    ScenarioOrchestrationService,
    SqlAlchemyPlanRepository,
    SqlitePlanRepository,
)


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
    plan_repository: PlanRepositoryPort | None = None,
) -> FastAPI:
    """Create and configure the Time-to-Safety V3.0 FastAPI application."""
    cfg = settings or AppSettings()
    repository: PlanRepositoryPort = plan_repository or (
        SqlitePlanRepository(cfg.sqlite_db_path)
        if cfg.sqlite_db_path is not None
        else InMemoryPlanRepository()
    )
    application = FastAPI(
        title="Time-to-Safety V3.0 API",
        version=cfg.contract_version,
        description=(
            "Decision-support evacuation planning API (Prototype: historical/simulated "
            "data only; independent safety gate and human approval required)."
        ),
    )
    application.state.demo_sessions = DemoSessions()
    application.state.settings = cfg
    application.state.orchestration_port = orchestration_port
    application.state.plan_repository = repository
    application.state.orchestration_service = ScenarioOrchestrationService(
        fixtures_dir=cfg.fixtures_dir,
        delegate=orchestration_port,
        repository=repository,
        plan_max_age_minutes=cfg.plan_max_age_minutes,
    )

    install_middlewares(application, cfg)
    register_exception_handlers(application)
    application.include_router(api_v1_router, prefix=cfg.api_prefix)
    application.include_router(demo_router, prefix=cfg.api_prefix)
    return application


def create_integrated_app(
    settings: AppSettings | None = None,
    db_path: Path | str | None = None,
) -> FastAPI:
    """Create the integrated Time-to-Safety V3.0 FastAPI app wired to EngineAdapter,
    CHIEFCoordinator, SafetyVerifier, and SQLAlchemy persistence.
    """
    cfg = settings or AppSettings()
    resolved_db = db_path or cfg.sqlite_db_path or (Path(__file__).resolve().parents[1] / "data" / "tts_runtime.db")
    store = SqlAlchemyPersistenceStore(init_db(create_sqlite_engine(resolved_db)))
    repo = SqlAlchemyPlanRepository(store)
    from tts_contracts import ProviderType

    from app.providers import get_default_provider_registry

    synth = get_default_provider_registry().get_by_type(ProviderType.SYNTHETIC_SIMULATION)
    register_fn = getattr(synth, "register_custom_scenario", None)
    if register_fn is not None:
        for meta in store.list_custom_scenarios():
            loaded = store.get_custom_scenario(meta.scenario_id)
            if loaded is not None:
                register_fn(loaded[0], loaded[1], allow_overwrite=True)
    llm_provider = GeminiLLMProvider() if os.getenv("GEMINI_API_KEY") else None
    chief = CHIEFCoordinator(
        engine_adapter=EngineAdapter(),
        persistence_store=store,
        llm_provider=llm_provider,
    )
    return create_app(
        settings=cfg,
        orchestration_port=chief,
        plan_repository=repo,
    )


app = create_integrated_app()
