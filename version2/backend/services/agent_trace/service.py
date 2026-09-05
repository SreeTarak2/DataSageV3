"""
Agent Trace Service
--------------------
Persists end-to-end traces for agent runs so failures can be replayed and
root-caused after the fact.

Each trace records:
- the full tool I/O (observations: tool, result, reasoning summary, timestamps)
- per-LLM-call metadata (model role, model name, latency, success)
- the user query, correlation id, and the prompt/engine versions in effect

This is the debugging counterpart to the audit service: the audit keeps
privacy-preserving summaries (hashed query, no tool I/O), while this service
keeps the full operational trace. Writes are fire-and-forget and never raise.

Usage:
    from services.agent_trace import trace_service

    await trace_service.log_run(
        agent_type="ChatAgent",
        user_id="...",
        dataset_id="...",
        query="...",
        status="success",
        duration_ms=1500.0,
        observations=[{...}],
        llm_calls=[{...}],
        correlation_id="...",
    )
"""

import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from db.database import get_database

logger = logging.getLogger(__name__)

_MAX_QUERY_CHARS = 1000
_MAX_ERROR_CHARS = 500
_MAX_OBSERVATION_CHARS = 4000
_MAX_LLM_CALL_CHARS = 2000


def _truncate(obj: Any, max_chars: int) -> Any:
    """
    Cap a nested object by JSON-serialising and cutting at max_chars.

    Returns the original object when it fits, otherwise a small dict with a
    preview string so the stored document stays valid JSON and debuggable.
    """
    try:
        serialized = json.dumps(obj, default=str)
    except Exception:
        serialized = str(obj)
    if len(serialized) <= max_chars:
        return obj
    return {"_truncated": True, "preview": serialized[:max_chars] + "..."}


class AgentTraceService:
    """Fire-and-forget persistence of full agent run traces."""

    def __init__(self) -> None:
        self._db = None

    @property
    def db(self):
        if self._db is None:
            self._db = get_database()
        return self._db

    async def log_run(
        self,
        *,
        agent_type: str,
        user_id: str,
        dataset_id: str,
        query: str,
        status: str,
        duration_ms: float,
        error: Optional[str] = None,
        tools_used: Optional[list[str]] = None,
        iterations: int = 0,
        observations: Optional[list[dict]] = None,
        llm_calls: Optional[list[dict]] = None,
        correlation_id: str = "",
        prompt_version: str = "",
        engine_version: str = "",
    ) -> str:
        """
        Persist one agent run trace.

        Never raises — failures are logged only. Returns the inserted
        document id, or "" on failure.
        """
        try:
            entry = {
                "timestamp": datetime.now(timezone.utc).replace(tzinfo=None),
                "agent_type": agent_type,
                "user_id": user_id,
                "dataset_id": dataset_id,
                "query": (query or "")[:_MAX_QUERY_CHARS],
                "status": status,
                "duration_ms": round(duration_ms, 2),
                "error": (error or "")[:_MAX_ERROR_CHARS] or None,
                "tools_used": tools_used or [],
                "iterations": iterations,
                "observations": [
                    _truncate(o, _MAX_OBSERVATION_CHARS) for o in (observations or [])
                ],
                "llm_calls": [_truncate(c, _MAX_LLM_CALL_CHARS) for c in (llm_calls or [])],
                "correlation_id": correlation_id,
                "prompt_version": prompt_version,
                "engine_version": engine_version,
            }
            result = await self.db.agent_traces.insert_one(entry)
            return str(result.inserted_id)
        except Exception as e:
            logger.error("Failed to persist agent trace: %s", e)
            return ""

    async def get_by_correlation(self, correlation_id: str, limit: int = 20) -> list[dict]:
        """Fetch all traces for a correlation id (multi-agent RCA)."""
        try:
            cursor = (
                self.db.agent_traces.find({"correlation_id": correlation_id})
                .sort("timestamp", -1)
                .limit(limit)
            )
            return await cursor.to_list(length=limit)
        except Exception as e:
            logger.error("Failed to fetch agent traces: %s", e)
            return []


trace_service = AgentTraceService()