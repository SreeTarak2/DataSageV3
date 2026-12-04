"""
LLM Cost Tracking & Budget Enforcement Service
================================================

Tracks LLM token usage and costs per user per day in MongoDB.
Provides a circuit breaker to prevent cost explosion from runaway
LLM calls or abuse.

Configuration via environment variables (core/config.py):
    LLM_DAILY_BUDGET_CENTS: Maximum daily LLM spend per user (default: 500 = $5.00)
    LLM_GLOBAL_DAILY_BUDGET_CENTS: Maximum total daily LLM spend (default: 10000 = $100)
    LLM_COST_TRACKING_ENABLED: Toggle tracking (default: true)

Cost rates are sourced from core/config.py OPENROUTER_MODELS config.
"""

import logging
import hashlib
import math
import re
from datetime import datetime, date
from typing import Dict, Optional
from core.config import settings
from db.database import get_database

logger = logging.getLogger(__name__)

def estimate_cost_cents(
    model_key: str, input_tokens: int, output_tokens: int
) -> Optional[float]:
    """
    Estimate the cost of an LLM call in cents.

    Args:
        model_key: Model config key (e.g., 'deepseek_v32')
        input_tokens: Number of input (prompt) tokens
        output_tokens: Number of output (completion) tokens

    Returns:
        Estimated USD cents, or ``None`` when no configured rate exists.
    """
    model = settings.OPENROUTER_MODELS.get(model_key, {})
    if model_key == "openrouter_free":
        input_rate = output_rate = 0.0
    else:
        match = re.fullmatch(r"\s*\$?([0-9]+(?:\.[0-9]+)?)\s*/\s*\$?([0-9]+(?:\.[0-9]+)?)\s*", model.get("cost", ""))
        if not match:
            return None
        # Config rates are USD per million tokens; storage and budgets use cents.
        input_rate, output_rate = (float(value) for value in match.groups())
    cost_usd = (input_tokens / 1_000_000) * input_rate + (
        output_tokens / 1_000_000
    ) * output_rate
    return round(cost_usd * 100, 6)


class CostTracker:
    """
    Tracks and enforces LLM usage budgets per user and globally.

    Uses MongoDB for persistence (survives restarts) with in-memory cache
    for performance. Budgets reset daily (based on UTC date).
    """

    def __init__(self):
        self._db = None
        self._daily_budget_cents = 500  # $5/user/day default
        self._global_daily_budget_cents = 10000  # $100 total/day default
        self._enabled = True

    # ── Configuration (called at startup from settings) ──────────────────────

    def configure(
        self,
        daily_budget_cents: int = 500,
        global_daily_budget_cents: int = 10000,
        enabled: bool = True,
    ):
        self._daily_budget_cents = daily_budget_cents
        self._global_daily_budget_cents = global_daily_budget_cents
        self._enabled = enabled
        logger.info(
            f"CostTracker configured: {daily_budget_cents}c/user/day, "
            f"{global_daily_budget_cents}c global/day, enabled={enabled}"
        )

    @property
    def db(self):
        if self._db is None:
            self._db = get_database()
        return self._db

    # ── Internal helpers ─────────────────────────────────────────────────────

    def _today_str(self) -> str:
        return date.today().isoformat()

    async def _get_usage_record(self, date_str: str, user_id: str) -> Dict:
        """Get or create a daily usage record for a user."""
        db = self.db
        record = await db.llm_usage.find_one({"date": date_str, "user_id": user_id})
        if not record:
            record = {
                "date": date_str,
                "user_id": user_id,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "cost_cents": 0.0,
                "call_count": 0,
                "models_used": {},
                "blocked": False,
            }
        return record

    async def _get_global_usage_record(self, date_str: str) -> Dict:
        """Get or create the global daily usage record."""
        db = self.db
        record = await db.llm_usage_global.find_one({"date": date_str})
        if not record:
            record = {
                "date": date_str,
                "input_tokens": 0,
                "output_tokens": 0,
                "total_tokens": 0,
                "cost_cents": 0.0,
                "call_count": 0,
            }
        return record

    # ── Public API ───────────────────────────────────────────────────────────

    async def record_usage(
        self,
        user_id: str,
        model_key: str,
        input_tokens: int,
        output_tokens: int,
        role: str = "unknown",
        source: str = "platform",
        usage_source: str = "tokenizer_estimate",
        provider_cost_usd: Optional[float] = None,
    ) -> Dict:
        """
        Record an LLM API call's token usage and return updated budget info.

        Args:
            user_id: The authenticated user's ID
            model_key: Model config key (e.g., 'deepseek_v32')
            input_tokens: Prompt tokens used
            output_tokens: Completion tokens generated
            role: The task role (e.g., 'chat_streaming', 'kpi_suggestion')
            source: 'platform' for OpenRouter calls (deducts from budget) or
                    'byok' for user-provided keys (analytics only, no deduction)

        Returns:
            Dict with keys:
                - recorded: Whether recording succeeded
                - cost_cents: Cost of this call in cents
                - user_daily_cost_cents: Total user cost today
                - user_daily_budget_cents: User budget cap
                - global_daily_cost_cents: Total global cost today
                - global_daily_budget_cents: Global budget cap
                - user_blocked: Whether user budget is exceeded
                - global_blocked: Whether global budget is exceeded
        """
        if not self._enabled:
            return {
                "recorded": False,
                "cost_cents": 0,
                "user_daily_cost_cents": 0,
                "user_blocked": False,
                "global_blocked": False,
            }

        today = self._today_str()
        total_tokens = input_tokens + output_tokens

        model_path_key = "m_" + hashlib.sha256(model_key.encode("utf-8")).hexdigest()
        estimated_cost = estimate_cost_cents(model_key, input_tokens, output_tokens)
        has_reported_cost = (
            isinstance(provider_cost_usd, (int, float))
            and math.isfinite(provider_cost_usd)
            and provider_cost_usd >= 0
        )
        if source == "byok":
            cost_cents = 0.0  # BYOK is external spend, never platform spend.
            cost_source = (
                "external_reported" if has_reported_cost
                else "external_not_included"
            )
        elif has_reported_cost:
            cost_cents = round(provider_cost_usd * 100, 6)
            cost_source = "provider_reported"
        else:
            cost_cents = estimated_cost or 0.0
            cost_source = "rate_estimate" if estimated_cost is not None else "unknown"

        try:
            db = self.db

            # ── Build update payload ──
            # Always track tokens and call count. Only track cost for platform calls.
            update_inc = {
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
                "total_tokens": total_tokens,
                "call_count": 1,
                f"models_used.{model_path_key}.calls": 1,
                f"models_used.{model_path_key}.input_tokens": input_tokens,
                f"models_used.{model_path_key}.output_tokens": output_tokens,
                f"models_used.{model_path_key}.cost_cents": cost_cents,
            }
            update_set_on_insert = {
                f"models_used.{model_path_key}.model_key": model_key,
                f"models_used.{model_path_key}.source": source,
            }

            usage_counter = (
                "usage_reported_calls"
                if usage_source == "provider_reported"
                else "usage_estimated_calls"
            )
            update_inc[usage_counter] = 1
            update_inc[f"models_used.{model_path_key}.{usage_counter}"] = 1
            if cost_source == "provider_reported":
                update_inc["cost_reported_calls"] = 1
                update_inc[f"models_used.{model_path_key}.cost_reported_calls"] = 1
            elif cost_source == "rate_estimate":
                update_inc["cost_estimated_calls"] = 1
                update_inc[f"models_used.{model_path_key}.cost_estimated_calls"] = 1
            elif cost_source == "unknown":
                update_inc["cost_unknown_calls"] = 1
                update_inc[f"models_used.{model_path_key}.cost_unknown_calls"] = 1

            # Track BYOK-specific call count separately
            if source == "byok":
                update_inc["byok_call_count"] = 1
                update_inc[
                    f"models_used.{model_path_key}.external_cost_untracked_calls"
                ] = 0
                if has_reported_cost:
                    external_cost_cents = round(provider_cost_usd * 100, 6)
                    update_inc["external_cost_reported_cents"] = external_cost_cents
                    update_inc["external_cost_reported_calls"] = 1
                    update_inc[
                        f"models_used.{model_path_key}.external_cost_reported_cents"
                    ] = external_cost_cents
                else:
                    update_inc["external_cost_untracked_calls"] = 1
                    update_inc[
                        f"models_used.{model_path_key}.external_cost_untracked_calls"
                    ] = 1
                update_inc["cost_cents"] = 0  # No cost deduction for BYOK
            else:
                update_inc["cost_cents"] = cost_cents

            # ── Update user-level record ──
            await db.llm_usage.update_one(
                {"date": today, "user_id": user_id},
                {
                    "$inc": update_inc,
                    "$setOnInsert": update_set_on_insert,
                },
                upsert=True,
            )

            # ── Update global record (only for platform calls — BYOK doesn't
            #    affect platform-wide budgets) ──
            if source != "byok":
                await db.llm_usage_global.update_one(
                    {"date": today},
                    {
                        "$inc": {
                            "input_tokens": input_tokens,
                            "output_tokens": output_tokens,
                            "total_tokens": total_tokens,
                            "cost_cents": cost_cents,
                            "call_count": 1,
                        },
                    },
                    upsert=True,
                )

            # ── Fetch updated totals ──
            user_record = await self._get_usage_record(today, user_id)

            user_daily_cost = user_record.get("cost_cents", 0)

            # ── Check budgets (only for platform calls) ──
            user_blocked = False
            global_blocked = False

            if source != "byok":
                global_record = await self._get_global_usage_record(today)
                global_daily_cost = global_record.get("cost_cents", 0)

                user_blocked = user_daily_cost >= self._daily_budget_cents
                global_blocked = global_daily_cost >= self._global_daily_budget_cents

                # If user is now blocked, mark it
                if user_blocked:
                    await db.llm_usage.update_one(
                        {"date": today, "user_id": user_id},
                        {"$set": {"blocked": True}},
                    )

                logger.info(
                    f"[CostTracker] User {user_id[:8]}... | "
                    f"{model_key} | "
                    f"{input_tokens} in + {output_tokens} out = {total_tokens}T | "
                    f"${cost_cents / 100:.6f} this call ({cost_source}) | "
                    f"${user_daily_cost / 100:.4f} user today / ${self._daily_budget_cents / 100:.2f} cap | "
                    f"${global_daily_cost / 100:.4f} global today / ${self._global_daily_budget_cents / 100:.2f} cap"
                )
            else:
                logger.info(
                    f"[CostTracker] BYOK — User {user_id[:8]}... | "
                    f"{model_key} | "
                    f"{input_tokens} in + {output_tokens} out = {total_tokens}T | "
                    "(analytics only, no budget deduction)"
                )

            return {
                "recorded": True,
                "cost_cents": cost_cents,
                "user_daily_cost_cents": user_daily_cost,
                "user_daily_budget_cents": self._daily_budget_cents,
                "global_daily_cost_cents": 0 if source == "byok" else global_record.get("cost_cents", 0),
                "global_daily_budget_cents": self._global_daily_budget_cents,
                "source": source,
                "user_blocked": user_blocked,
                "global_blocked": global_blocked,
            }

        except Exception as e:
            logger.error(f"[CostTracker] Failed to record usage: {e}")
            return {
                "recorded": False,
                "cost_cents": cost_cents,
                "user_daily_cost_cents": 0,
                "user_blocked": False,
                "global_blocked": False,
                "error": str(e),
            }

    async def check_budget(self, user_id: str) -> Dict:
        """
        Check if a user still has budget for LLM calls.

        Returns:
            Dict with keys:
                - allowed: True if within budgets
                - user_daily_cost_cents: User's spend today
                - user_daily_budget_cents: User's cap
                - global_daily_cost_cents: Global spend today
                - global_daily_budget_cents: Global cap
                - reason: Explanation if blocked
        """
        if not self._enabled:
            return {"allowed": True, "reason": "cost_tracking_disabled"}

        today = self._today_str()

        try:
            user_record = await self._get_usage_record(today, user_id)
            global_record = await self._get_global_usage_record(today)

            user_daily_cost = user_record.get("cost_cents", 0)
            global_daily_cost = global_record.get("cost_cents", 0)

            if user_daily_cost >= self._daily_budget_cents:
                return {
                    "allowed": False,
                    "user_daily_cost_cents": user_daily_cost,
                    "user_daily_budget_cents": self._daily_budget_cents,
                    "global_daily_cost_cents": global_daily_cost,
                    "global_daily_budget_cents": self._global_daily_budget_cents,
                    "reason": f"User daily budget exceeded: ${user_daily_cost / 100:.2f} spent of ${self._daily_budget_cents / 100:.2f} cap",
                }

            if global_daily_cost >= self._global_daily_budget_cents:
                return {
                    "allowed": False,
                    "user_daily_cost_cents": user_daily_cost,
                    "user_daily_budget_cents": self._daily_budget_cents,
                    "global_daily_cost_cents": global_daily_cost,
                    "global_daily_budget_cents": self._global_daily_budget_cents,
                    "reason": f"Global daily budget exceeded: ${global_daily_cost / 100:.2f} spent of ${self._global_daily_budget_cents / 100:.2f} cap",
                }

            return {
                "allowed": True,
                "user_daily_cost_cents": user_daily_cost if user_record.get("cost_cents") else 0,
                "user_daily_budget_cents": self._daily_budget_cents,
                "global_daily_cost_cents": global_daily_cost if global_record.get("cost_cents") else 0,
                "global_daily_budget_cents": self._global_daily_budget_cents,
            }

        except Exception as e:
            logger.error(f"[CostTracker] Budget check failed: {e}")
            # Fail open — allow the call if tracking is broken
            return {"allowed": True, "reason": "budget_check_failed", "error": str(e)}

    async def get_user_usage(self, user_id: str, days: int = 7) -> Dict:
        """
        Get usage summary for a user over the last N days.

        Args:
            user_id: User ID to query
            days: Number of days of history to return

        Returns:
            Dict with daily usage records and totals
        """
        try:
            db = self.db
            from datetime import timedelta

            start_date = (date.today() - timedelta(days=days - 1)).isoformat()
            cursor = db.llm_usage.find(
                {"user_id": user_id, "date": {"$gte": start_date}}
            ).sort("date", -1)

            daily_records = []
            totals = {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0, "cost_cents": 0, "call_count": 0}

            async for record in cursor:
                record.pop("_id", None)
                daily_records.append(record)
                for key in totals:
                    totals[key] += record.get(key, 0)

            return {
                "user_id": user_id,
                "daily_records": daily_records,
                "totals": totals,
                "days": days,
            }

        except Exception as e:
            logger.error(f"[CostTracker] Failed to get user usage: {e}")
            return {"error": str(e)}


# Singleton instance
cost_tracker = CostTracker()
