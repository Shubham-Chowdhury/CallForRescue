"""Canonical domain exceptions and FastAPI error envelope handlers."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from tts_contracts import CONTRACT_VERSION, ErrorDetail, ErrorResponse

PROHIBITED_OVERRIDE_QUERY_PARAMS = frozenset(
    {
        "force",
        "skip_safety",
        "bypass_safety",
        "override_safety",
        "disable_safety",
        "auto_publish",
    }
)


class TTSApplicationError(Exception):
    """Base application exception serialized into `ErrorResponse`."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


class ScenarioNotFoundError(TTSApplicationError):
    """Raised when a requested scenario ID is not registered."""

    def __init__(self, scenario_id: str) -> None:
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            code="SCENARIO_NOT_FOUND",
            message=f"Scenario '{scenario_id}' was not found in the registered catalog.",
            details={"scenario_id": scenario_id},
        )


class PlanNotFoundError(TTSApplicationError):
    """Raised when a requested plan ID does not exist."""

    def __init__(self, plan_id: str) -> None:
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            code="PLAN_NOT_FOUND",
            message=f"Evacuation plan '{plan_id}' was not found.",
            details={"plan_id": plan_id},
        )


class UnauthorizedOfficialError(TTSApplicationError):
    """Raised on HTTP 401 when official approval credentials are missing or invalid."""

    def __init__(self, reason: str = "Valid official credentials are required.") -> None:
        super().__init__(
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="UNAUTHORIZED_OFFICIAL",
            message=reason,
        )


class ForbiddenOfficialRoleError(TTSApplicationError):
    """Raised on HTTP 403 when an authenticated user lacks approval authority."""

    def __init__(self, official_role: str) -> None:
        super().__init__(
            status_code=status.HTTP_403_FORBIDDEN,
            code="FORBIDDEN_OFFICIAL_ROLE",
            message=(
                f"Role '{official_role}' is not authorized to approve or reject "
                "evacuation plans."
            ),
            details={"official_role": official_role},
        )


class OfficialIdentityMismatchError(TTSApplicationError):
    """Raised on HTTP 403 when payload official identity does not match auth principal."""

    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_403_FORBIDDEN,
            code="OFFICIAL_IDENTITY_MISMATCH",
            message=(
                "Submitted official_id or official_role does not match authenticated "
                "official credentials."
            ),
        )


class SafetyGateBlockedError(TTSApplicationError):
    """Raised on HTTP 409 when approval is attempted for a safety-blocked plan."""

    def __init__(self, plan_id: str, failed_rules: list[str] | None = None) -> None:
        details: dict[str, str] = {"plan_id": plan_id}
        if failed_rules:
            details["failed_rules"] = ", ".join(failed_rules)
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            code="SAFETY_GATE_BLOCKED",
            message=(
                f"Plan {plan_id} failed independent safety verification and cannot be "
                "approved for publication."
            ),
            details=details,
        )


class PlanAlreadyFinalizedError(TTSApplicationError):
    """Raised on HTTP 409 when approval is attempted on an already finalized plan."""

    def __init__(self, plan_id: str, lifecycle_status: str) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            code="PLAN_ALREADY_FINALIZED",
            message=(
                f"Plan {plan_id} is already finalized with status "
                f"'{lifecycle_status}'."
            ),
            details={"plan_id": plan_id, "lifecycle_status": lifecycle_status},
        )


class StaleOrExpiredPlanError(TTSApplicationError):
    """Raised on HTTP 409 when a plan has expired or failed digest precondition."""

    def __init__(self, plan_id: str, reason: str) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            code="STALE_OR_EXPIRED_PLAN",
            message=reason,
            details={"plan_id": plan_id},
        )


class InvalidPlanStateError(TTSApplicationError):
    """Raised on HTTP 409 when a plan is not in PENDING_OFFICIAL_APPROVAL."""

    def __init__(self, plan_id: str, lifecycle_status: str) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            code="INVALID_PLAN_STATE",
            message=(
                f"Plan {plan_id} cannot undergo approval from status "
                f"'{lifecycle_status}'."
            ),
            details={"plan_id": plan_id, "lifecycle_status": lifecycle_status},
        )


class ProhibitedOverrideError(TTSApplicationError):
    """Raised when a request attempts to bypass deterministic engines or safety checks."""

    def __init__(self, parameter_name: str) -> None:
        super().__init__(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="PROHIBITED_OVERRIDE_FLAG",
            message=(
                f"Override parameter '{parameter_name}' is prohibited by "
                "Time-to-Safety safety policy."
            ),
            details={"parameter": parameter_name},
        )


def _request_id_for(request: Request) -> str:
    req_id = getattr(request.state, "request_id", None)
    if isinstance(req_id, str) and len(req_id) >= 4:
        return req_id
    generated = str(uuid4())
    request.state.request_id = generated
    return generated


def build_error_response(
    *,
    request: Request,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, str] | None = None,
) -> JSONResponse:
    """Serialize an error into the canonical `ErrorResponse` JSON envelope."""
    request_id = _request_id_for(request)
    payload = ErrorResponse(
        error=ErrorDetail(
            code=code if len(code) >= 3 else "ERR_REQUEST",
            message=message if len(message) >= 5 else f"Request error: {message}",
            details=details or {},
        ),
        request_id=request_id,
        contract_version=CONTRACT_VERSION,
        timestamp=datetime.now(UTC),
    )
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(mode="json"),
        headers={
            "X-TTS-Contract-Version": CONTRACT_VERSION,
            "X-Request-Id": request_id,
        },
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Attach canonical `ErrorResponse` handlers to the FastAPI application."""

    @app.exception_handler(TTSApplicationError)
    async def handle_tts_error(
        request: Request, exc: TTSApplicationError
    ) -> JSONResponse:
        return build_error_response(
            request=request,
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details: dict[str, str] = {}
        for idx, err in enumerate(exc.errors()):
            loc = ".".join(str(part) for part in err.get("loc", ())) or f"field_{idx}"
            details[loc] = str(err.get("msg", "Invalid value"))
        return build_error_response(
            request=request,
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="VALIDATION_ERROR",
            message="Request validation failed against API contract.",
            details=details,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        code_map = {
            404: "NOT_FOUND",
            405: "METHOD_NOT_ALLOWED",
            409: "CONFLICT",
        }
        code = code_map.get(exc.status_code, f"HTTP_{exc.status_code}")
        detail_msg = str(exc.detail) if exc.detail else "HTTP request failed."
        return build_error_response(
            request=request,
            status_code=exc.status_code,
            code=code,
            message=detail_msg,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(
        request: Request, exc: Exception
    ) -> JSONResponse:
        return build_error_response(
            request=request,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="INTERNAL_SERVER_ERROR",
            message="An unexpected internal server error occurred.",
            details={"exception_type": type(exc).__name__},
        )
