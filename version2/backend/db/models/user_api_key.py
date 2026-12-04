"""
User API Key Model
===================

Pydantic model + MongoDB document schema for Bring-Your-Own-Key (BYOK)
user-provided API keys.

Each document stores an encrypted API key for a single provider, along
with the user's model selection and validation state.

MongoDB collection: ``user_api_keys``

Partial index on ``user_id + is_active`` ensures fast lookups for active
keys only. A unique index on ``user_id + provider`` prevents duplicate
key registrations for the same provider.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


# ── Config ────────────────────────────────────────────────────────────────

class _Config:
    """Shared Pydantic config for all models in this module."""
    extra = "forbid"
    from_attributes = True


# ── Supported providers ───────────────────────────────────────────────────

@dataclass(frozen=True)
class ProviderSpec:
    """Static configuration for a BYOK provider."""

    label: str
    base_url: str
    # Protocol selects the adapter; auth describes credential transport.
    protocol: str = "openai_compatible"
    models_endpoint: str = ""
    # Auth style: "bearer" (OpenAI-compatible), "anthropic", "google_query"
    auth: str = "bearer"
    # Keywords used to keep only chat-capable models from the provider list.
    model_filters: tuple[str, ...] = ()
    # Curated models used when the provider has no usable /models endpoint.
    fallback_models: tuple[str, ...] = ()


PROVIDER_REGISTRY: dict[str, ProviderSpec] = {
    "openai": ProviderSpec(
        label="OpenAI",
        base_url="https://api.openai.com/v1",
        models_endpoint="https://api.openai.com/v1/models",
        model_filters=("gpt", "o1", "o3", "o4"),
        fallback_models=("gpt-4o", "gpt-4o-mini", "o3-mini", "o4-mini"),
    ),
    "anthropic": ProviderSpec(
        label="Anthropic",
        base_url="https://api.anthropic.com/v1",
        protocol="anthropic_messages",
        models_endpoint="https://api.anthropic.com/v1/models",
        auth="anthropic",
        model_filters=("claude",),
        fallback_models=(
            "claude-sonnet-4",
            "claude-haiku-3.5",
            "claude-fable-5",
            "claude-opus-5",
        ),
    ),
    "deepseek": ProviderSpec(
        label="DeepSeek",
        base_url="https://api.deepseek.com/v1",
        models_endpoint="https://api.deepseek.com/models",
        fallback_models=(
            "deepseek-chat",
            "deepseek-reasoner",
            "deepseek-v4-flash",
            "deepseek-v4-pro",
        ),
    ),
    "google": ProviderSpec(
        label="Google",
        base_url="https://generativelanguage.googleapis.com/v1beta",
        protocol="google_generative",
        models_endpoint="https://generativelanguage.googleapis.com/v1beta/models",
        auth="google_query",
        model_filters=("gemini",),
        fallback_models=(
            "gemini-2.5-flash",
            "gemini-2.5-pro",
            "gemini-2.5-flash-lite",
        ),
    ),
    # Mistral exposes an OpenAI-compatible Chat Completions API and a
    # ``GET /v1/models`` endpoint. Model cards declare chat capability, so
    # embeddings/fine-tunes are filtered out during discovery.
    "mistral": ProviderSpec(
        label="Mistral",
        base_url="https://api.mistral.ai/v1",
        models_endpoint="https://api.mistral.ai/v1/models",
        model_filters=(
            "mistral",
            "codestral",
            "ministral",
            "magistral",
            "pixtral",
            "devstral",
            "open-",
        ),
        fallback_models=(
            "mistral-large-latest",
            "mistral-medium-latest",
            "mistral-small-latest",
            "codestral-latest",
            "open-mistral-nemo",
        ),
    ),
    # Z.ai (Zhipu) GLM uses an OpenAI-compatible API at /api/paas/v4.
    # Its /models endpoint is used when available; otherwise validation
    # falls back to a minimal chat completion against the curated list.
    "glm": ProviderSpec(
        label="GLM (Z.ai)",
        base_url="https://api.z.ai/api/paas/v4",
        models_endpoint="https://api.z.ai/api/paas/v4/models",
        model_filters=("glm",),
        fallback_models=(
            "glm-5.3",
            "glm-5.3-flash",
            "glm-5.4",
            "glm-5.2",
            "glm-4.7",
            "glm-4.6",
        ),
    ),
}

SUPPORTED_PROVIDERS = frozenset(PROVIDER_REGISTRY)

# Deterministic provider order used by the BYOK router when auto-picking a key.
PROVIDER_PRIORITY = tuple(PROVIDER_REGISTRY)


# ── Create / Update schemas ───────────────────────────────────────────────

class UserApiKeyCreate(BaseModel):
    """Request schema for storing a new API key."""

    provider: str = Field(
        ...,
        description=(
            "Provider slug, e.g. 'openai', 'anthropic', 'deepseek', 'google', "
            "'mistral', 'glm'"
        ),
    )
    api_key: str = Field(
        ...,
        min_length=1,
        max_length=512,
        description="The raw API key provided by the user",
    )
    label: str = Field(
        default="",
        max_length=128,
        description="Optional human-readable label for the key",
    )
    selected_models: list[str] = Field(
        default_factory=list,
        description="Models the user selected from the provider's available list",
    )

    class Config(_Config):
        pass


class UserApiKeyUpdate(BaseModel):
    """Request schema for updating an existing API key entry."""

    label: Optional[str] = Field(None, max_length=128)
    selected_models: Optional[list[str]] = None
    is_active: Optional[bool] = None
    api_key: Optional[str] = Field(None, min_length=1, max_length=512)

    class Config(_Config):
        pass


# ── Response schema (safe — decrypted key NEVER included) ─────────────────

class UserApiKeyResponse(BaseModel):
    """Schema returned to the client. The ``api_key`` field is NEVER included."""

    id: str = Field(..., description="MongoDB document ID")
    provider: str
    label: str
    selected_models: list[str]
    base_url: Optional[str] = None
    is_active: bool
    validated: bool
    last_validated_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    class Config(_Config):
        pass


# ── MongoDB document structure (for documentation / internal use) ─────────
#
# Actual stored document in the ``user_api_keys`` collection:
#
# .. code-block:: json
#
#     {
#       "_id": "<uuid>",
#       "user_id": "abc123",
#       "provider": "openai",
#       "encrypted_key": "<Fernet ciphertext>",
#       "label": "My OpenAI key",
#       "base_url": null,
#       "selected_models": ["gpt-4o", "gpt-4o-mini"],
#       "is_active": true,
#       "validated": true,
#       "last_validated_at": "2026-07-04T12:00:00Z",
#       "created_at": "2026-07-04T12:00:00Z",
#       "updated_at": "2026-07-04T12:00:00Z"
#     }
#
# Indexes (created in db/database.py):
#
#   - ``{ "user_id": 1, "provider": 1 }``  unique  — one active key per provider per user
#   - ``{ "user_id": 1, "is_active": 1 }``         — fast lookup of user's active keys
#   - ``{ "user_id": 1 }``                          — list user's keys
#


# ── Derived provider lookups (kept for existing call sites) ───────────────

KNOWN_PROVIDER_MODELS: dict[str, list[str]] = {
    slug: list(spec.fallback_models) for slug, spec in PROVIDER_REGISTRY.items()
}

# Provider API base URLs for direct connections
PROVIDER_BASE_URLS: dict[str, str] = {
    slug: spec.base_url for slug, spec in PROVIDER_REGISTRY.items()
}

# Provider model list API endpoints (returns available models for the key)
PROVIDER_MODEL_LIST_ENDPOINTS: dict[str, str] = {
    slug: spec.models_endpoint
    for slug, spec in PROVIDER_REGISTRY.items()
    if spec.models_endpoint
}


# ── Export ────────────────────────────────────────────────────────────────

__all__ = [
    "ProviderSpec",
    "PROVIDER_REGISTRY",
    "SUPPORTED_PROVIDERS",
    "PROVIDER_PRIORITY",
    "KNOWN_PROVIDER_MODELS",
    "PROVIDER_BASE_URLS",
    "PROVIDER_MODEL_LIST_ENDPOINTS",
    "UserApiKeyCreate",
    "UserApiKeyUpdate",
    "UserApiKeyResponse",
]
