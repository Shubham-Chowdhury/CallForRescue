"""Core configuration for the Time-to-Safety V3.0 Product API (`dev/product`)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from tts_contracts import CONTRACT_VERSION


def _default_fixtures_dir() -> Path:
    return Path(__file__).resolve().parents[3] / "fixtures" / "api"


class AppSettings(BaseSettings):
    """Application settings loaded from `TTS_*` environment variables."""

    model_config = SettingsConfigDict(
        env_prefix="TTS_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "time-to-safety-api"
    contract_version: str = CONTRACT_VERSION
    prototype_mode: bool = True
    allow_live_forecast_publish: bool = False
    default_safety_buffer_minutes: float = Field(default=10.0, ge=0.0, le=60.0)
    api_prefix: str = "/api/v1"
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)
    environment: str = "development"
    log_level: str = "INFO"
    fixtures_dir: Path = Field(default_factory=_default_fixtures_dir)

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: Any) -> Any:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("allow_live_forecast_publish")
    @classmethod
    def _enforce_prototype_publish_guard(cls, value: bool) -> bool:
        if value:
            raise ValueError(
                "allow_live_forecast_publish cannot be enabled in prototype V3.0."
            )
        return value
