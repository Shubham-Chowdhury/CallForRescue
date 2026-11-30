"""FastAPI v1 endpoints owned by Product (`dev/product`)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    HealthResponse,
    ProviderType,
    ScenarioCatalogResponse,
)

from app.core import AppSettings
from app.services import FixtureCatalogRepository, ScenarioOrchestrationPort

from .dependencies import (
    get_catalog_repository,
    get_orchestration_port,
    get_settings,
    reject_prohibited_override_params,
)

router = APIRouter(dependencies=[Depends(reject_prohibited_override_params)])


@router.get("/health", response_model=HealthResponse, tags=["health"])
async def get_health(
    request: Request,
    settings: Annotated[AppSettings, Depends(get_settings)],
) -> HealthResponse:
    """Return service readiness, contract version, and prototype mode declaration."""
    if settings.prototype_mode:
        request.state.is_simulated = True
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.contract_version,
        contract_version=settings.contract_version,
        prototype_mode=settings.prototype_mode,
        simulation_notice=CANONICAL_SIMULATION_NOTICE,
        timestamp=datetime.now(UTC),
    )


@router.get("/scenarios", response_model=ScenarioCatalogResponse, tags=["scenarios"])
async def list_scenarios(
    request: Request,
    orchestration_port: Annotated[
        ScenarioOrchestrationPort | None, Depends(get_orchestration_port)
    ],
    catalog_repo: Annotated[FixtureCatalogRepository, Depends(get_catalog_repository)],
    provider_type: Annotated[ProviderType | None, Query()] = None,
) -> ScenarioCatalogResponse:
    """List available historical replay and synthetic simulation scenarios."""
    catalog = (
        orchestration_port.list_scenarios(provider_type=provider_type)
        if orchestration_port is not None
        else catalog_repo.load_catalog(provider_type=provider_type)
    )
    if any(item.is_simulated for item in catalog.scenarios) or catalog.total == 0:
        request.state.is_simulated = True
    return catalog
