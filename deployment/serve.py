"""Serve the browser build and the public simulation API on one origin."""

from __future__ import annotations

import os
from pathlib import Path

from app.api import router as api_router
from app.core import AppSettings
from app.main import create_integrated_app
from fastapi import APIRouter, FastAPI
from fastapi.routing import APIRoute
from fastapi.staticfiles import StaticFiles
from starlette.routing import BaseRoute

FRONTEND_DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"

# Only expose the endpoints needed to run and inspect bundled scenarios.
PUBLIC_SIMULATION_ROUTES = {
    ("GET", "/health"),
    ("GET", "/scenarios"),
    ("POST", "/scenarios/run"),
    ("GET", "/scenarios/{scenario_id}/geospatial"),
    ("GET", "/plans/{plan_id}"),
    ("GET", "/plans/{plan_id}/safety"),
    ("GET", "/plans/{plan_id}/briefing"),
    ("GET", "/executions/{execution_id}"),
    ("GET", "/executions/{execution_id}/events"),
    ("GET", "/events"),
    ("GET", "/events/stream"),
    ("GET", "/auth/session"),
    ("GET", "/field-reports"),
    ("GET", "/communications/status"),
}


def create_hosted_app() -> FastAPI:
    if os.environ.get("GEMINI_API_KEY") or any(
        value for name, value in os.environ.items() if name.startswith("EXOTEL_")
    ):
        raise RuntimeError("Provider credentials must be absent in the public simulation.")

    settings = AppSettings(
        prototype_mode=True,
        allow_live_forecast_publish=False,
        api_prefix="/api/v1",
        cors_origins=[],
        official_tokens_json="",
        demo_mode=False,
    )
    app = create_integrated_app(settings=settings)
    public_routes: list[BaseRoute] = [
        route
        for route in api_router.routes
        if isinstance(route, APIRoute)
        and route.methods
        and all((method, route.path) in PUBLIC_SIMULATION_ROUTES for method in route.methods)
    ]
    app.router.routes.clear()
    app.include_router(APIRouter(routes=public_routes), prefix=settings.api_prefix)
    app.mount("/api", FastAPI(openapi_url=None), name="unavailable-api")
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
    return app


app = create_hosted_app()
