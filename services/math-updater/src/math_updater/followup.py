from __future__ import annotations

from typing import TYPE_CHECKING

from agora_analysis_worker_shared.analysis_lifecycle import (
    closing_retry_ready_condition,
    current_polis_work_revision,
    vote_buffer_ready_for_analysis,
)
from agora_analysis_worker_shared.generated_models import (
    AnalysisWorkState,
    Conversation,
    ConversationType,
    PolisConversationConfig,
)
from sqlalchemy import and_, func, or_, select, tuple_
from sqlalchemy.orm import Session, aliased

if TYPE_CHECKING:
    from collections.abc import Sequence

    from agora_analysis_worker_shared.db import ClaimedWorkItem
    from sqlalchemy import Engine


def fetch_ready_sibling_conversation_ids(
    primary_engine: Engine,
    *,
    claims: Sequence[ClaimedWorkItem],
    analysis_engine_epoch: int,
) -> list[int]:
    """Find work sharing a popped conversation key after its other mode committed."""
    if not claims:
        return []

    generation = current_polis_work_revision()
    running = aliased(AnalysisWorkState)
    active_lease = (
        select(running.id)
        .where(
            running.conversation_id == AnalysisWorkState.conversation_id,
            running.running_data_generation.is_not(None),
            running.lease_expires_at >= func.now(),
        )
        .exists()
    )
    query = (
        select(AnalysisWorkState.conversation_id)
        .distinct()
        .join(Conversation, Conversation.id == AnalysisWorkState.conversation_id)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .where(
            tuple_(AnalysisWorkState.conversation_id, AnalysisWorkState.uses_closing_inputs).in_(
                [(claim.conversation_id, not claim.uses_closing_inputs) for claim in claims]
            ),
            Conversation.current_content_id.is_not(None),
            Conversation.is_importing.is_(False),
            Conversation.conversation_type == ConversationType.polis,
            Conversation.deleted_at.is_(None),
            vote_buffer_ready_for_analysis(),
            ~active_lease,
            generation > AnalysisWorkState.last_completed_data_generation,
            # A Closing claim can finish after reopening. Its bound revision
            # disappears, but Live can already have new inputs.
            or_(
                Conversation.is_closed.is_(False),
                closing_retry_ready_condition(data_generation=generation),
            ),
            or_(
                and_(Conversation.is_closed.is_(True), Conversation.closed_finalized_at.is_(None)),
                AnalysisWorkState.non_retryable_generation.is_(None),
                generation > AnalysisWorkState.non_retryable_generation,
                analysis_engine_epoch
                > func.coalesce(AnalysisWorkState.non_retryable_analysis_engine_epoch, 0),
            ),
        )
    )
    with Session(primary_engine) as session:
        return list(session.scalars(query))
