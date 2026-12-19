"""Valkey operations: weighted dirty set via Sorted Set (ZADD / ZPOPMIN).

Score = comparison count (proxy for Solidago runtime).
ZPOPMIN grabs lightest conversations first (lowest latency for users).
ZADD deduplicates by member and always updates the score.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from valkey import Valkey, from_url

log = logging.getLogger(__name__)
DIRTY_KEY = "scoring:dirty:solidago"


def create_queue_client(url: str) -> Valkey:
    # A decode failure would lose the entire popped batch. Preserve invalid bytes for retries.
    return from_url(url, decode_responses=True, encoding_errors="surrogateescape")


def mark_dirty(vk: Valkey, *, member: str, weight: int) -> None:
    """Add/update a conversation in the dirty sorted set.

    Member format: "convId:slugId".
    Score = comparison count. Always overwrites (users can undo comparisons,
    reducing the count). Dedup: ZADD on existing member updates the score.
    """
    vk.zadd(DIRTY_KEY, {member: weight})


@dataclass(frozen=True)
class DirtyConversation:
    conversation_id: int
    slug_id: str
    weight: int
    member: str


def _parse_wakeup(member: str, score: float) -> DirtyConversation | None:
    raw_id, _, slug = member.partition(":")
    if not re.fullmatch(r"[1-9][0-9]{0,9}", raw_id):
        return None
    conversation_id = int(raw_id)
    if conversation_id > 2_147_483_647 or not score.is_integer() or score < 0:
        return None
    # Retrying needs the exact member. Only the slug may reach diagnostics.
    return DirtyConversation(
        conversation_id=conversation_id,
        slug_id=slug if re.fullmatch(r"[a-zA-Z0-9_-]{1,22}", slug) else "unknown",
        weight=int(score),
        member=member,
    )


def zpopmin_batch(vk: Valkey, *, count: int) -> list[DirtyConversation]:
    """Atomically grab up to `count` lightest conversations.

    ZPOPMIN removes and returns members with the lowest scores.
    Lightest-first = fastest to process = lowest user-facing latency.

    Member format: "convId:slugId" (set by API's ZADD).
    """
    results = vk.zpopmin(DIRTY_KEY, count)
    batch: list[DirtyConversation] = []
    for member, score in results:
        item = _parse_wakeup(member, score)
        if item is not None:
            batch.append(item)
    if rejected := len(results) - len(batch):
        log.warning("Skipped %d malformed scoring wakeups", rejected)
    return batch


def queue_depth(vk: Valkey) -> int:
    """Number of conversations waiting to be scored (O(1)).

    Used for monitoring and future autoscaling decisions.
    """
    return vk.zcard(DIRTY_KEY)
