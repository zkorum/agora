"""Resolve the same published Polis result as the report in the capture transaction."""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, aliased

from . import generated_models as m


@dataclass(frozen=True, slots=True)
class ServedFrame:
    analysis_snapshot_id: int
    result_id: int
    variants_enabled: bool
    outcome: m.AnalysisResultOutcomeEnum
    participant_count: int
    vote_count: int
    vote_revision_digest: str | None
    computed_at: datetime
    survey_aggregate_snapshot_id: int | None
    view_id: int
    input_mode: m.AnalysisInputMode


def served_frame(session: Session, *, conversation_id: int) -> ServedFrame | None:
    view, snap, result = m.ConversationViewSnapshot, m.AnalysisSnapshot, m.AnalysisSnapshotResult
    inputs = m.AnalysisInputSnapshot
    conversation, close = m.Conversation, m.ConversationAnalysisClose
    publication = session.execute(
        select(close.id, close.served_input_mode, close.served_result_revision)
        .join(conversation, conversation.id == close.conversation_id)
        .where(
            conversation.id == conversation_id,
            conversation.is_closed,
            conversation.vote_buffer_drained,
            conversation.deleted_at.is_(None),
            conversation.current_content_id.is_not(None),
            ~conversation.is_importing,
            close.close_epoch == conversation.vote_buffer_epoch,
            close.source_revision == conversation.closing_target_revision,
            close.finalized_at == conversation.closed_finalized_at,
            select(m.PolisAnalysisClose.close_id)
            .where(m.PolisAnalysisClose.close_id == close.id)
            .exists(),
        )
    ).one_or_none()
    query = (
        select(
            snap.id,
            result.id,
            result.variants_enabled,
            result.outcome,
            inputs.participant_count,
            inputs.vote_count,
            inputs.vote_revision_digest,
            snap.computed_at,
        )
        .select_from(view)
        .join(
            snap,
            and_(
                snap.id == view.analysis_snapshot_id, snap.conversation_id == view.conversation_id
            ),
        )
        .join(
            result,
            and_(
                result.analysis_snapshot_id == snap.id,
                result.opinion_group_spec_id == view.opinion_group_spec_id,
            ),
        )
        .join(m.OpinionGroupSpec, m.OpinionGroupSpec.id == result.opinion_group_spec_id)
        .join(m.AnalysisSpec, m.AnalysisSpec.id == m.OpinionGroupSpec.analysis_spec_id)
        .join(inputs, inputs.id == snap.input_snapshot_id)
        .where(
            view.conversation_id == conversation_id,
            m.AnalysisSpec.analysis_family == "opinion_groups",
        )
    )
    mode = publication.served_input_mode if publication else m.AnalysisInputMode.live
    aggregate_id = view.survey_aggregate_snapshot_id.label("survey_aggregate_snapshot_id")
    if publication is None or mode == m.AnalysisInputMode.live:
        query = query.where(
            view.activated_at.is_not(None), view.close_replacement_generation.is_(None)
        )
        if publication is not None:
            query = query.where(snap.data_generation == publication.served_result_revision)
    else:
        # Bind to this close's original view or its explicitly published replacement.
        # A newer requested revision must not affect the export until it is served.
        binding = m.PolisAnalysisClose
        query = query.join(
            binding,
            and_(
                binding.close_id == publication.id,
                binding.conversation_id == view.conversation_id,
                binding.opinion_group_spec_id == view.opinion_group_spec_id,
            ),
        )
        if publication.served_result_revision is None:
            query = query.where(view.id == binding.original_view_snapshot_id)
        else:
            generation = m.PolisAnalysisCloseGeneration
            original = aliased(view)
            query = (
                query.join(
                    generation,
                    and_(
                        generation.close_id == binding.close_id,
                        generation.conversation_id == view.conversation_id,
                        generation.data_generation == view.close_replacement_generation,
                    ),
                )
                .join(original, original.id == binding.original_view_snapshot_id)
                .where(
                    generation.data_generation == publication.served_result_revision,
                    generation.published_at.is_not(None),
                )
            )
            aggregate_id = func.coalesce(
                view.survey_aggregate_snapshot_id, original.survey_aggregate_snapshot_id
            ).label("survey_aggregate_snapshot_id")
    row = (
        session.execute(
            query.add_columns(aggregate_id, view.id)
            .order_by(view.created_at.desc(), view.id.desc())
            .limit(1)
        )
        .tuples()
        .one_or_none()
    )
    return ServedFrame(*row, input_mode=mode) if row is not None else None
