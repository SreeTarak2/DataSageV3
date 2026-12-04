import logging
from fastapi import APIRouter
from services.feedback.context_store import context_store

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/debug/feedback/memory/{workspace_id}/{user_id}")
async def get_user_memory_debug(workspace_id: str, user_id: str):
    memory = await context_store.get_user_memory(workspace_id, user_id)
    rules = await context_store.get_correction_rules(workspace_id)
    mappings = await context_store.get_metric_mappings(workspace_id)
    events = await context_store.get_recent_events(workspace_id, user_id, limit=20)

    return {
        "memory": memory.model_dump() if memory else None,
        "rules": [r.model_dump() for r in rules],
        "mappings": [m.model_dump() for m in mappings],
        "recent_events": [e.model_dump() for e in events],
    }


@router.get("/api/debug/metrics/data-agent")
async def get_data_agent_metrics():
    """Point-in-time L0-L5 data-agent product metrics (in-memory counters).

    L1/L2 answer reliability (sql_ok vs repaired/fallback/failed) and L3
    journey orchestration (derived vs autorun next questions, journey cells,
    unverified beliefs skipped). Resets on process restart.
    """
    from services.metrics.data_agent_levels import snapshot

    return {"data_agent": snapshot()}
