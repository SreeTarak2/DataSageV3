import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from prompts.react import (
    get_first_turn_planner_prompt,
    get_narrative_synthesis_prompt,
    get_reasoning_prompt,
)
from prompts.version import (
    PROMPT_CHANGELOG,
    PROMPT_REGISTRY,
    PROMPT_VERSION,
    validate_prompt_versions,
)


class TestPromptVersioning:
    def test_versions_are_consistent(self):
        assert validate_prompt_versions() == []

    def test_current_version_is_documented(self):
        versions = {entry["version"] for entry in PROMPT_CHANGELOG}
        assert PROMPT_VERSION in versions

    def test_changelog_newest_first(self):
        versions = [entry["version"] for entry in PROMPT_CHANGELOG]
        assert versions == sorted(versions, reverse=True)

    def test_changelog_entries_have_required_fields(self):
        for entry in PROMPT_CHANGELOG:
            assert entry["version"]
            assert entry["date"]
            assert entry["summary"]
            assert isinstance(entry["prompts"], list)
            assert entry["prompts"], "Each changelog entry must document prompts"

    def test_react_prompts_registered_at_current_version(self):
        for key in (
            "react.first_turn_planner",
            "react.reasoning",
            "react.narrative_synthesis",
        ):
            assert PROMPT_REGISTRY[key] == PROMPT_VERSION

    def test_registry_does_not_shrink_documented_prompts(self):
        documented = {p for entry in PROMPT_CHANGELOG for p in entry["prompts"]}
        assert documented.issubset(PROMPT_REGISTRY.keys())


class TestReactPromptTemplates:
    def test_first_turn_planner_shape(self):
        p = get_first_turn_planner_prompt("q?", "schema", ["sql", "stats"])
        assert "planning model for a ReAct data agent" in p
        assert "User question:\nq?" in p
        assert "Dataset schema:\nschema" in p
        assert "Available tools: sql, stats." in p
        assert '{"tools": ["<tool_name>"], "reason": "short explanation"}' in p

    def test_reasoning_prompt_shape(self):
        p = get_reasoning_prompt("q?", "schema", "obs summary", ["sql"])
        assert "reasoning model for a ReAct data agent" in p
        assert "Observations so far:\nobs summary" in p
        assert "Available tools: sql, DONE." in p
        assert "Return ONLY one token." in p

    def test_narrative_synthesis_shape(self):
        p = get_narrative_synthesis_prompt(
            "q?", ["SQL: 10 rows", "STATS: 2 anomalies"]
        )
        assert "narrative assistant" in p
        assert "The user asked: q?" in p
        assert "SQL: 10 rows" in p
        assert "STATS: 2 anomalies" in p
        assert "concise, human-facing summary" in p

    def test_extracted_prompts_match_prior_inline_behaviour(self):
        """
        Byte-for-byte regression guard: the templates must reproduce exactly
        what agents/base_agent.py previously built inline, so extracting them
        into prompts/react.py cannot change model behaviour.
        """
        question, schema, summary = "Why did sales drop?", "col_a: Int", "ran sql"
        tools = ["sql", "stats", "memory"]

        expected_planner = (
            "You are a planning model for a ReAct data agent.\n\n"
            f"User question:\n{question}\n\n"
            f"Dataset schema:\n{schema}\n\n"
            "Task: choose the minimal set of tools needed for the first step.\n"
            f"Available tools: {', '.join(tools)}.\n"
            "Return ONLY valid JSON in this format:\n"
            '{"tools": ["<tool_name>"], "reason": "short explanation"}\n\n'
            "Rules:\n"
            "- Return an empty tools array if the question is unanswerable from data."
        )
        assert get_first_turn_planner_prompt(question, schema, tools) == expected_planner

        expected_reasoning = (
            "You are a reasoning model for a ReAct data agent.\n\n"
            f"User question:\n{question}\n\n"
            f"Dataset schema:\n{schema}\n\n"
            f"Observations so far:\n{summary}\n\n"
            "Task: decide the next single tool to call, or DONE if enough evidence exists.\n"
            f"Available tools: {', '.join(tools)}, DONE.\n"
            "Return ONLY one token.\n"
        )
        assert get_reasoning_prompt(question, schema, summary, tools) == expected_reasoning

        snippets = ["SQL: 10 rows", "STATS: 2 anomalies"]
        expected_synthesis = (
            f"You are a narrative assistant. The user asked: {question}\n\n"
            "Below are concise reasoning snippets and brief results from the agent's tools:\n"
            + "\n".join(snippets)
            + "\n\nProvide a concise, human-facing summary of findings."
        )
        assert get_narrative_synthesis_prompt(question, snippets) == expected_synthesis