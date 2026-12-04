import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from unittest.mock import AsyncMock, MagicMock

from services.agent_trace.service import AgentTraceService, _truncate


class _FakeInsertResult:
    inserted_id = "trace-123"


class _FakeDB:
    def __init__(self):
        self.agent_traces = MagicMock()
        self.agent_traces.insert_one = AsyncMock(return_value=_FakeInsertResult())


def _make_service(db=None):
    svc = AgentTraceService()
    svc._db = db if db is not None else _FakeDB()
    return svc


class TestAgentTraceService:
    async def test_log_run_persists_full_trace(self):
        db = _FakeDB()
        svc = _make_service(db)

        trace_id = await svc.log_run(
            agent_type="ChatAgent",
            user_id="u1",
            dataset_id="d1",
            query="show me anomalies",
            status="success",
            duration_ms=1234.5,
            tools_used=["sql", "memory"],
            iterations=3,
            observations=[
                {"tool": "sql", "success": True, "result": {"data": [{"a": 1}]}}
            ],
            llm_calls=[{"model_role": "complex_analysis", "success": True}],
            correlation_id="cid-1",
            prompt_version="2026.09.1",
            engine_version="1.0.0",
        )

        assert trace_id == "trace-123"
        db.agent_traces.insert_one.assert_awaited_once()
        entry = db.agent_traces.insert_one.await_args.args[0]
        assert entry["agent_type"] == "ChatAgent"
        assert entry["user_id"] == "u1"
        assert entry["dataset_id"] == "d1"
        assert entry["query"] == "show me anomalies"
        assert entry["status"] == "success"
        assert entry["duration_ms"] == 1234.5
        assert entry["tools_used"] == ["sql", "memory"]
        assert entry["iterations"] == 3
        assert entry["observations"][0]["tool"] == "sql"
        assert entry["llm_calls"][0]["model_role"] == "complex_analysis"
        assert entry["correlation_id"] == "cid-1"
        assert entry["prompt_version"] == "2026.09.1"
        assert entry["engine_version"] == "1.0.0"
        assert entry["error"] is None
        assert "timestamp" in entry

    async def test_log_run_never_raises_on_db_failure(self):
        db = _FakeDB()
        db.agent_traces.insert_one = AsyncMock(side_effect=RuntimeError("db down"))
        svc = _make_service(db)

        trace_id = await svc.log_run(
            agent_type="ChatAgent",
            user_id="u1",
            dataset_id="d1",
            query="q",
            status="error",
            duration_ms=10.0,
            error="boom",
        )

        assert trace_id == ""

    async def test_log_run_truncates_large_observations(self):
        db = _FakeDB()
        svc = _make_service(db)

        await svc.log_run(
            agent_type="ChatAgent",
            user_id="u1",
            dataset_id="d1",
            query="q",
            status="success",
            duration_ms=1.0,
            observations=[{"result": {"data": [{"blob": "x" * 100_000}]}}],
        )

        entry = db.agent_traces.insert_one.await_args.args[0]
        stored = entry["observations"][0]
        assert stored["_truncated"] is True
        assert "preview" in stored

    async def test_log_run_truncates_query_and_error(self):
        db = _FakeDB()
        svc = _make_service(db)

        await svc.log_run(
            agent_type="ChatAgent",
            user_id="u1",
            dataset_id="d1",
            query="q" * 5000,
            status="error",
            duration_ms=1.0,
            error="e" * 5000,
        )

        entry = db.agent_traces.insert_one.await_args.args[0]
        assert len(entry["query"]) <= 1000
        assert len(entry["error"]) <= 500

    async def test_get_by_correlation_returns_traces(self):
        db = _FakeDB()
        fake_trace = {"correlation_id": "cid-1", "agent_type": "ChatAgent"}
        cursor = MagicMock()
        cursor.to_list = AsyncMock(return_value=[fake_trace])
        db.agent_traces.find.return_value.sort.return_value.limit.return_value = cursor
        svc = _make_service(db)

        traces = await svc.get_by_correlation("cid-1")

        assert traces == [fake_trace]

    async def test_get_by_correlation_handles_failure(self):
        db = _FakeDB()
        cursor = MagicMock()
        cursor.to_list = AsyncMock(side_effect=RuntimeError("db down"))
        db.agent_traces.find.return_value.sort.return_value.limit.return_value = cursor
        svc = _make_service(db)

        assert await svc.get_by_correlation("cid-1") == []


class TestTruncate:
    def test_small_object_unchanged(self):
        obj = {"a": 1, "b": [1, 2, 3]}
        assert _truncate(obj, 10_000) == obj

    def test_large_object_truncated(self):
        result = _truncate({"data": "x" * 1000}, 50)
        assert result["_truncated"] is True
        assert len(result["preview"]) <= 60

    def test_unserializable_object_does_not_raise(self):
        class _HugeStr:
            def __str__(self):
                return "x" * 5000

        result = _truncate(_HugeStr(), 50)
        assert result["_truncated"] is True