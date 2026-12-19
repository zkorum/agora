"""Integration tests for the scoring worker's dirty queue contract."""

from __future__ import annotations

from typing import TYPE_CHECKING

from scoring_worker.valkey_client import (
    DIRTY_KEY,
    DirtyConversation,
    mark_dirty,
    queue_depth,
    zpopmin_batch,
)

if TYPE_CHECKING:
    import valkey as valkey_lib


def test_marking_dirty_again_replaces_weight_after_a_comparison_is_undone(
    vk: valkey_lib.Valkey,
) -> None:
    mark_dirty(vk, member="42:project-vote", weight=10)
    mark_dirty(vk, member="42:project-vote", weight=3)

    assert queue_depth(vk) == 1
    assert zpopmin_batch(vk, count=1) == [
        DirtyConversation(
            conversation_id=42, slug_id="project-vote", weight=3, member="42:project-vote"
        )
    ]
    assert queue_depth(vk) == 0


def test_popping_a_bounded_batch_leaves_heavier_work_queued(vk: valkey_lib.Valkey) -> None:
    mark_dirty(vk, member="1:heavier", weight=100)
    mark_dirty(vk, member="2:lighter", weight=5)
    mark_dirty(vk, member="3:lightest", weight=1)

    assert [item.slug_id for item in zpopmin_batch(vk, count=2)] == ["lightest", "lighter"]
    assert queue_depth(vk) == 1
    assert [item.slug_id for item in zpopmin_batch(vk, count=2)] == ["heavier"]
    assert zpopmin_batch(vk, count=2) == []


def test_malformed_wakeup_does_not_discard_other_popped_work(vk: valkey_lib.Valkey) -> None:
    for weight, member in enumerate(("1:first", "bad", "2:bad:slug", "3", "2147483648:overflow")):
        mark_dirty(vk, member=member, weight=weight)

    vk.zadd(DIRTY_KEY, {b"4:\xff": 5})
    *batch, retry = zpopmin_batch(vk, count=6)
    assert batch == [
        DirtyConversation(1, "first", 0, "1:first"),
        DirtyConversation(2, "unknown", 2, "2:bad:slug"),
        DirtyConversation(3, "unknown", 3, "3"),
    ]
    assert (retry.conversation_id, retry.slug_id) == (4, "unknown")
    mark_dirty(vk, member=retry.member, weight=retry.weight)
    assert vk.zscore(DIRTY_KEY, b"4:\xff") == 5
