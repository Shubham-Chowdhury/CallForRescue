"""Core backend configuration, error handling, and middleware package."""

from .config import AppSettings
from .errors import (
    PROHIBITED_OVERRIDE_QUERY_PARAMS,
    ForbiddenOfficialRoleError,
    InvalidPlanStateError,
    OfficialIdentityMismatchError,
    PlanAlreadyFinalizedError,
    PlanNotFoundError,
    ProhibitedOverrideError,
    SafetyGateBlockedError,
    ScenarioNotFoundError,
    StaleOrExpiredPlanError,
    TTSApplicationError,
    UnauthorizedOfficialError,
    build_error_response,
    register_exception_handlers,
)
from .middleware import install_middlewares

__all__ = [
    "PROHIBITED_OVERRIDE_QUERY_PARAMS",
    "AppSettings",
    "ForbiddenOfficialRoleError",
    "InvalidPlanStateError",
    "OfficialIdentityMismatchError",
    "PlanAlreadyFinalizedError",
    "PlanNotFoundError",
    "ProhibitedOverrideError",
    "SafetyGateBlockedError",
    "ScenarioNotFoundError",
    "StaleOrExpiredPlanError",
    "TTSApplicationError",
    "UnauthorizedOfficialError",
    "build_error_response",
    "install_middlewares",
    "register_exception_handlers",
]
