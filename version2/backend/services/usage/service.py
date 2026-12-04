"""
Usage Analytics Service
=======================

Aggregates LLM usage records from MongoDB (``llm_usage``) into a summary
that the Settings → Usage UI can render.

Data is written by ``llm/cost_tracker.py`` on every LLM call:
  - platform calls: tokens + estimated cost (deducted from daily budget)
  - BYOK calls: tokens + call count (analytics only, zero cost)

Usage records identify provider-reported values, tokenizer estimates, and
external BYOK charges that are not included in DataSage platform cost.
"""

import logging
from datetime import date, timedelta

import httpx

from core.config import settings
from db.database import get_database
from db.models.user_api_key import SUPPORTED_PROVIDERS
from services.api_keys import api_key_service

MAX_DAYS = 365


class UsageService:
    """Builds per-user LLM usage summaries from the cost tracker's records."""

    def __init__(self):
        self._db = None

    @property
    def db(self):
        if self._db is None:
            self._db = get_database()
        return self._db

    async def get_summary(self, user_id: str, days: int = 30) -> dict:
        """
        Return a per-user usage summary for the last ``days`` days.

        The response always contains a continuous daily series (missing days
        are zero-filled) so charts don't have gaps.
        """
        days = max(1, min(int(days), MAX_DAYS))
        end = date.today()
        start = end - timedelta(days=days - 1)
        start_str = start.isoformat()
        end_str = end.isoformat()

        usage_by_date: dict[str, dict] = {}
        cursor = self.db.llm_usage.find(
            {"user_id": user_id, "date": {"$gte": start_str, "$lte": end_str}}
        )
        async for doc in cursor:
            usage_by_date[doc.get("date", "")] = doc

        daily: list[dict] = []
        totals = {
            "input_tokens": 0,
            "output_tokens": 0,
            "total_tokens": 0,
            "cost_cents": 0.0,
            "call_count": 0,
            "byok_call_count": 0,
            "byok_tokens": 0,
            "usage_reported_calls": 0,
            "usage_estimated_calls": 0,
            "cost_reported_calls": 0,
            "cost_estimated_calls": 0,
            "cost_unknown_calls": 0,
            "external_cost_untracked_calls": 0,
            "external_cost_reported_cents": 0.0,
            "external_cost_reported_calls": 0,
        }
        models: dict[str, dict] = {}

        for offset in range(days):
            day_str = (start + timedelta(days=offset)).isoformat()
            doc = usage_by_date.get(day_str, {})
            models_used = doc.get("models_used") or {}

            byok_tokens = 0
            for stored_key, stats in models_used.items():
                if not isinstance(stats, dict):
                    continue
                model_key = stats.get("model_key") or stored_key
                source = stats.get("source") or (
                    "byok" if model_key.startswith("byok:") else "platform"
                )
                if source == "byok":
                    byok_tokens += int(stats.get("input_tokens", 0) or 0)
                    byok_tokens += int(stats.get("output_tokens", 0) or 0)
                self._accumulate_model(models, model_key, stats, source)

            legacy_platform_calls = max(
                0,
                int(doc.get("call_count", 0) or 0)
                - int(doc.get("byok_call_count", 0) or 0),
            )

            entry = {
                "date": day_str,
                "input_tokens": int(doc.get("input_tokens", 0) or 0),
                "output_tokens": int(doc.get("output_tokens", 0) or 0),
                "total_tokens": int(doc.get("total_tokens", 0) or 0),
                "cost_cents": float(doc.get("cost_cents", 0) or 0),
                "call_count": int(doc.get("call_count", 0) or 0),
                "byok_call_count": int(doc.get("byok_call_count", 0) or 0),
                "byok_tokens": byok_tokens,
                "usage_reported_calls": int(doc.get("usage_reported_calls", 0) or 0),
                "usage_estimated_calls": int(
                    doc.get("usage_estimated_calls", doc.get("call_count", 0)) or 0
                ),
                "cost_reported_calls": int(doc.get("cost_reported_calls", 0) or 0),
                "cost_estimated_calls": int(
                    doc.get("cost_estimated_calls", legacy_platform_calls) or 0
                ),
                "cost_unknown_calls": int(doc.get("cost_unknown_calls", 0) or 0),
                "external_cost_untracked_calls": int(
                    doc.get("external_cost_untracked_calls", doc.get("byok_call_count", 0)) or 0
                ),
                "external_cost_reported_cents": float(
                    doc.get("external_cost_reported_cents", 0) or 0
                ),
                "external_cost_reported_calls": int(
                    doc.get("external_cost_reported_calls", 0) or 0
                ),
            }
            daily.append(entry)

            for key in (
                "input_tokens",
                "output_tokens",
                "total_tokens",
                "call_count",
                "byok_call_count",
                "byok_tokens",
                "usage_reported_calls",
                "usage_estimated_calls",
                "cost_reported_calls",
                "cost_estimated_calls",
                "cost_unknown_calls",
                "external_cost_untracked_calls",
                "external_cost_reported_calls",
            ):
                totals[key] += entry[key]
            totals["cost_cents"] += entry["cost_cents"]
            totals["external_cost_reported_cents"] += entry["external_cost_reported_cents"]

        today = daily[-1] if daily else {
            "date": end_str,
            "input_tokens": 0,
            "output_tokens": 0,
            "total_tokens": 0,
            "cost_cents": 0.0,
            "call_count": 0,
            "byok_call_count": 0,
            "byok_tokens": 0,
            "usage_reported_calls": 0,
            "usage_estimated_calls": 0,
            "cost_reported_calls": 0,
            "cost_estimated_calls": 0,
            "cost_unknown_calls": 0,
            "external_cost_untracked_calls": 0,
            "external_cost_reported_cents": 0.0,
            "external_cost_reported_calls": 0,
        }

        budget_cents = settings.LLM_DAILY_BUDGET_CENTS
        today = {
            **today,
            "budget_cents": budget_cents,
            "budget_used_pct": self._percent(today["cost_cents"], budget_cents),
            "blocked": bool(usage_by_date.get(end_str, {}).get("blocked", False)),
        }

        totals["platform_tokens"] = max(0, totals["total_tokens"] - totals["byok_tokens"])

        return {
            "days": days,
            "start_date": start_str,
            "end_date": end_str,
            "cost_tracking_enabled": settings.LLM_COST_TRACKING_ENABLED,
            "today": today,
            "totals": totals,
            "daily": daily,
            "models": sorted(
                models.values(),
                key=lambda item: (item["calls"], item["total_tokens"]),
                reverse=True,
            ),
        }

    async def get_provider_limit(self, user_id: str, provider: str) -> dict:
        """Read the selected provider's account limit using that user's saved key."""
        provider = provider.lower().strip()
        result = {
            "provider": provider,
            "status": "unavailable",
            "kind": "spend_limit",
            "amount": None,
            "used": None,
            "remaining": None,
            "currency": None,
            "period": None,
            "message": None,
        }

        if provider not in SUPPORTED_PROVIDERS:
            result.update(status="unsupported", message="This provider is not supported.")
            return result

        key_info = await api_key_service.get_decrypted_key(user_id, provider)
        if not key_info:
            result.update(
                status="not_configured",
                message=f"No active {provider} API key is saved.",
            )
            return result

        api_key = key_info["api_key"]
        headers = {"Authorization": f"Bearer {api_key}"}
        url = None
        if provider == "openai":
            url = "https://api.openai.com/v1/organization/spend_limit"
        elif provider == "anthropic":
            url = "https://api.anthropic.com/v1/organizations/spend_limits"
            headers = {
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "anthropic-beta": "spend-limit-reads-2026-09-26",
            }
        elif provider == "mistral":
            url = "https://api.mistral.ai/v1/admin/spend-limit"
        elif provider == "deepseek":
            url = "https://api.deepseek.com/user/balance"
            result["kind"] = "balance"
        else:
            result.update(
                status="unsupported",
                message="This provider does not document an account-limit endpoint for this API key type.",
            )
            return result

        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
                response = await client.get(
                    url,
                    headers=headers,
                    params={"scope_type[]": ["organization", "usage_tier"]}
                    if provider == "anthropic"
                    else None,
                )
            if response.status_code in (401, 403):
                result.update(
                    status="permission_required",
                    message=(
                        "This provider key cannot read account billing limits. "
                        "The provider may require an organization or admin credential."
                    ),
                )
                return result
            if response.status_code == 404:
                result.update(
                    status="unsupported",
                    message="The provider does not expose this account-limit endpoint for the saved key.",
                )
                return result
            response.raise_for_status()
            payload = response.json()
            if not isinstance(payload, dict):
                result.update(
                    status="unavailable",
                    message="The provider returned an unreadable account-limit response.",
                )
                return result

            if provider == "openai":
                amount_cents = payload.get("threshold_amount")
                result.update(
                    status="available" if amount_cents is not None else "no_limit",
                    amount=(float(amount_cents) / 100) if amount_cents is not None else None,
                    currency=(payload.get("currency") or "USD").upper(),
                    period=payload.get("interval"),
                    message=(None if amount_cents is not None else "No organization spend limit is configured."),
                )
            elif provider == "anthropic":
                limits = payload.get("data") or []
                if not isinstance(limits, list):
                    result.update(
                        status="unavailable",
                        message="The provider returned an unreadable account-limit response.",
                    )
                    return result
                org_limit = next(
                    (
                        item
                        for item in limits
                        if isinstance(item, dict)
                        and isinstance(item.get("scope"), dict)
                        and item["scope"].get("type") == "organization"
                    ),
                    None,
                )
                if org_limit is None:
                    org_limit = next(
                        (
                            item
                            for item in limits
                            if isinstance(item, dict)
                            and isinstance(item.get("scope"), dict)
                            and item["scope"].get("type") == "usage_tier"
                        ),
                        None,
                    )
                if not org_limit:
                    result.update(
                        status="no_limit",
                        message="No organization-level spend limit was returned for this key.",
                    )
                else:
                    minor_amount = org_limit.get("amount")
                    result.update(
                        status="available" if minor_amount is not None else "no_limit",
                        amount=(float(minor_amount) / 100) if minor_amount is not None else None,
                        currency=(org_limit.get("currency") or "USD").upper(),
                        period=org_limit.get("period"),
                        message=(None if minor_amount is not None else "No numeric organization spend cap is configured."),
                    )
            elif provider == "mistral":
                limits = payload.get("limits") or {}
                if not isinstance(limits, dict):
                    result.update(
                        status="unavailable",
                        message="The provider returned an unreadable account-limit response.",
                    )
                    return result
                completion = limits.get("completion") or {}
                if not isinstance(completion, dict):
                    result.update(
                        status="unavailable",
                        message="The provider returned an unreadable account-limit response.",
                    )
                    return result
                amount = completion.get("usage_limit")
                used = completion.get("usage")
                result.update(
                    status="available" if amount is not None else "no_limit",
                    amount=amount,
                    used=used,
                    remaining=max(0, float(amount) - float(used or 0)) if amount is not None else None,
                    currency=(limits.get("currency") or "USD").upper(),
                    period="monthly",
                    message=(None if amount is not None else "The provider reports no configured monthly usage limit."),
                )
            else:  # DeepSeek returns available prepaid/granted balance, not a spend cap.
                balances = payload.get("balance_infos") or []
                if not isinstance(balances, list):
                    result.update(
                        status="unavailable",
                        message="The provider returned an unreadable balance response.",
                    )
                    return result
                balances = [item for item in balances if isinstance(item, dict)]
                balance = next((item for item in balances if item.get("currency") == "USD"), None)
                if balance is None and balances:
                    balance = balances[0]
                if not balance:
                    result.update(status="unavailable", message="The provider returned no balance data.")
                else:
                    result.update(
                        status="available",
                        amount=float(balance.get("total_balance") or 0),
                        remaining=float(balance.get("total_balance") or 0),
                        currency=(balance.get("currency") or "USD").upper(),
                        period=None,
                        message="Available account balance; this is not a spend cap.",
                    )
        except httpx.TimeoutException:
            result.update(status="unavailable", message="The provider limit request timed out.")
        except httpx.HTTPStatusError as exc:
            logger.info(
                "Provider limit lookup failed for %s: HTTP %s",
                provider,
                exc.response.status_code,
            )
            result.update(status="unavailable", message="The provider could not return account-limit data.")
        except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError) as exc:
            logger.info(
                "Provider limit lookup failed for %s: %s",
                provider,
                type(exc).__name__,
            )
            result.update(
                status="unavailable",
                message="The provider returned an unreadable account-limit response.",
            )

        return result

    @staticmethod
    def _accumulate_model(
        models: dict[str, dict], model_key: str, stats: dict, source: str = "platform"
    ) -> None:
        if source == "byok" or model_key.startswith("byok:"):
            parts = model_key.split(":", 2)
            provider = parts[1] if len(parts) > 1 else ""
            model = parts[2] if len(parts) > 2 else model_key
            source = "byok"
        else:
            provider = ""
            model = model_key
            source = "platform"

        entry = models.setdefault(
            model_key,
            {
                "model_key": model_key,
                "provider": provider,
                "model": model,
                "source": source,
                "calls": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "cost_cents": 0.0,
                "usage_reported_calls": 0,
                "usage_estimated_calls": 0,
                "cost_reported_calls": 0,
                "cost_estimated_calls": 0,
                "cost_unknown_calls": 0,
                "external_cost_reported_cents": 0.0,
                "external_cost_untracked_calls": 0,
                "external_cost_reported_calls": 0,
            },
        )
        entry["calls"] += int(stats.get("calls", 0) or 0)
        entry["input_tokens"] += int(stats.get("input_tokens", 0) or 0)
        entry["output_tokens"] += int(stats.get("output_tokens", 0) or 0)
        entry["total_tokens"] += int(stats.get("input_tokens", 0) or 0) + int(
            stats.get("output_tokens", 0) or 0
        )
        entry["cost_cents"] += float(stats.get("cost_cents", 0) or 0)
        calls = int(stats.get("calls", 0) or 0)
        entry["usage_reported_calls"] += int(stats.get("usage_reported_calls", 0) or 0)
        entry["usage_estimated_calls"] += int(
            stats.get("usage_estimated_calls", calls) or 0
        )
        entry["cost_reported_calls"] += int(stats.get("cost_reported_calls", 0) or 0)
        entry["cost_estimated_calls"] += int(stats.get("cost_estimated_calls", 0) or 0)
        entry["cost_unknown_calls"] += int(stats.get("cost_unknown_calls", 0) or 0)
        if source == "byok":
            entry["external_cost_reported_cents"] += float(
                stats.get("external_cost_reported_cents", 0) or 0
            )
            entry["external_cost_reported_calls"] = entry.get(
                "external_cost_reported_calls", 0
            ) + int(stats.get("external_cost_reported_calls", 0) or 0)
            entry["external_cost_untracked_calls"] = entry.get(
                "external_cost_untracked_calls", 0
            ) + int(stats.get("external_cost_untracked_calls", calls) or 0)
            entry["cost_basis"] = (
                "external_reported"
                if entry["external_cost_reported_calls"] and not entry["external_cost_untracked_calls"]
                else "external_mixed"
                if entry["external_cost_reported_calls"]
                else "external_not_included"
            )
        elif entry["cost_unknown_calls"]:
            entry["cost_basis"] = "unknown"
        elif entry["cost_reported_calls"] and entry["cost_estimated_calls"]:
            entry["cost_basis"] = "mixed"
        elif entry["cost_reported_calls"]:
            entry["cost_basis"] = "provider_reported"
        else:
            entry["cost_basis"] = "rate_estimate"

    @staticmethod
    def _percent(spent: float, budget: int) -> float:
        if not budget or budget <= 0:
            return 0.0
        return round(min(spent / budget * 100, 999.9), 1)


usage_service = UsageService()
