"""
react — ReAct Agent Prompts
=============================

Prompts used by the shared Reason → Act → Observe → Loop in
agents/base_agent.py.

Versioned under PROMPT_VERSION — registered in prompts/version.py under the
"react.*" keys. When editing a template: update its registry version and add a
changelog entry (see the bump discipline in prompts/version.py).
"""

from __future__ import annotations

from typing import Iterable

from prompts.token_budget import trim_to_token_limit

# Schema is embedded on every ReAct turn — cap it so wide schemas can't
# crowd out the observation summary and the output budget.
_SCHEMA_BUDGET_TOKENS = 600


def get_first_turn_planner_prompt(question: str, schema: str, tools: list[str]) -> str:
    """
    First-turn intent planner: choose the minimal tool set for the first step.

    Registered as ``react.first_turn_planner``.
    """
    tool_list = ", ".join(tools)
    schema = trim_to_token_limit(schema, _SCHEMA_BUDGET_TOKENS, "react_schema")
    return (
        "You are a planning model for a ReAct data agent.\n\n"
        f"User question:\n{question}\n\n"
        f"Dataset schema:\n{schema}\n\n"
        "Task: choose the minimal set of tools needed for the first step.\n"
        f"Available tools: {tool_list}.\n"
        "Return ONLY valid JSON in this format:\n"
        '{"tools": ["<tool_name>"], "reason": "short explanation"}\n\n'
        "Rules:\n"
        "- Return an empty tools array if the question is unanswerable from data."
    )


def get_reasoning_prompt(
    question: str,
    schema: str,
    observation_summary: str,
    tools: list[str],
) -> str:
    """
    Subsequent-turn reasoning: pick the next single tool to call, or DONE.

    Registered as ``react.reasoning``.
    """
    tool_list = ", ".join(tools)
    schema = trim_to_token_limit(schema, _SCHEMA_BUDGET_TOKENS, "react_schema")
    return (
        "You are a reasoning model for a ReAct data agent.\n\n"
        f"User question:\n{question}\n\n"
        f"Dataset schema:\n{schema}\n\n"
        f"Observations so far:\n{observation_summary}\n\n"
        "Task: decide the next single tool to call, or DONE if enough evidence exists.\n"
        f"Available tools: {tool_list}, DONE.\n"
        "Return ONLY the tool name or DONE — no explanation, no JSON, no punctuation.\n"
    )


def get_narrative_synthesis_prompt(query: str, snippets: Iterable[str]) -> str:
    """
    Final answer synthesis from the agents' tool reasoning snippets.

    Registered as ``react.narrative_synthesis``.
    """
    return (
        f"You are a narrative assistant. The user asked: {query}\n\n"
        "Below are concise reasoning snippets and brief results from the agent's tools:\n"
        + "\n".join(snippets)
        + "\n\nProvide a concise, human-facing summary of findings."
    )


__all__ = [
    "get_first_turn_planner_prompt",
    "get_reasoning_prompt",
    "get_narrative_synthesis_prompt",
]