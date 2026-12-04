"""
OpenAI-Compatible Provider Adapter
===================================

Handles both OpenAI and DeepSeek API calls since they share the same
Chat Completions API format.

Supported providers:
  - openai (https://api.openai.com/v1)
  - deepseek (https://api.deepseek.com/v1)
  - mistral (https://api.mistral.ai/v1)
  - glm (https://api.z.ai/api/paas/v4)

Both streaming and non-streaming paths are supported.
"""

import json
import logging
from collections.abc import AsyncGenerator
from typing import Any, Optional

import httpx
from llm.providers.types import ProviderResult

logger = logging.getLogger(__name__)

# Shared HTTP client (lazy)
_client: httpx.AsyncClient | None = None


def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=120.0, follow_redirects=True)
    return _client


DEFAULT_BASE_URL = "https://api.openai.com/v1"


def _content_to_text(content: Any) -> str:
    """Normalize OpenAI-compatible text or multimodal content blocks."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict):
                # Mistral and other reasoning-capable providers can return
                # private reasoning blocks alongside the user-facing answer.
                # Only collect explicit text blocks; never render reasoning.
                if block.get("type") in {"thinking", "think", "reasoning"}:
                    continue
                text = block.get("text")
                if isinstance(text, str) and block.get("type") in (None, "text", "output_text"):
                    parts.append(text)
        return "".join(parts)
    return ""


async def call(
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
    Make a non-streaming chat completion call to an OpenAI-compatible API.
    """
    client = _get_client()
    url = f"{(base_url or DEFAULT_BASE_URL).rstrip('/')}/chat/completions"

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": False,
    }

    if expect_json:
        payload["response_format"] = {"type": "json_object"}
    if reasoning_effort:
        payload["reasoning_effort"] = reasoning_effort

    try:
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, dict):
            raise ValueError("Provider returned an invalid response envelope")

        choices = data.get("choices")
        choice = (
            choices[0]
            if isinstance(choices, list) and choices and isinstance(choices[0], dict)
            else {}
        )
        message = choice.get("message") if isinstance(choice.get("message"), dict) else {}
        content = _content_to_text(message.get("content", ""))
        finish_reason = choice.get("finish_reason") or "unknown"
        if finish_reason == "length":
            # Output hit the max_tokens budget — any content present is truncated
            # and must not be parsed as JSON. Always surface the finish_reason so
            # callers (LLMRouter BYOK retry) can detect truncation.
            if content.strip():
                raise ValueError(
                    f"Provider returned truncated output (finish_reason=length): {content[:200]}"
                )
            raise ValueError(
                "Provider returned no user-facing text (finish_reason=length)"
            )
        if not content.strip():
            if message.get("tool_calls") or finish_reason == "tool_calls":
                raise ValueError(
                    "Provider returned tool calls without user-facing text; "
                    "tool execution is not available for this request"
                )
            raise ValueError(
                f"Provider returned no user-facing text (finish_reason={finish_reason})"
            )
        if expect_json:
            try:
                parsed = json.loads(content)
                return ProviderResult.from_usage(parsed, data.get("usage"))
            except json.JSONDecodeError as exc:
                raise ValueError(
                    f"Provider returned invalid JSON: {content[:200]}"
                ) from exc
        return ProviderResult.from_usage((content or "").strip(), data.get("usage"))

    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        detail = exc.response.text[:300]
        logger.error("OpenAI-compat API error %d: %s", status, detail)
        if status in (401, 403):
            raise ValueError(f"Invalid API key or unauthorized access (HTTP {status})")
        elif status == 429:
            raise ValueError(f"Rate limited by provider (HTTP {status})")
        elif status >= 500:
            raise ValueError(f"Provider server error (HTTP {status})")
        raise ValueError(f"API error {status}: {detail}")


async def call_streaming(
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float = 0.7,
    max_tokens: int = 4096,
    base_url: Optional[str] = None,
) -> AsyncGenerator[dict[str, Any], None]:
    """
    Make a streaming chat completion call to an OpenAI-compatible API.
    """
    client = _get_client()
    url = f"{(base_url or DEFAULT_BASE_URL).rstrip('/')}/chat/completions"

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": True,
    }

    full_response = ""
    reported_usage = None

    try:
        async with client.stream("POST", url, headers=headers, json=payload) as resp:
            if resp.status_code != 200:
                error_text = await resp.aread()
                yield {"type": "error", "content": f"API error {resp.status_code}: {error_text[:200]}"}
                return

            async for line in resp.aiter_lines():
                if not line or line.startswith(":"):
                    continue
                if line.startswith("data: "):
                    data_str = line[6:]
                    if data_str.strip() == "[DONE]":
                        if full_response:
                            yield {
                                "type": "done",
                                "full_response": full_response,
                                "usage": reported_usage,
                            }
                        else:
                            yield {"type": "error", "content": "Provider returned an empty response"}
                        return
                    try:
                        data = json.loads(data_str)
                        usage = data.get("usage")
                        if usage:
                            normalized_usage = ProviderResult.from_usage(None, usage)
                            reported_usage = {
                                "input_tokens": normalized_usage.input_tokens,
                                "output_tokens": normalized_usage.output_tokens,
                                "cost_usd": normalized_usage.cost_usd,
                            }
                        choices = data.get("choices", [])
                        if choices:
                            delta = choices[0].get("delta", {})
                            content = _content_to_text(delta.get("content", ""))
                            if content:
                                full_response += content
                                yield {"type": "token", "content": content}
                    except json.JSONDecodeError:
                        continue

            # Stream ended without [DONE] — still yield final response
            if full_response:
                yield {
                    "type": "done",
                    "full_response": full_response,
                    "usage": reported_usage,
                }
            else:
                yield {"type": "error", "content": "Provider stream ended without a response"}

    except httpx.TimeoutException:
        yield {"type": "error", "content": "Provider request timed out"}
    except Exception as exc:
        logger.error("Streaming error for OpenAI-compat: %s", exc)
        yield {"type": "error", "content": str(exc)}
