"""
version — Prompt Versioning & Changelog
=========================================

Every prompt template in the codebase is registered in ``PROMPT_REGISTRY``
with the version in which it was last changed, and every shipped version is
documented in ``PROMPT_CHANGELOG`` (newest first).

``settings.PROMPT_VERSION`` (core/config.py) is the single source of truth for
the currently shipped prompt set. Agent runs stamp it onto every persisted
trace and audit record (see agents/base_agent.py and services/agent_trace),
so a behaviour change can always be correlated back to the exact prompt
version that produced it.

Bump discipline:
1. Edit the prompt template.
2. Update its entry in ``PROMPT_REGISTRY`` with the new version.
3. Add a changelog entry for that version (newest first) listing exactly the
   prompts changed in it.
4. ``validate_prompt_versions()`` (exercised by the test suite) fails until
   the registry and changelog are consistent.
"""

from __future__ import annotations

from core.config import settings

# The currently shipped prompt set. Single source of truth: core.config.
PROMPT_VERSION: str = settings.PROMPT_VERSION

# Ordered newest-first. Every version that ever shipped gets an entry.
PROMPT_CHANGELOG: list[dict[str, object]] = [
    {
        "version": "2026.09.1",
        "date": "2026-09-05",
        "summary": (
            "Extracted the ReAct agent prompts (first-turn planner, reasoning, "
            "narrative synthesis) out of agents/base_agent.py into prompts/react.py. "
            "Every agent run now stamps PROMPT_VERSION on its persisted trace and "
            "audit record."
        ),
        "prompts": [
            "react.first_turn_planner",
            "react.reasoning",
            "react.narrative_synthesis",
        ],
    },
    {
        "version": "2025.12.13",
        "date": "2025-12-13",
        "summary": (
            "Final token-optimized production prompt factory (core/prompts.py): "
            "smart context sizing, enterprise KPI generator, chart generator, "
            "dashboard designer, insight summary, forecasting, error recovery, "
            "follow-up, QUIS answer, deep reasoning, and self-critique prompts."
        ),
        "prompts": [
            "core.conversational",
            "core.kpi_generator",
            "core.dashboard_designer",
            "core.ai_designer",
            "core.insight_summary",
            "core.forecasting",
            "core.error_recovery",
            "core.follow_up",
            "core.chart_recommendation",
            "core.quis_answer",
            "core.deep_reasoning",
            "core.self_critique",
        ],
    },
]

# prompt key → version in which it was last changed
PROMPT_REGISTRY: dict[str, str] = {
    # ReAct agent prompts (prompts/react.py)
    "react.first_turn_planner": "2026.09.1",
    "react.reasoning": "2026.09.1",
    "react.narrative_synthesis": "2026.09.1",
    # Prompt factory prompt types (core/prompts.py)
    "core.conversational": "2025.12.13",
    "core.kpi_generator": "2025.12.13",
    "core.dashboard_designer": "2025.12.13",
    "core.ai_designer": "2025.12.13",
    "core.insight_summary": "2025.12.13",
    "core.forecasting": "2025.12.13",
    "core.error_recovery": "2025.12.13",
    "core.follow_up": "2025.12.13",
    "core.chart_recommendation": "2025.12.13",
    "core.quis_answer": "2025.12.13",
    "core.deep_reasoning": "2025.12.13",
    "core.self_critique": "2025.12.13",
}


def get_prompt_version(prompt_key: str) -> str:
    """Return the version in which a registered prompt was last changed."""
    return PROMPT_REGISTRY[prompt_key]


def validate_prompt_versions() -> list[str]:
    """
    Return a list of consistency problems (empty when everything is in order).

    Checks:
    - PROMPT_VERSION is documented in PROMPT_CHANGELOG.
    - Every prompt in PROMPT_REGISTRY references a version in the changelog.
    - Every changelog entry documents only prompts that were changed in it
      (i.e. the entry's version matches the prompt's registry version).
    """
    problems: list[str] = []
    changelog_versions = {entry["version"] for entry in PROMPT_CHANGELOG}

    if PROMPT_VERSION not in changelog_versions:
        problems.append(f"PROMPT_VERSION {PROMPT_VERSION!r} is not documented in PROMPT_CHANGELOG")

    for key, version in PROMPT_REGISTRY.items():
        if version not in changelog_versions:
            problems.append(f"prompt {key!r} references undocumented version {version!r}")

    for entry in PROMPT_CHANGELOG:
        entry_version = entry["version"]
        for key in entry.get("prompts", []):
            if key not in PROMPT_REGISTRY:
                problems.append(
                    f"changelog entry {entry_version!r} documents unregistered prompt {key!r}"
                )
            elif PROMPT_REGISTRY[key] != entry_version:
                problems.append(
                    f"changelog entry {entry_version!r} lists {key!r} but the registry "
                    f"says it last changed in {PROMPT_REGISTRY[key]!r}"
                )

    return problems


__all__ = [
    "PROMPT_VERSION",
    "PROMPT_CHANGELOG",
    "PROMPT_REGISTRY",
    "get_prompt_version",
    "validate_prompt_versions",
]