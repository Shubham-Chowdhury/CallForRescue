"""API router boundary metadata owned by Product (`dev/product`)."""

from __future__ import annotations

API_V1_ENDPOINTS: tuple[tuple[str, str], ...] = (
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/scenarios"),
    ("POST", "/api/v1/scenarios/run"),
    ("GET", "/api/v1/plans/{plan_id}"),
    ("GET", "/api/v1/plans/{plan_id}/safety"),
    ("POST", "/api/v1/plans/{plan_id}/approval"),
)
