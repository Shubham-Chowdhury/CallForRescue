"""Interchangeable LLM Provider interface and Gemini adapter (INT-105).

LLMs are strictly restricted to structured synthesis, reasoning, and multilingual
briefing drafts. They must NEVER invent safety-critical numbers or bypass tools.
"""

from __future__ import annotations

import os
from typing import Protocol, TypeVar, runtime_checkable

from pydantic import BaseModel

TModel = TypeVar("TModel", bound=BaseModel)


@runtime_checkable
class LLMProviderPort(Protocol):
    """Interchangeable structured-output LLM provider protocol."""

    @property
    def provider_name(self) -> str:
        """Identifier of the backing LLM provider."""

    def generate_structured(self, prompt: str, response_model: type[TModel]) -> TModel:
        """Generate a schema-validated Pydantic output from prompt."""


class GeminiLLMProvider:
    """Google Gemini structured-output adapter using google-genai SDK."""

    def __init__(self, model_name: str = "gemini-2.5-flash", api_key: str | None = None) -> None:
        self._model_name = model_name
        self._api_key = api_key or os.getenv("GEMINI_API_KEY")

    @property
    def provider_name(self) -> str:
        return f"gemini:{self._model_name}"

    def generate_structured(self, prompt: str, response_model: type[TModel]) -> TModel:
        """Invoke Gemini with JSON schema response enforcement."""
        if not self._api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured for live GeminiLLMProvider calls.")
        from google import genai  # type: ignore[import-not-found]

        client = genai.Client(api_key=self._api_key)
        response = client.models.generate_content(
            model=self._model_name,
            contents=prompt,
            config={
                "response_mime_type": "application/json",
                "response_schema": response_model,
            },
        )
        return response_model.model_validate_json(response.text)


class DeterministicMockLLMProvider:
    """Offline test double returning pre-registered schema-valid responses."""

    def __init__(self, canned_responses: dict[type[BaseModel], BaseModel] | None = None) -> None:
        self._canned: dict[type[BaseModel], BaseModel] = canned_responses or {}

    @property
    def provider_name(self) -> str:
        return "deterministic-mock-llm"

    def generate_structured(self, prompt: str, response_model: type[TModel]) -> TModel:
        if response_model not in self._canned:
            raise KeyError(f"No canned response registered for {response_model.__name__}")
        return response_model.model_validate(self._canned[response_model].model_dump())
