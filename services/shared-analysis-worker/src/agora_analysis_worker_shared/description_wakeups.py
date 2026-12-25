from __future__ import annotations

import logging
from typing import TYPE_CHECKING, cast

from valkey import Valkey
from valkey.exceptions import ValkeyError

from agora_analysis_worker_shared.valkey_client import now_ms

if TYPE_CHECKING:
    from collections.abc import Callable

log = logging.getLogger(__name__)
DESCRIPTION_DIRTY = "analysis:descriptions:dirty"
TRANSLATION_DIRTY = "analysis:translations:dirty"


def connect_wakeups(url: str) -> Valkey | None:
    try:
        from_url = cast("Callable[..., Valkey]", Valkey.from_url)
        return from_url(url, decode_responses=True, socket_connect_timeout=0.5, socket_timeout=7)
    except (ValueError, ValkeyError):
        log.warning("Description wakeups unavailable; retaining database polling")
        return None


def wait_for_descriptions(
    client: Valkey, *, translating: bool, timeout: float, limit: int
) -> list[int] | None:
    key = TRANSLATION_DIRTY if translating else DESCRIPTION_DIRTY
    try:
        pop = cast("Callable[..., list[object] | None]", client.bzmpop)
        result = pop(timeout, 1, [key], min=True, count=limit)
        if not result:
            return []
        items = cast("list[tuple[str, float]]", result[1])
        return [
            int(member)
            for member, _ in items
            if member.isdecimal() and 0 < int(member) <= 2**31 - 1
        ]
    except (OSError, ValueError, ValkeyError):
        log.warning("Description wakeup read failed; retaining database polling")
        return None


def wake_translations(client: Valkey, conversation_ids: list[int]) -> None:
    try:
        client.zadd(TRANSLATION_DIRTY, {str(key): now_ms() for key in conversation_ids}, nx=True)
    except (OSError, ValkeyError):
        log.warning("Translation wakeup failed; work remains in PostgreSQL")
