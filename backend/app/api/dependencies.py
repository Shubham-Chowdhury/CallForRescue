"""FastAPI dependency providers and safety guardrails for Product routes."""

from __future__ import annotations

from fastapi import Request

from app.core import (
    PROHIBITED_OVERRIDE_QUERY_PARAMS,
    AppSettings,
    ProhibitedOverrideError,
)
from app.services import ScenarioOrchestrationPort, ScenarioOrchestrationService


def get_settings(request: Request) -> AppSettings:
    """Return application settings bound to FastAPI app state."""
    return request.app.state.settings


def get_orchestration_service(request: Request) -> ScenarioOrchestrationService:
    """Return the active `ScenarioOrchestrationService`."""
    return request.app.state.orchestration_service


def get_orchestration_port(request: Request) -> ScenarioOrchestrationPort:
    """Return the active `ScenarioOrchestrationPort` implementation."""
    return request.app.state.orchestration_service


def reject_prohibited_override_params(request: Request) -> None:
    """Block any query parameters attempting to bypass engines or safety checks."""
    for key in request.query_params:
        if key.lower() in PROHIBITED_OVERRIDE_QUERY_PARAMS:
            raise ProhibitedOverrideError(key)
