"""Authentication and role-based authorization for Time-to-Safety V3.0 (INT-106).

Secrets are read strictly from backend environment configuration. Request-supplied
official_id and official_role fields are never trusted without matching the
server-authenticated OfficialPrincipal.
"""

from __future__ import annotations

import hmac
import json
import os
from dataclasses import dataclass

AUTHORIZED_APPROVAL_ROLES: frozenset[str] = frozenset(
    {
        "Incident Commander",
        "District Emergency Officer",
        "District Collector",
        "Authorized Official",
    }
)


class AuthError(Exception):
    """Structured authentication or authorization failure."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


@dataclass(frozen=True)
class AuthenticatedPrincipal:
    """Server-verified official identity."""

    official_id: str
    official_name: str
    official_role: str
    can_approve: bool


class TokenAuthenticator:
    """Validates bearer/header tokens against env-configured or demo registry."""

    def __init__(self, token_registry: dict[str, dict[str, object]] | None = None) -> None:
        self._registry = token_registry if token_registry is not None else self._load_from_env()

    @staticmethod
    def _load_from_env() -> dict[str, dict[str, object]]:
        raw = os.getenv("TTS_OFFICIAL_TOKENS_JSON", "").strip()
        if raw:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        if os.getenv("TTS_ENABLE_LOCAL_DEMO_AUTH", "false").lower() == "true":
            # Explicitly opt-in local demo token for development only; never active by default.
            demo_token = os.getenv("TTS_LOCAL_DEMO_TOKEN", "dev-demo-official-token")
            return {
                demo_token: {
                    "official_id": "OFF-DEMO-01",
                    "official_name": "Local Demo Commander",
                    "official_role": "Incident Commander",
                    "can_approve": True,
                }
            }
        return {}

    def authenticate_approval_official(self, token: str | None) -> AuthenticatedPrincipal:
        """Authenticate token and enforce AUTHORIZED_APPROVAL_ROLES."""
        if not token or not token.strip():
            raise AuthError(
                401,
                "UNAUTHORIZED_OFFICIAL",
                "Missing authentication token for official approval.",
            )

        cleaned = token.strip()
        if cleaned.lower().startswith("bearer "):
            cleaned = cleaned[7:].strip()

        matched: dict[str, object] | None = None
        for configured_token, record in self._registry.items():
            if hmac.compare_digest(cleaned, configured_token):
                matched = record
                break

        if matched is None:
            raise AuthError(
                401,
                "INVALID_OFFICIAL_TOKEN",
                "Invalid or unrecognized official authentication token.",
            )

        principal = AuthenticatedPrincipal(
            official_id=str(matched["official_id"]),
            official_name=str(matched["official_name"]),
            official_role=str(matched["official_role"]),
            can_approve=bool(matched.get("can_approve", False)),
        )
        if not principal.can_approve or principal.official_role not in AUTHORIZED_APPROVAL_ROLES:
            raise AuthError(
                403,
                "FORBIDDEN_OFFICIAL_ROLE",
                f"Role '{principal.official_role}' is not authorized to approve plans.",
            )
        return principal
