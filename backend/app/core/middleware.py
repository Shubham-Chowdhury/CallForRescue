"""HTTP middleware enforcing contract headers, correlation IDs, and CORS."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from uuid import uuid4

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from tts_contracts import CONTRACT_VERSION

from .config import AppSettings


def install_middlewares(app: FastAPI, settings: AppSettings) -> None:
    """Register CORS and canonical Time-to-Safety response header middleware."""
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=(
            settings.demo_mode and settings.prototype_mode
            and settings.environment in {"development", "demo", "test"}
        ),
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=[
            "X-TTS-Contract-Version",
            "X-TTS-Simulation-Mode",
            "X-TTS-Execution-Mode",
            "X-TTS-Execution-Id",
            "X-Plan-Digest",
            "X-Request-Id",
        ],
    )

    @app.middleware("http")
    async def attach_contract_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming_id = request.headers.get("X-Request-Id", "").strip()
        request_id = incoming_id if len(incoming_id) >= 4 else str(uuid4())
        request.state.request_id = request_id
        request.state.is_simulated = False
        request.state.execution_mode = None
        request.state.plan_digest = None

        response = await call_next(request)
        response.headers["X-TTS-Contract-Version"] = (
            settings.contract_version or CONTRACT_VERSION
        )
        response.headers["X-Request-Id"] = request_id
        if getattr(request.state, "is_simulated", False):
            response.headers["X-TTS-Simulation-Mode"] = "true"
        execution_mode = getattr(request.state, "execution_mode", None)
        if isinstance(execution_mode, str) and execution_mode:
            response.headers["X-TTS-Execution-Mode"] = execution_mode
        execution_id = getattr(request.state, "execution_id", None)
        if isinstance(execution_id, str) and execution_id:
            response.headers["X-TTS-Execution-Id"] = execution_id
        plan_digest = getattr(request.state, "plan_digest", None)
        if isinstance(plan_digest, str) and plan_digest:
            response.headers["X-Plan-Digest"] = plan_digest
        return response
