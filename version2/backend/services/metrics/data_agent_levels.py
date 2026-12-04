"""
data_agent_levels — per-autonomy-level product metrics
=======================================================

Implements the measurement half of the L0–L5 data-agent taxonomy
(arXiv:2602.04261): instead of only NL2SQL task accuracy, we track
reliability per level and journey orchestration at L3.

Levels tracked:
  L1  metadata / conversational fast paths (no SQL run)
  L2  SQL analytical answers — by outcome:
        sql_ok | sql_repaired_rule | sql_repaired_llm | sql_fallback | sql_failed
  L3  journey orchestration: next_question_derived | next_question_autorun |
      journey_cell_added

All counters are in-memory (process-local) and emitted as structured logs;
``snapshot()`` gives a point-in-time dict for an admin/debug endpoint.
"""

from __future__ import annotations

import logging
import threading
from collections import Counter
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

# L2 SQL outcomes
ANSWER_OUTCOMES = (
    "metadata_fastpath",
    "conversational_redirect",
    "sql_ok",
    "sql_repaired_rule",
    "sql_repaired_llm",
    "sql_fallback",
    "sql_failed",
)

# L3 journey events
JOURNEY_EVENTS = (
    "next_question_derived",
    "next_question_autorun",
    "journey_cell_added",
    "belief_unverified_skipped",
)

_lock = threading.Lock()
_answer_outcomes: Counter = Counter()
_journey_events: Counter = Counter()
_repair_methods: Counter = Counter()
_last_outcomes: Dict[str, str] = {}  # dataset_id -> last L2 outcome (debug)


def record_answer_outcome(outcome: str, dataset_id: Optional[str] = None) -> None:
    """Record one L1/L2 answer outcome. Unknown outcomes are counted as-is
    but logged at warning so typos surface."""
    if outcome not in ANSWER_OUTCOMES:
        logger.warning(f"[DataAgentMetrics] unknown answer outcome: {outcome!r}")
    with _lock:
        _answer_outcomes[outcome] += 1
        if dataset_id:
            _last_outcomes[dataset_id] = outcome
    logger.info(
        "METRIC data_agent.answer_outcome",
        extra={"metric": "data_agent.answer_outcome", "outcome": outcome, "dataset_id": dataset_id},
    )


def record_journey_event(event: str, project_id: Optional[str] = None) -> None:
    if event not in JOURNEY_EVENTS:
        logger.warning(f"[DataAgentMetrics] unknown journey event: {event!r}")
    with _lock:
        _journey_events[event] += 1
    logger.info(
        "METRIC data_agent.journey_event",
        extra={"metric": "data_agent.journey_event", "event": event, "project_id": project_id},
    )


def record_repair(method: str) -> None:
    """Record how a failed SQL was repaired: rule | llm | fallback | refused."""
    with _lock:
        _repair_methods[method] += 1
    logger.info(
        "METRIC data_agent.repair_method",
        extra={"metric": "data_agent.repair_method", "method": method},
    )


def record_unverified_belief() -> None:
    with _lock:
        _journey_events["belief_unverified_skipped"] += 1
    logger.info(
        "METRIC data_agent.journey_event",
        extra={"metric": "data_agent.journey_event", "event": "belief_unverified_skipped"},
    )


def snapshot() -> Dict[str, Any]:
    """Point-in-time metrics dict."""
    with _lock:
        answers = dict(_answer_outcomes)
        journeys = dict(_journey_events)
        repairs = dict(_repair_methods)
        total_answers = sum(answers.values())
        sql_total = sum(v for k, v in answers.items() if k.startswith("sql_"))
        sql_reliable = answers.get("sql_ok", 0)
        return {
            "l1_l2": {
                "answer_outcomes": answers,
                "total_answers": total_answers,
                "sql_answers": sql_total,
                "sql_success_rate": (sql_reliable / sql_total) if sql_total else None,
                "repair_methods": repairs,
                # fallback = wrong-but-successful risk; refused = honest failure
                "sql_fallback_used": repairs.get("fallback", 0),
                "sql_repair_refused": repairs.get("refused", 0),
            },
            "l3_journey": {
                "events": journeys,
                "next_questions_derived": journeys.get("next_question_derived", 0),
                "next_questions_autorun": journeys.get("next_question_autorun", 0),
                "journey_cells_added": journeys.get("journey_cell_added", 0),
                "autorun_rate": (
                    journeys.get("next_question_autorun", 0) / journeys["next_question_derived"]
                    if journeys.get("next_question_derived")
                    else None
                ),
            },
            "anti_cascade": {
                "beliefs_unverified_skipped": journeys.get("belief_unverified_skipped", 0),
            },
        }


def reset() -> None:
    """Test helper."""
    with _lock:
        _answer_outcomes.clear()
        _journey_events.clear()
        _repair_methods.clear()
        _last_outcomes.clear()
