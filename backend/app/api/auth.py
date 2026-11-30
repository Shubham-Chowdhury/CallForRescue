"""Official authentication and role-authorization dependencies for approval routes."""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request

from app.core import (
    AppSettings,
    ForbiddenOfficialRoleError,
    UnauthorizedOfficialError,
)

from .dependencies import get_settings

AUTHORIZED_APPROVAL_ROLES: frozenset[str] = frozenset(
    {
        "Incident Commander",
        "District Emergency Officer",
        "District Collector",
        "Authorized Official",
    }
)


@dataclass(frozen=True)
class OfficialPrincipal:
    """Server-verified official identity extracted from credential headers."""

    official_id: str
    official_name: str
    official_role: str
    can_approve: bool


def _extract_token(request: Request) -> str | None:
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    header_token = request.headers.get("X-Official-Token", "").strip()
    return header_token or None


def require_authorized_official(
    request: Request,
    settings: Annotated[AppSettings, Depends(get_settings)],
) -> OfficialPrincipal:
    """Authenticate an official token and verify approval role authorization."""
    token = _extract_token(request)
    if not token:
        raise UnauthorizedOfficialError(
            "Missing official authentication credential (Authorization Bearer or X-Official-Token)."
        )

    registry = settings.get_official_token_registry()
    matched_record = None
    for configured_token, record in registry.items():
        if hmac.compare_digest(token, configured_token):
            matched_record = record
            break

    if matched_record is None:
        raise UnauthorizedOfficialError("Invalid or expired official authentication token.")

    principal = OfficialPrincipal(
        official_id=str(matched_record["official_id"]),
        official_name=str(matched_record["official_name"]),
        official_role=str(matched_record["official_role"]),
        can_approve=bool(matched_record.get("can_approve", False)),
    )

    if not principal.can_approve or principal.official_role not in AUTHORIZED_APPROVAL_ROLES:
        raise ForbiddenOfficialRoleError(principal.official_role)

    return principal
