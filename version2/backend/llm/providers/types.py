"""Provider-neutral result types used by adapters and the LLM router."""

from dataclasses import dataclass
import math
from typing import Any, Optional


@dataclass(frozen=True)
class ProviderResult:
    """Normalized completion content and usage reported by a provider."""

    content: Any
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    cost_usd: Optional[float] = None

    @classmethod
    def from_usage(cls, content: Any, usage: Any) -> "ProviderResult":
        usage = usage if isinstance(usage, dict) else {}
        input_tokens = usage.get(
            "prompt_tokens", usage.get("input_tokens", usage.get("promptTokenCount"))
        )
        output_tokens = usage.get(
            "completion_tokens",
            usage.get("output_tokens", usage.get("candidatesTokenCount")),
        )
        cost = usage.get("cost_usd", usage.get("cost"))
        return cls(
            content=content,
            input_tokens=(
                input_tokens
                if isinstance(input_tokens, int) and input_tokens >= 0
                else None
            ),
            output_tokens=(
                output_tokens
                if isinstance(output_tokens, int) and output_tokens >= 0
                else None
            ),
            cost_usd=(
                float(cost)
                if isinstance(cost, (int, float)) and math.isfinite(cost) and cost >= 0
                else None
            ),
        )
