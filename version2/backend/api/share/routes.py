"""
api/share/routes.py — Public share links for conversations and charts

Authenticated endpoints (owner):
    POST   /api/conversations/{conversation_id}/share
            → create (or return existing active) conversation share link
    DELETE /api/conversations/{conversation_id}/share
            → revoke all conversation share links for this conversation
    POST   /api/conversations/{conversation_id}/messages/{message_id}/share
            → create a share link for a single chart/message

Public endpoint (no auth):
    GET    /api/share/{token}
            → sanitized payload: conversation (messages incl. charts) or single chart

Shares are stored in the `shares` collection:
    { _id, token, user_id, scope: "conversation"|"chart",
      conversation_id, message_id (chart only), created_at, revoked }
"""

from __future__ import annotations

import logging
import secrets
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request, status

from core.rate_limiter import limiter, RateLimits
from db.database import get_database
from services.auth_service import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter()

# Fields safe to expose publicly on a shared message
_PUBLIC_MESSAGE_FIELDS = {
    "id", "role", "content", "chart_config", "result_table", "sql",
    "render_intent", "show_work", "technical_details", "timestamp",
    "insights", "data_summary", "follow_up_suggestions",
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _new_token() -> str:
    # 12-char URL-safe token (~72 bits of entropy)
    return secrets.token_urlsafe(9)


async def _get_owned_conversation(conversation_id: str, user_id: str) -> dict:
    if not ObjectId.is_valid(conversation_id):
        raise HTTPException(status_code=404, detail="Conversation not found")
    db = get_database()
    conv = await db.conversations.find_one(
        {"_id": ObjectId(conversation_id), "user_id": user_id}
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


async def _create_share(user_id: str, scope: str, conversation_id: str,
                        message_id: str | None = None) -> dict:
    db = get_database()
    token = _new_token()
    doc = {
        "token": token,
        "user_id": user_id,
        "scope": scope,
        "conversation_id": conversation_id,
        "message_id": message_id,
        "created_at": _utcnow(),
        "revoked": False,
    }
    await db.shares.insert_one(doc)
    return doc


# ── Authenticated: manage shares ─────────────────────────────────────────

@router.post("/conversations/{conversation_id}/share")
@limiter.limit(RateLimits.CHAT_MESSAGE)
async def create_conversation_share(
    request: Request,
    conversation_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Create (or return the existing active) share link for a conversation."""
    conv = await _get_owned_conversation(conversation_id, current_user["id"])
    db = get_database()

    existing = await db.shares.find_one({
        "user_id": current_user["id"],
        "conversation_id": conversation_id,
        "scope": "conversation",
        "revoked": False,
    })
    if existing:
        return {
            "share_id": existing["token"],
            "url_path": f"/share/{existing['token']}",
            "scope": "conversation",
            "created_at": existing["created_at"],
            "already_existed": True,
        }

    share = await _create_share(current_user["id"], "conversation", conversation_id)
    logger.info("[Share] conversation %s shared by user %s", conversation_id[:8], current_user["id"][:8])
    return {
        "share_id": share["token"],
        "url_path": f"/share/{share['token']}",
        "scope": "conversation",
        "created_at": share["created_at"],
        "already_existed": False,
    }


@router.delete("/conversations/{conversation_id}/share")
@limiter.limit(RateLimits.CHAT_MESSAGE)
async def revoke_conversation_share(
    request: Request,
    conversation_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Revoke all active conversation-level share links for this conversation."""
    await _get_owned_conversation(conversation_id, current_user["id"])
    db = get_database()
    result = await db.shares.update_many(
        {
            "user_id": current_user["id"],
            "conversation_id": conversation_id,
            "scope": "conversation",
            "revoked": False,
        },
        {"$set": {"revoked": True, "revoked_at": _utcnow()}},
    )
    return {"revoked": result.modified_count}


@router.post("/conversations/{conversation_id}/messages/{message_id}/share")
@limiter.limit(RateLimits.CHAT_MESSAGE)
async def create_message_share(
    request: Request,
    conversation_id: str,
    message_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Create a share link for a single message (typically a chart)."""
    conv = await _get_owned_conversation(conversation_id, current_user["id"])
    messages = conv.get("messages") or []
    if not any(m.get("id") == message_id for m in messages):
        raise HTTPException(status_code=404, detail="Message not found in conversation")

    db = get_database()
    # Reuse an active chart share for the same message if one exists
    existing = await db.shares.find_one({
        "user_id": current_user["id"],
        "conversation_id": conversation_id,
        "message_id": message_id,
        "scope": "chart",
        "revoked": False,
    })
    if existing:
        return {
            "share_id": existing["token"],
            "url_path": f"/share/{existing['token']}",
            "scope": "chart",
            "created_at": existing["created_at"],
            "already_existed": True,
        }

    share = await _create_share(current_user["id"], "chart", conversation_id, message_id)
    logger.info("[Share] message %s in conversation %s shared", message_id[:12], conversation_id[:8])
    return {
        "share_id": share["token"],
        "url_path": f"/share/{share['token']}",
        "scope": "chart",
        "created_at": share["created_at"],
        "already_existed": False,
    }


# ── Public: resolve a share token ────────────────────────────────────────

def _sanitize_message(msg: dict, idx: int) -> dict:
    out = {}
    for key in _PUBLIC_MESSAGE_FIELDS:
        if key in msg and msg[key] is not None:
            out[key] = msg[key]
    out.setdefault("id", msg.get("id") or f"msg_{idx}")
    out["role"] = "assistant" if msg.get("role") in ("ai", "assistant") else msg.get("role", "assistant")
    return out


@router.get("/share/{token}")
@limiter.limit(RateLimits.DEFAULT)
async def get_shared_item(request: Request, token: str):
    """Public, unauthenticated resolution of a share link."""
    if not token or len(token) > 64:
        raise HTTPException(status_code=404, detail="Share not found")

    db = get_database()
    share = await db.shares.find_one({"token": token, "revoked": False})
    if not share:
        raise HTTPException(status_code=404, detail="Share not found or revoked")

    if not ObjectId.is_valid(share["conversation_id"]):
        raise HTTPException(status_code=404, detail="Share not found")
    conv = await db.conversations.find_one({"_id": ObjectId(share["conversation_id"])})
    if not conv:
        raise HTTPException(status_code=404, detail="Share not found")

    base = {
        "type": share["scope"],
        "dataset_name": conv.get("dataset_name") or "Dataset",
        "title": conv.get("title"),
        "created_at": share["created_at"],
        "shared_at": conv.get("updated_at") or conv.get("created_at"),
    }

    if share["scope"] == "chart" and share.get("message_id"):
        msg = next(
            (m for m in (conv.get("messages") or []) if m.get("id") == share["message_id"]),
            None,
        )
        if not msg:
            raise HTTPException(status_code=404, detail="Shared item no longer exists")
        return {**base, "messages": [_sanitize_message(msg, 0)]}

    messages = [
        _sanitize_message(m, i) for i, m in enumerate(conv.get("messages") or [])
    ]
    return {**base, "messages": messages}
