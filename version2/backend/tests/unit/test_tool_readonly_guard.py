import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from agents.base_agent import AgentContext, BaseAgent
from agents.multi.registry import MultiAgentToolRegistry


class _ReadOnlyAgent(BaseAgent):
    """Agent without write permission — can only call read-only tools."""

    def _select_tools(self):
        return ["read_only_tool", "write_tool"]

    async def _process_result(self, observations, context):
        return {}

    async def _synthesize(self, query, observations, context):
        return "ok"


class _WriteAgent(_ReadOnlyAgent):
    """Agent that explicitly opts into write-capable tools."""

    ALLOW_WRITE_TOOLS = True


def _ctx():
    return AgentContext(query="q", dataset_id="d1", user_id="u1")


@pytest.fixture(autouse=True)
def _clean_registry():
    MultiAgentToolRegistry.reset()
    yield
    MultiAgentToolRegistry.reset()


class TestToolRegistryMetadata:
    def test_read_only_defaults(self):
        MultiAgentToolRegistry.register("a", object())
        MultiAgentToolRegistry.register("b", object(), read_only=False)

        assert MultiAgentToolRegistry.is_write_tool("a") is False
        assert MultiAgentToolRegistry.is_write_tool("b") is True
        assert MultiAgentToolRegistry.get_metadata("a") == {"read_only": True}
        assert MultiAgentToolRegistry.get_metadata("b") == {"read_only": False}

    def test_unknown_tool_is_fail_closed(self):
        # Unregistered tools are assumed writable so they can never bypass
        # the read-only guard by accident.
        assert MultiAgentToolRegistry.is_write_tool("mystery_tool") is True
        assert MultiAgentToolRegistry.get_metadata("mystery_tool") is None

    def test_reset_clears_metadata(self):
        MultiAgentToolRegistry.register("a", object(), read_only=False)
        MultiAgentToolRegistry.reset()
        assert MultiAgentToolRegistry.is_write_tool("a") is True


class TestReadOnlyGuard:
    @pytest.mark.asyncio
    async def test_read_only_tool_allowed_without_permission(self):
        tool = AsyncMock(return_value={"data": [1]})
        MultiAgentToolRegistry.register("read_only_tool", tool, read_only=True)

        agent = _ReadOnlyAgent(tools={"read_only_tool": tool})
        result = await agent._act("read_only_tool", [], _ctx())

        assert result.success is True
        assert result.result == {"data": [1]}
        tool.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_write_tool_blocked_without_permission(self):
        tool = AsyncMock(return_value={"stored": True})
        MultiAgentToolRegistry.register("write_tool", tool, read_only=False)

        mock_audit = MagicMock()
        mock_audit.log_agent_execution = AsyncMock()

        agent = _ReadOnlyAgent(tools={"write_tool": tool})
        with patch("agents.base_agent.audit_service", mock_audit):
            result = await agent._act("write_tool", [], _ctx())

        assert result.success is False
        assert "write" in (result.error or "").lower()
        tool.assert_not_awaited()
        # Fire-and-forget audit: called (scheduled), not necessarily awaited.
        mock_audit.log_agent_execution.assert_called_once()

    @pytest.mark.asyncio
    async def test_write_tool_allowed_when_agent_opts_in(self):
        tool = AsyncMock(return_value={"stored": True})
        MultiAgentToolRegistry.register("write_tool", tool, read_only=False)

        agent = _WriteAgent(tools={"write_tool": tool})
        result = await agent._act("write_tool", [], _ctx())

        assert result.success is True
        assert result.result == {"stored": True}
        tool.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_unknown_tool_blocked_for_read_only_agent(self):
        tool = AsyncMock()
        mock_audit = MagicMock()
        mock_audit.log_agent_execution = AsyncMock()

        agent = _ReadOnlyAgent(tools={"mystery_tool": tool})
        with patch("agents.base_agent.audit_service", mock_audit):
            result = await agent._act("mystery_tool", [], _ctx())

        assert result.success is False
        assert "write" in (result.error or "").lower()
        tool.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_circuit_breaker_still_takes_precedence(self):
        mock_breaker = MagicMock()
        mock_breaker.is_allowed.return_value = False

        with patch("agents.base_agent.BreakerRegistry.get", return_value=mock_breaker):
            agent = _ReadOnlyAgent(tools={})
            result = await agent._act("sql", [], _ctx())

        assert result.success is False
        assert "circuit breaker" in result.error