"""Tests for BYOK provider registration and key validation.

Covers the registry-driven provider list (Mistral, GLM/Z.ai) and the
OpenAI-compatible validation fallbacks.
"""

import os
import sys
from unittest.mock import AsyncMock, MagicMock

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from db.models.user_api_key import (  # noqa: E402
    PROVIDER_BASE_URLS,
    PROVIDER_MODEL_LIST_ENDPOINTS,
    PROVIDER_PRIORITY,
    PROVIDER_REGISTRY,
    SUPPORTED_PROVIDERS,
)
from llm.providers import openai_compat, provider_router  # noqa: E402
from services.api_keys.service import APIKeyService, KeyValidationError  # noqa: E402


class _FakeResponse:
    def __init__(self, status_code: int, payload=None, text: str = ""):
        self.status_code = status_code
        self._payload = payload
        self.text = text

    def json(self):
        if self._payload is None:
            raise ValueError("response is not JSON")
        return self._payload


def _client_returning(response: _FakeResponse) -> MagicMock:
    client = MagicMock()
    client.get = AsyncMock(return_value=response)
    return client


class TestProviderRegistry:
    def test_mistral_and_glm_are_supported(self):
        assert "mistral" in SUPPORTED_PROVIDERS
        assert "glm" in SUPPORTED_PROVIDERS

    def test_provider_priority_is_deterministic(self):
        assert PROVIDER_PRIORITY == tuple(PROVIDER_REGISTRY)
        assert PROVIDER_PRIORITY[:4] == ("openai", "anthropic", "deepseek", "google")
        assert PROVIDER_PRIORITY[-2:] == ("mistral", "glm")

    def test_derived_lookups_include_new_providers(self):
        assert PROVIDER_BASE_URLS["mistral"] == "https://api.mistral.ai/v1"
        assert PROVIDER_BASE_URLS["glm"] == "https://api.z.ai/api/paas/v4"
        assert PROVIDER_MODEL_LIST_ENDPOINTS["mistral"].endswith("/v1/models")
        assert PROVIDER_MODEL_LIST_ENDPOINTS["glm"].endswith("/api/paas/v4/models")

    def test_new_providers_use_openai_compatible_adapter(self):
        assert provider_router._get_adapter("mistral") is openai_compat
        assert provider_router._get_adapter("glm") is openai_compat

    def test_curated_fallback_models_exist(self):
        assert PROVIDER_REGISTRY["mistral"].fallback_models
        assert PROVIDER_REGISTRY["glm"].fallback_models
        assert all(m.startswith("glm-") for m in PROVIDER_REGISTRY["glm"].fallback_models)


class TestOpenAICompatibleValidation:
    async def test_mistral_bare_list_filters_non_chat_models(self):
        payload = [
            {
                "id": "mistral-large-latest",
                "capabilities": {"completion_chat": True},
            },
            {
                "id": "ministral-8b-latest",
                "capabilities": {"completion_chat": True},
            },
            {
                "id": "mistral-embed",
                "capabilities": {"completion_chat": False},
            },
        ]
        service = APIKeyService()
        client = _client_returning(_FakeResponse(200, payload))

        result = await service._test_openai_compatible(
            client, "mistral", "test-key", PROVIDER_REGISTRY["mistral"]
        )

        assert result["valid"] is True
        assert result["models"] == ["mistral-large-latest", "ministral-8b-latest"]

    async def test_dict_response_filters_to_chat_models(self):
        payload = {
            "data": [
                {"id": "gpt-4o"},
                {"id": "text-embedding-3-small"},
                {"id": "whisper-1"},
            ]
        }
        service = APIKeyService()
        client = _client_returning(_FakeResponse(200, payload))

        result = await service._test_openai_compatible(
            client, "openai", "test-key", PROVIDER_REGISTRY["openai"]
        )

        assert result["valid"] is True
        assert result["models"] == ["gpt-4o"]

    async def test_401_is_invalid(self):
        service = APIKeyService()
        client = _client_returning(_FakeResponse(401, {"error": {"message": "bad key"}}))

        result = await service._test_openai_compatible(
            client, "mistral", "bad-key", PROVIDER_REGISTRY["mistral"]
        )

        assert result["valid"] is False
        assert "unauthorized" in result["error"].lower()

    async def test_200_error_envelope_is_invalid(self):
        service = APIKeyService()
        payload = {"error": {"message": "insufficient balance"}}
        client = _client_returning(_FakeResponse(200, payload))

        result = await service._test_openai_compatible(
            client, "glm", "test-key", PROVIDER_REGISTRY["glm"]
        )

        assert result["valid"] is False
        assert "insufficient balance" in result["error"]

    async def test_missing_models_endpoint_falls_back_to_chat(self, monkeypatch):
        service = APIKeyService()
        client = _client_returning(_FakeResponse(404, text="not found"))

        fallback = AsyncMock(
            return_value={
                "valid": True,
                "models": list(PROVIDER_REGISTRY["glm"].fallback_models),
                "error": None,
            }
        )
        monkeypatch.setattr(service, "_validate_via_chat", fallback)

        result = await service._test_openai_compatible(
            client, "glm", "test-key", PROVIDER_REGISTRY["glm"]
        )

        fallback.assert_awaited_once_with(
            "glm", "test-key", PROVIDER_REGISTRY["glm"]
        )
        assert result["valid"] is True
        assert result["models"] == list(PROVIDER_REGISTRY["glm"].fallback_models)

    async def test_validate_via_chat_tries_next_model_after_failure(self, monkeypatch):
        service = APIKeyService()
        call = AsyncMock(side_effect=[ValueError("model unavailable"), "OK"])
        monkeypatch.setattr(provider_router, "call", call)

        result = await service._validate_via_chat(
            "glm", "test-key", PROVIDER_REGISTRY["glm"]
        )

        assert result["valid"] is True
        assert call.await_count == 2
        assert result["models"] == list(PROVIDER_REGISTRY["glm"].fallback_models)

    async def test_validate_via_chat_reports_failure_after_all_models(self, monkeypatch):
        service = APIKeyService()
        call = AsyncMock(side_effect=ValueError("invalid key"))
        monkeypatch.setattr(provider_router, "call", call)

        result = await service._validate_via_chat(
            "mistral", "bad-key", PROVIDER_REGISTRY["mistral"]
        )

        assert result["valid"] is False
        assert call.await_count == len(PROVIDER_REGISTRY["mistral"].fallback_models[:4])
        assert "Could not validate" in result["error"]


class TestDiscoverModels:
    async def test_unknown_provider_is_rejected(self):
        service = APIKeyService()

        with pytest.raises(KeyValidationError, match="Unsupported provider"):
            await service.discover_models("not-a-provider", "key")


# ── Truncation handling (finish_reason=length) and BYOK retry ────────────

from llm.providers.types import ProviderResult  # noqa: E402
import llm.router as router_mod  # noqa: E402
from llm.router import LLMRouter  # noqa: E402


def _chat_response(content, finish_reason="stop"):
    resp = _FakeResponse(
        200,
        {
            "choices": [
                {
                    "message": {"role": "assistant", "content": content},
                    "finish_reason": finish_reason,
                }
            ],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5},
        },
    )
    resp.raise_for_status = lambda: None
    return resp


class TestOpenAICompatCallTruncation:
    def _client(self, monkeypatch, response):
        client = MagicMock()
        client.post = AsyncMock(return_value=response)
        monkeypatch.setattr(openai_compat, "_get_client", lambda: client)
        return client

    async def test_length_with_empty_content_raises_length_error(self, monkeypatch):
        self._client(monkeypatch, _chat_response("", "length"))
        with pytest.raises(ValueError, match="finish_reason=length"):
            await openai_compat.call(
                api_key="k",
                model="mistral-large-latest",
                messages=[{"role": "user", "content": "hi"}],
            )

    async def test_length_with_truncated_json_is_not_parsed_as_json(self, monkeypatch):
        truncated = '{\n  "question": "Which countries have the highest median'
        self._client(monkeypatch, _chat_response(truncated, "length"))
        with pytest.raises(ValueError, match="finish_reason=length") as exc_info:
            await openai_compat.call(
                api_key="k",
                model="mistral-large-latest",
                messages=[{"role": "user", "content": "hi"}],
                expect_json=True,
            )
        assert "invalid JSON" not in str(exc_info.value)

    async def test_valid_json_still_parses(self, monkeypatch):
        self._client(monkeypatch, _chat_response('{"question": "q?"}', "stop"))
        result = await openai_compat.call(
            api_key="k",
            model="mistral-large-latest",
            messages=[{"role": "user", "content": "hi"}],
            expect_json=True,
        )
        assert isinstance(result, ProviderResult)
        assert result.content == {"question": "q?"}


class TestByokRouterRetry:
    def _router(self, monkeypatch, provider_call):
        service = MagicMock()
        service.get_active_decrypted_keys = AsyncMock(
            return_value=[
                {
                    "api_key": "k",
                    "provider": "mistral",
                    "selected_models": ["mistral-large-latest"],
                    "base_url": None,
                    "key_id": "id1",
                }
            ]
        )
        monkeypatch.setattr(router_mod, "_get_byok_service", lambda: service)
        provider_router_mock = MagicMock()
        provider_router_mock.call = provider_call
        monkeypatch.setattr(
            router_mod, "_get_byok_provider_router", lambda: provider_router_mock
        )
        router = LLMRouter()
        monkeypatch.setattr(router, "_record_byok_usage", AsyncMock())
        return router

    async def test_length_retry_escalates_budget_and_drops_reasoning_effort(self, monkeypatch):
        calls = []

        async def fake_call(**kwargs):
            calls.append(kwargs)
            if len(calls) == 1:
                # Reasoning-capable model: 2048 is floored to 4096
                assert kwargs["reasoning_effort"] == "high"
                assert kwargs["max_tokens"] == 4096
                raise ValueError(
                    "Provider returned no user-facing text (finish_reason=length)"
                )
            return ProviderResult(content={"question": "next?"})

        router = self._router(monkeypatch, fake_call)
        result = await router._try_byok_call(
            user_id="u1",
            model_role="complex_analysis",
            prompt="p",
            expect_json=True,
            max_tokens=2048,
            reasoning_effort="high",
        )

        assert result == {"question": "next?"}
        assert len(calls) == 2
        assert calls[1]["max_tokens"] == 8192
        assert calls[1]["reasoning_effort"] is None

    async def test_reasoning_model_gets_min_budget_floor(self, monkeypatch):
        calls = []

        async def fake_call(**kwargs):
            calls.append(kwargs)
            return ProviderResult(content="sql")

        router = self._router(monkeypatch, fake_call)
        await router._try_byok_call(
            user_id="u1",
            model_role="complex_analysis",
            prompt="p",
            expect_json=False,
            max_tokens=512,
        )

        assert len(calls) == 1
        assert calls[0]["max_tokens"] == 4096  # floored, not 512

    async def test_non_reasoning_model_keeps_caller_budget(self, monkeypatch):
        calls = []

        async def fake_call(**kwargs):
            calls.append(kwargs)
            return ProviderResult(content="ok")

        service = MagicMock()
        service.get_active_decrypted_keys = AsyncMock(
            return_value=[
                {
                    "api_key": "k",
                    "provider": "mistral",
                    "selected_models": ["ministral-8b-latest"],
                    "base_url": None,
                    "key_id": "id1",
                }
            ]
        )
        monkeypatch.setattr(router_mod, "_get_byok_service", lambda: service)
        provider_router_mock = MagicMock()
        provider_router_mock.call = fake_call
        monkeypatch.setattr(
            router_mod, "_get_byok_provider_router", lambda: provider_router_mock
        )
        router = LLMRouter()
        monkeypatch.setattr(router, "_record_byok_usage", AsyncMock())

        await router._try_byok_call(
            user_id="u1",
            model_role="complex_analysis",
            prompt="p",
            expect_json=False,
            max_tokens=512,
        )

        assert len(calls) == 1
        assert calls[0]["max_tokens"] == 512  # no floor for non-reasoning models

    async def test_truncated_content_retry_is_recognized(self, monkeypatch):
        calls = []

        async def fake_call(**kwargs):
            calls.append(kwargs)
            if len(calls) == 1:
                raise ValueError(
                    "Provider returned truncated output (finish_reason=length): "
                    '{"question": "trunc'
                )
            return ProviderResult(content={"question": "ok?"})

        router = self._router(monkeypatch, fake_call)
        result = await router._try_byok_call(
            user_id="u1",
            model_role="complex_analysis",
            prompt="p",
            expect_json=True,
            max_tokens=2048,
        )

        assert result == {"question": "ok?"}
        assert len(calls) == 2

    async def test_non_length_error_raises_502_without_retry(self, monkeypatch):
        from fastapi import HTTPException

        calls = []

        async def fake_call(**kwargs):
            calls.append(kwargs)
            raise ValueError("Provider returned invalid JSON: nope")

        router = self._router(monkeypatch, fake_call)
        with pytest.raises(HTTPException) as exc_info:
            await router._try_byok_call(
                user_id="u1",
                model_role="complex_analysis",
                prompt="p",
                expect_json=True,
                max_tokens=2048,
            )

        assert exc_info.value.status_code == 502
        assert len(calls) == 1
