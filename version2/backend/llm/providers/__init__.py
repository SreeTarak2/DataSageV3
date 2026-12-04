"""
Provider Router — BYOK Direct Provider Routing
===============================================

Routes LLM calls directly to a user's chosen provider when they have
brought their own API key (BYOK).

Each provider adapter handles the specific API format, auth headers, and
streaming chunk parsing for that provider. The ProviderRouter is the
entry point that dispatches to the correct adapter.

OpenAI-compatible providers (OpenAI, DeepSeek, Mistral, GLM/Z.ai) share
the ``openai_compat`` adapter and are differentiated by base URL.

Usage (from LLMRouter):

    from llm.providers import provider_router

    result = await provider_router.call(
        provider="openai",
        api_key="sk-...",
        model="gpt-4o",
        messages=[...],
        temperature=0.7,
        max_tokens=4096,
    )

    # Streaming
    async for chunk in provider_router.call_streaming(
        provider="openai",
        api_key="sk-...",
        model="gpt-4o",
        messages=[...],
    ):
        yield chunk
"""

import logging
from collections.abc import AsyncGenerator
from typing import Any, Optional

from db.models.user_api_key import PROVIDER_REGISTRY
from llm.providers.types import ProviderResult

logger = logging.getLogger(__name__)


_MISTRAL_REASONING_EFFORTS = {
    "mistral-small-latest": {"high"},
    "mistral-small-2603": {"high"},
    "mistral-medium-3-5": {"high"},
    "mistral-large-4": {"low", "medium", "high"},
    "mistral-large-4-0": {"low", "medium", "high"},
    # The latest alias follows Mistral's current Large model release.
    "mistral-large-latest": {"low", "medium", "high"},
}


def is_reasoning_capable_model(provider: str, model: str) -> bool:
    """
    True when the provider/model counts a reasoning trace inside max_tokens.

    These models can silently exhaust a small completion budget on the
    trace alone, returning finish_reason=length with empty content.
    """
    return (
        provider.lower() == "mistral"
        and model.lower() in _MISTRAL_REASONING_EFFORTS
    )


class ProviderRouter:
    """
    Dispatches LLM calls to the correct provider adapter.

    Acts as a simple registry: provider slug → adapter module.
    """

    def __init__(self):
        self._adapters: dict[str, Any] = {}
        self._base_urls: dict[str, str] = {}

    def register(
        self,
        provider: str,
        adapter: Any,
        base_url: Optional[str] = None,
    ) -> None:
        """Register an adapter and its default endpoint for a provider."""
        provider = provider.lower().strip()
        if not provider:
            raise ValueError("Provider name cannot be empty")
        self._adapters[provider] = adapter
        if base_url:
            self._base_urls[provider] = base_url.rstrip("/")
        logger.debug("Registered provider adapter: %s", provider)

    @classmethod
    def from_registry(
        cls,
        provider_specs: dict,
        adapters_by_protocol: dict[str, Any],
    ) -> "ProviderRouter":
        """Build a router from provider metadata and protocol adapters."""
        router = cls()
        for provider, spec in provider_specs.items():
            adapter = adapters_by_protocol.get(spec.protocol)
            if adapter is None:
                raise ValueError(
                    f"No provider adapter registered for protocol '{spec.protocol}' "
                    f"(provider '{provider}')"
                )
            router.register(provider, adapter, base_url=spec.base_url)
        return router

    def _get_adapter(self, provider: str) -> Any:
        """Get the adapter for a provider, raising if not found."""
        adapter = self._adapters.get(provider.lower())
        if not adapter:
            raise ValueError(
                f"Unsupported provider '{provider}'. "
                f"Registered: {', '.join(sorted(self._adapters.keys()))}"
            )
        return adapter

    def _resolve_base_url(self, provider: str, base_url: Optional[str]) -> Optional[str]:
        """Resolve explicit endpoint overrides before the registry default."""
        if base_url:
            return base_url.rstrip("/")
        return self._base_urls.get(provider.lower())

    @property
    def supported_providers(self) -> tuple[str, ...]:
        """Registered provider IDs, useful for diagnostics and API responses."""
        return tuple(sorted(self._adapters))

    # ── Non-streaming call ───────────────────────────────────────────────

    async def call(
        self,
        provider: str,
        api_key: str,
        model: str,
        messages: list[dict[str, str]],
        temperature: float = 0.7,
        max_tokens: int = 4096,
        expect_json: bool = False,
        reasoning_effort: Optional[str] = None,
        base_url: Optional[str] = None,
    ) -> Any:
        """
        Make a non-streaming LLM call via the specified provider.

        Args:
            provider: Provider slug (``openai``, ``anthropic``, etc.).
            api_key: The user's decrypted API key.
            model: Model ID to use (e.g., ``gpt-4o``, ``claude-sonnet-4``).
            messages: OpenAI-style message list ``[{"role": "user", "content": "..."}]``.
            temperature: Sampling temperature.
            max_tokens: Max tokens to generate.
            expect_json: If True, request JSON response format (where supported).
            base_url: Optional override for the provider's base URL.

        Returns:
            Parsed response (string or dict if expect_json).
        """
        adapter = self._get_adapter(provider)
        resolved_base_url = self._resolve_base_url(provider, base_url)
        adapter_kwargs = {
            "api_key": api_key,
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "expect_json": expect_json,
            "base_url": resolved_base_url,
        }
        model_efforts = (
            _MISTRAL_REASONING_EFFORTS.get(model.lower())
            if provider.lower() == "mistral"
            else None
        )
        if reasoning_effort and model_efforts and reasoning_effort in model_efforts:
            adapter_kwargs["reasoning_effort"] = reasoning_effort
        elif reasoning_effort and provider.lower() == "mistral":
            logger.info(
                "BYOK reasoning effort not applied for unsupported model/value: %s / %s",
                model,
                reasoning_effort,
            )
        result = await adapter.call(
            **adapter_kwargs,
        )
        if isinstance(result, ProviderResult):
            return result
        return ProviderResult(content=result)

    # ── Streaming call ───────────────────────────────────────────────────

    async def call_streaming(
        self,
        provider: str,
        api_key: str,
        model: str,
        messages: list[dict[str, str]],
        temperature: float = 0.7,
        max_tokens: int = 4096,
        base_url: Optional[str] = None,
    ) -> AsyncGenerator[dict[str, Any], None]:
        """
        Make a streaming LLM call via the specified provider.

        Yields dicts with ``type: "token"``, ``type: "done"``, or ``type: "error"``.

        Args:
            provider: Provider slug.
            api_key: The user's decrypted API key.
            model: Model ID.
            messages: OpenAI-style message list.
            temperature: Sampling temperature.
            max_tokens: Max tokens.
            base_url: Optional base URL override.

        Yields:
            Dicts with token/done/error events.
        """
        adapter = self._get_adapter(provider)
        resolved_base_url = self._resolve_base_url(provider, base_url)
        async for chunk in adapter.call_streaming(
            api_key=api_key,
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            base_url=resolved_base_url,
        ):
            yield chunk

    # ── Health / model test ──────────────────────────────────────────────

    async def test_model(
        self,
        provider: str,
        api_key: str,
        model: str,
    ) -> dict:
        """
        Test a specific model by making a tiny chat completion.

        Used for key validation during setup.

        Returns:
            Dict with ``success``, ``error`` (optional), and ``duration_ms``.
        """
        import time as _time

        adapter = self._get_adapter(provider)
        base_url = self._resolve_base_url(provider, None)
        start = _time.monotonic()
        try:
            await adapter.call(
                api_key=api_key,
                model=model,
                messages=[{"role": "user", "content": "Reply with the word OK."}],
                temperature=0.0,
                max_tokens=10,
                base_url=base_url,
            )
            duration_ms = int((_time.monotonic() - start) * 1000)
            return {"success": True, "duration_ms": duration_ms}
        except Exception as exc:
            duration_ms = int((_time.monotonic() - start) * 1000)
            return {"success": False, "error": str(exc), "duration_ms": duration_ms}


# ── Register built-in adapters ───────────────────────────────────────────
#
# OpenAI-compatible providers share a single adapter; they differ only in
# base URL, which is resolved per-key from PROVIDER_BASE_URLS.

from llm.providers import openai_compat, anthropic, google

provider_router = ProviderRouter.from_registry(
    PROVIDER_REGISTRY,
    {
        "openai_compatible": openai_compat,
        "anthropic_messages": anthropic,
        "google_generative": google,
    },
)
