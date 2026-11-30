"""Core configuration interface owned by Product (`dev/product`)."""

from __future__ import annotations

from dataclasses import dataclass

from tts_contracts import CONTRACT_VERSION


@dataclass(frozen=True)
class AppSettings:
    """Minimal Phase 00 settings definition; full env loading implemented in PRD-101."""

    service_name: str = "time-to-safety-api"
    contract_version: str = CONTRACT_VERSION
    prototype_mode: bool = True
    api_prefix: str = "/api/v1"
