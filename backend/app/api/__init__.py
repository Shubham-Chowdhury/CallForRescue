"""FastAPI routes package."""

from .interfaces import API_V1_ENDPOINTS
from .routes import router

__all__ = ["API_V1_ENDPOINTS", "router"]
