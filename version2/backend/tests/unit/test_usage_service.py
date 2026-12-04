"""Unit tests for the usage analytics service."""

import os
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from core.config import settings
from services.usage.service import UsageService
from api.usage.schemas import UsageSummaryResponse


class _FakeCursor:
    def __init__(self, docs):
        self._docs = list(docs)
        self._iter = iter(self._docs)

    def __aiter__(self):
        self._iter = iter(self._docs)
        return self

    async def __anext__(self):
        try:
            return next(self._iter)
        except StopIteration:
            raise StopAsyncIteration


def _matches(doc: dict, query: dict) -> bool:
    for key, value in query.items():
        if isinstance(value, dict):
            current = doc.get(key, "")
            if "$gte" in value and current < value["$gte"]:
                return False
            if "$lte" in value and current > value["$lte"]:
                return False
        elif doc.get(key) != value:
            return False
    return True


class _FakeCollection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def find(self, query, *args, **kwargs):
        return _FakeCursor(doc for doc in self.docs if _matches(doc, query))

    async def find_one(self, query, *args, **kwargs):
        for doc in self.docs:
            if _matches(doc, query):
                return doc
        return None


class _FakeDB:
    def __init__(self, usage=None):
        self.llm_usage = _FakeCollection(usage)


def _make_service(db: _FakeDB) -> UsageService:
    svc = UsageService()
    svc._db = db
    return svc


@pytest.fixture(autouse=True)
def _budget_settings(monkeypatch):
    monkeypatch.setattr(settings, "LLM_DAILY_BUDGET_CENTS", 500)
    monkeypatch.setattr(settings, "LLM_GLOBAL_DAILY_BUDGET_CENTS", 10000)
    monkeypatch.setattr(settings, "LLM_COST_TRACKING_ENABLED", True)


TODAY = date.today().isoformat()
YESTERDAY = (date.today() - timedelta(days=1)).isoformat()


def _today_doc():
    return {
        "date": TODAY,
        "user_id": "u1",
        "input_tokens": 100,
        "output_tokens": 50,
        "total_tokens": 150,
        "cost_cents": 1.5,
        "call_count": 3,
        "byok_call_count": 1,
        "models_used": {
            "deepseek_v32": {
                "calls": 2,
                "input_tokens": 80,
                "output_tokens": 40,
                "cost_cents": 1.5,
            },
            "byok:mistral:mistral-large": {
                "calls": 1,
                "input_tokens": 20,
                "output_tokens": 10,
                "cost_cents": 0,
            },
        },
        "blocked": False,
    }


def _yesterday_doc():
    return {
        "date": YESTERDAY,
        "user_id": "u1",
        "input_tokens": 200,
        "output_tokens": 100,
        "total_tokens": 300,
        "cost_cents": 2.0,
        "call_count": 2,
        "byok_call_count": 0,
        "models_used": {
            "deepseek_v32": {
                "calls": 2,
                "input_tokens": 200,
                "output_tokens": 100,
                "cost_cents": 2.0,
            },
        },
        "blocked": False,
    }


class TestUsageService:
    async def test_zero_fills_missing_days(self):
        db = _FakeDB(usage=[_today_doc()])
        svc = _make_service(db)

        summary = await svc.get_summary("u1", days=3)

        assert len(summary["daily"]) == 3
        assert summary["daily"][0]["date"] == (
            date.today() - timedelta(days=2)
        ).isoformat()
        assert summary["daily"][0]["total_tokens"] == 0
        assert summary["daily"][0]["cost_cents"] == 0.0
        assert summary["daily"][-1]["date"] == TODAY
        assert summary["daily"][-1]["total_tokens"] == 150

    async def test_aggregates_totals_and_model_split(self):
        db = _FakeDB(usage=[_today_doc(), _yesterday_doc()])
        svc = _make_service(db)

        summary = await svc.get_summary("u1", days=3)
        totals = summary["totals"]

        assert totals["input_tokens"] == 300
        assert totals["output_tokens"] == 150
        assert totals["total_tokens"] == 450
        assert totals["cost_cents"] == 3.5
        assert totals["call_count"] == 5
        assert totals["byok_call_count"] == 1
        assert totals["byok_tokens"] == 30
        assert totals["platform_tokens"] == 420

        models = {m["model_key"]: m for m in summary["models"]}
        assert models["deepseek_v32"]["source"] == "platform"
        assert models["deepseek_v32"]["calls"] == 4
        assert models["deepseek_v32"]["total_tokens"] == 420
        assert models["deepseek_v32"]["cost_cents"] == 3.5

        byok = models["byok:mistral:mistral-large"]
        assert byok["source"] == "byok"
        assert byok["provider"] == "mistral"
        assert byok["model"] == "mistral-large"
        assert byok["total_tokens"] == 30
        assert byok["cost_cents"] == 0

        # Highest-call model first.
        assert summary["models"][0]["model_key"] == "deepseek_v32"

    async def test_today_budget_context(self):
        db = _FakeDB(usage=[_today_doc()])
        svc = _make_service(db)

        summary = await svc.get_summary("u1", days=1)

        assert summary["today"]["cost_cents"] == 1.5
        assert summary["today"]["budget_cents"] == 500
        assert summary["today"]["budget_used_pct"] == 0.3
        assert summary["today"]["blocked"] is False

    async def test_empty_usage_returns_zeros(self):
        svc = _make_service(_FakeDB())

        summary = await svc.get_summary("u1", days=7)

        assert len(summary["daily"]) == 7
        assert summary["totals"]["total_tokens"] == 0
        assert summary["totals"]["cost_cents"] == 0
        assert summary["models"] == []
        assert summary["today"]["total_tokens"] == 0
        assert summary["today"]["budget_used_pct"] == 0.0
        assert summary["cost_tracking_enabled"] is True

    async def test_ignores_other_users(self):
        other = {**_today_doc(), "user_id": "u2"}
        svc = _make_service(_FakeDB(usage=[other, _today_doc()]))

        summary = await svc.get_summary("u1", days=1)

        assert summary["totals"]["total_tokens"] == 150

    async def test_clamps_days_range(self):
        svc = _make_service(_FakeDB())

        low = await svc.get_summary("u1", days=0)
        high = await svc.get_summary("u1", days=9999)

        assert low["days"] == 1
        assert len(low["daily"]) == 1
        assert high["days"] == 365
        assert len(high["daily"]) == 365

    async def test_response_matches_api_schema(self):
        svc = _make_service(
            _FakeDB(
                usage=[_today_doc(), _yesterday_doc()],
            )
        )

        summary = await svc.get_summary("u1", days=3)
        parsed = UsageSummaryResponse(**summary)

        assert parsed.days == 3
        assert parsed.today.cost_cents == 1.5
        assert parsed.totals.total_tokens == 450
        assert len(parsed.daily) == 3
        assert len(parsed.models) == 2
        assert parsed.models[0].source == "platform"
