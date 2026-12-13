from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from sqlalchemy import and_, insert, or_, select
from sqlalchemy.orm import aliased

from agora_analysis_worker_shared.analysis_lifecycle import current_polis_close_condition
from agora_analysis_worker_shared.generated_models import (
    AnalysisInputMode,
    AnalysisResultOutcomeEnum,
    AnalysisSnapshotResult,
    Conversation,
    ConversationAnalysisClose,
    ConversationViewSnapshot,
    ConversationViewSnapshotCheckpointReason,
    OpinionGroupCandidate,
    OpinionGroupCandidateAssessment,
    OpinionGroupVariant,
    PolisAnalysisClose,
    PolisAnalysisCloseGeneration,
    RealtimeEventOutbox,
)

if TYPE_CHECKING:
    from collections.abc import Iterable

    from sqlalchemy import ColumnElement
    from sqlalchemy.orm import Session
    from sqlalchemy.sql.selectable import ScalarSelect


@dataclass(frozen=True)
class AnalysisUpdate:
    view_id: int
    conversation_id: int
    is_finalized: bool
    payload: dict[str, object]


def view_snapshot_is_checkpoint() -> ColumnElement[bool]:
    return (
        select(ConversationViewSnapshotCheckpointReason.id)
        .where(
            ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id
            == ConversationViewSnapshot.id
        )
        .exists()
    )


def published_closing_checkpoint_id() -> ScalarSelect[int]:
    """Resolve the API's historical checkpoint or still-served Closing result."""
    view = ConversationViewSnapshot
    generation = PolisAnalysisCloseGeneration
    newer = aliased(PolisAnalysisCloseGeneration)
    newer_published = (
        select(newer.data_generation)
        .where(
            newer.close_id == generation.close_id,
            newer.data_generation > generation.data_generation,
            newer.published_at.is_not(None),
        )
        .exists()
    )
    still_served = (
        select(ConversationAnalysisClose.id)
        .join(Conversation, Conversation.id == ConversationAnalysisClose.conversation_id)
        .where(
            ConversationAnalysisClose.id == generation.close_id,
            current_polis_close_condition(),
            ConversationAnalysisClose.served_input_mode == AnalysisInputMode.closing,
            ConversationAnalysisClose.served_result_revision == generation.data_generation,
        )
        .correlate(generation)
        .exists()
    )
    return (
        select(PolisAnalysisClose.original_view_snapshot_id)
        .join(generation, generation.close_id == PolisAnalysisClose.close_id)
        .where(
            generation.conversation_id == view.conversation_id,
            generation.data_generation == view.close_replacement_generation,
            generation.published_at.is_not(None),
            PolisAnalysisClose.conversation_id == view.conversation_id,
            PolisAnalysisClose.opinion_group_spec_id == view.opinion_group_spec_id,
            or_(~newer_published, still_served),
        )
        .correlate(view)
        .scalar_subquery()
    )


def _fetch_displayable_group_counts_by_view_snapshot_id(
    session: Session, *, view_ids: list[int]
) -> dict[int, list[int]]:
    rows = session.execute(
        select(ConversationViewSnapshot.id, OpinionGroupVariant.group_count)
        .join(
            AnalysisSnapshotResult,
            and_(
                AnalysisSnapshotResult.analysis_snapshot_id
                == ConversationViewSnapshot.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id
                == ConversationViewSnapshot.opinion_group_spec_id,
            ),
        )
        .join(
            OpinionGroupCandidate,
            OpinionGroupCandidate.snapshot_result_id == AnalysisSnapshotResult.id,
        )
        .join(
            OpinionGroupVariant,
            OpinionGroupVariant.id == OpinionGroupCandidate.opinion_group_variant_id,
        )
        .join(
            OpinionGroupCandidateAssessment,
            OpinionGroupCandidateAssessment.candidate_id == OpinionGroupCandidate.id,
        )
        .where(
            ConversationViewSnapshot.id.in_(view_ids),
            AnalysisSnapshotResult.outcome == AnalysisResultOutcomeEnum.success,
            OpinionGroupCandidate.outcome == AnalysisResultOutcomeEnum.success,
            OpinionGroupCandidateAssessment.hidden_reason.is_(None),
            OpinionGroupCandidateAssessment.selection_score.is_not(None),
        )
        .order_by(ConversationViewSnapshot.id, OpinionGroupVariant.group_count)
    )
    counts: dict[int, list[int]] = {}
    for view_id, group_count in rows:
        counts.setdefault(view_id, []).append(group_count)
    return counts


def fetch_analysis_updates(
    session: Session, *, view_ids: Iterable[int], published_close_replacement: bool = False
) -> list[AnalysisUpdate]:
    ids = sorted(set(view_ids))
    if not ids:
        return []

    counts = _fetch_displayable_group_counts_by_view_snapshot_id(session, view_ids=ids)
    view = ConversationViewSnapshot
    rows = session.execute(
        select(
            Conversation.slug_id,
            Conversation.closed_finalized_at,
            view.conversation_id,
            view.id,
            view.analysis_snapshot_id,
            view.opinion_count,
            view.vote_count,
            view.participant_count,
            view.total_opinion_count,
            view.total_vote_count,
            view.total_participant_count,
            view.moderated_opinion_count,
            view.hidden_opinion_count,
            view.is_closed,
            view.close_replacement_generation,
            view_snapshot_is_checkpoint().label("is_checkpoint"),
            published_closing_checkpoint_id().label("closing_checkpoint_id"),
        )
        .join(Conversation, Conversation.id == view.conversation_id)
        .where(
            view.id.in_(ids),
            view.close_replacement_generation.is_not(None)
            if published_close_replacement
            else or_(
                view.activated_at.is_not(None), view.close_replacement_generation.is_not(None)
            ),
            view.analysis_snapshot_id.is_not(None),
        )
    )
    return [
        AnalysisUpdate(
            view_id=row.id,
            conversation_id=row.conversation_id,
            is_finalized=row.closed_finalized_at is not None,
            payload={
                "conversationSlugId": row.slug_id,
                "conversationViewSnapshotId": row.id,
                "analysisSnapshotId": row.analysis_snapshot_id,
                "changeKind": "snapshot",
                "checkpointChanged": row.is_checkpoint,
                **(
                    {"closingCheckpointIds": [row.closing_checkpoint_id]}
                    if row.closing_checkpoint_id is not None
                    else {}
                ),
                "displayableGroupCounts": counts.get(row.id, []),
                "opinionCount": row.opinion_count,
                "voteCount": row.vote_count,
                "participantCount": row.participant_count,
                "totalOpinionCount": row.total_opinion_count,
                "totalVoteCount": row.total_vote_count,
                "totalParticipantCount": row.total_participant_count,
                "moderatedOpinionCount": row.moderated_opinion_count,
                "hiddenOpinionCount": row.hidden_opinion_count,
                "isClosed": row.is_closed,
            },
        )
        for row in rows
        if row.close_replacement_generation is None or row.closing_checkpoint_id is not None
    ]


def queue_analysis_updates(session: Session, updates: list[AnalysisUpdate]) -> None:
    if not updates:
        return
    created_at = datetime.now(UTC)
    timestamp = int(created_at.timestamp() * 1000)
    values = [
        {
            "event_type": "conversation_analysis_updated",
            "created_at": created_at,
            "payload": {**event.payload, "timestamp": timestamp},
        }
        for event in updates
    ]
    session.execute(insert(RealtimeEventOutbox).values(values))
