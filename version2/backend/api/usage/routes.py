"""
Usage Analytics Routes
======================

Read-only endpoints for the user's LLM usage and budget status.

Endpoints:
  - GET /api/v1/usage/summary?days=30 — daily series, totals, per-model split

Data is recorded by ``llm/cost_tracker.py``; this router only aggregates it.
"""

from fastapi import APIRouter, Depends, Query

from api.usage.schemas import UsageSummaryResponse
from services.auth.service import get_current_user
from services.usage import usage_service

router = APIRouter(prefix="/api/v1/usage", tags=["8.5 Usage Analytics"])


@router.get("/summary", response_model=UsageSummaryResponse)
async def get_usage_summary(
    days: int = Query(
        30,
        ge=1,
        le=365,
        description="Number of days to include (1-365)",
    ),
    provider: str | None = Query(
        None,
        min_length=1,
        max_length=40,
        description="Selected BYOK provider whose account limit should be retrieved",
    ),
    current_user: dict = Depends(get_current_user),
):
    """
    Return the authenticated user's LLM usage summary.

    Includes today's spend vs. daily budget, a zero-filled daily series,
    platform vs. BYOK totals, and a per-model breakdown.
    """
    summary = await usage_service.get_summary(
        user_id=current_user["id"],
        days=days,
    )
    summary["provider_limit"] = (
        await usage_service.get_provider_limit(current_user["id"], provider)
        if provider
        else None
    )
    return summary
