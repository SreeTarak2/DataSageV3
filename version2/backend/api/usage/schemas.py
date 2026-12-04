"""Response schemas for the usage analytics API."""

from pydantic import BaseModel, Field


class DailyUsage(BaseModel):
    """One day of token/cost usage."""

    date: str
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    cost_cents: float = 0.0
    call_count: int = 0
    byok_call_count: int = 0
    byok_tokens: int = 0
    usage_reported_calls: int = 0
    usage_estimated_calls: int = 0
    cost_reported_calls: int = 0
    cost_estimated_calls: int = 0
    cost_unknown_calls: int = 0
    external_cost_untracked_calls: int = 0
    external_cost_reported_cents: float = 0.0
    external_cost_reported_calls: int = 0


class TodayUsage(DailyUsage):
    """Today's usage plus the user's daily budget context."""

    budget_cents: int = 0
    budget_used_pct: float = 0.0
    blocked: bool = False


class UsageTotals(BaseModel):
    """Aggregated usage across the requested window."""

    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    cost_cents: float = 0.0
    call_count: int = 0
    byok_call_count: int = 0
    byok_tokens: int = 0
    platform_tokens: int = 0
    usage_reported_calls: int = 0
    usage_estimated_calls: int = 0
    cost_reported_calls: int = 0
    cost_estimated_calls: int = 0
    cost_unknown_calls: int = 0
    external_cost_untracked_calls: int = 0
    external_cost_reported_cents: float = 0.0
    external_cost_reported_calls: int = 0


class ModelUsage(BaseModel):
    """Per-model usage breakdown."""

    model_key: str
    provider: str = ""
    model: str
    source: str = Field(..., description="'platform' or 'byok'")
    calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    cost_cents: float = 0.0
    usage_reported_calls: int = 0
    usage_estimated_calls: int = 0
    cost_reported_calls: int = 0
    cost_estimated_calls: int = 0
    cost_unknown_calls: int = 0
    cost_basis: str = "rate_estimate"
    external_cost_reported_cents: float = 0.0
    external_cost_untracked_calls: int = 0
    external_cost_reported_calls: int = 0


class ProviderLimit(BaseModel):
    """Provider-reported account cap or available balance, when readable."""

    provider: str
    status: str
    kind: str = "spend_limit"
    amount: float | None = None
    used: float | None = None
    remaining: float | None = None
    currency: str | None = None
    period: str | None = None
    message: str | None = None


class UsageSummaryResponse(BaseModel):
    """Complete usage summary for the Settings → Usage view."""

    days: int
    start_date: str
    end_date: str
    cost_tracking_enabled: bool
    today: TodayUsage
    provider_limit: ProviderLimit | None = None
    totals: UsageTotals
    daily: list[DailyUsage]
    models: list[ModelUsage]


__all__ = [
    "DailyUsage",
    "TodayUsage",
    "UsageTotals",
    "ModelUsage",
    "ProviderLimit",
    "UsageSummaryResponse",
]
