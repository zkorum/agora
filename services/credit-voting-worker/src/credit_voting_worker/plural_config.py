"""Transactional ranking configuration and work submission for trusted callers.

Neither function authenticates a facilitator or grants permission to use a
source. Call them on the writer after authorization, in the caller's transaction.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from agora_analysis_worker_shared.generated_models import PolisConversationConfig
from sqlalchemy import insert, select, tuple_

from credit_voting_worker.generated_models import (
    AnalysisInputMode,
    Conversation,
    ConversationAnalysisClose,
    ConversationType,
    PrioritizationRankingChoice,
    PrioritizationRankingConfig,
    PrioritizationRankingOption,
    PrioritizationRankingSource,
    Project,
    QvCalculation,
    QvInputSnapshot,
    QvPluralBatch,
    QvPluralMappingInput,
    SurveyQuestion,
)
from credit_voting_worker.plural_activity_survey import (
    SelectedActivityQuestion,
    selected_activity_questions,
)
from credit_voting_worker.plural_sources import (
    MappingSource,
    ProjectQuestion,
    RankingSource,
    preferred_mapping_candidates,
    project_question_versions,
)
from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from collections.abc import Mapping, Sequence
    from uuid import UUID

    from sqlalchemy.orm import Session


@dataclass(frozen=True)
class RankingChoice:
    option_id: UUID
    label: str
    # None reuses the immutable option from the preceding revision.
    new_sources: tuple[RankingSource, ...] | None = None


def _ranking_source_row(
    *, source: RankingSource, conversation_id: int, option_id: UUID, position: int
) -> PrioritizationRankingSource:
    row = PrioritizationRankingSource(
        conversation_id=conversation_id, option_id=option_id, position=position
    )
    match source:
        case SelectedActivityQuestion():
            row.activity_question_id = source.question_id
            row.semantic_version = source.semantic_version
        case ProjectQuestion():
            row.project_id = source.project_id
            row.project_question_id = source.question_id
            row.semantic_version = source.semantic_version
        case MappingSource():
            row.project_id = source.project_id
            row.mapping_conversation_id = source.conversation_id
    return row


def lock_conversation(session: Session, conversation_id: int) -> Conversation | None:
    # Keep the parent active through commit without serializing rankings in sibling activities.
    active_project = (
        select(Project.id)
        .where(Project.id == Conversation.project_id, Project.deleted_at.is_(None))
        .with_for_update(read=True)
        .exists()
    )
    return session.scalar(
        select(Conversation)
        .where(
            Conversation.id == conversation_id,
            Conversation.prioritization_type == "qv",
            Conversation.current_content_id.is_not(None),
            Conversation.deleted_at.is_(None),
            Conversation.is_importing.is_(False),
            active_project,
        )
        .with_for_update(of=Conversation)
        .execution_options(populate_existing=True)
    )


def current_configuration(
    session: Session, conversation_id: int
) -> PrioritizationRankingConfig | None:
    return session.scalar(
        select(PrioritizationRankingConfig)
        .where(PrioritizationRankingConfig.conversation_id == conversation_id)
        .order_by(PrioritizationRankingConfig.revision.desc())
        .limit(1)
    )


def _validate_new_sources(
    session: Session, conversation: Conversation, sources: set[RankingSource]
) -> None:
    project_questions = {s for s in sources if isinstance(s, ProjectQuestion)}
    versions = project_question_versions(
        session=session, project_id=conversation.project_id, selected=project_questions
    )
    if project_questions != versions.keys():
        raise InvalidInputError("Ranking source is unavailable")

    activity_questions = {s for s in sources if isinstance(s, SelectedActivityQuestion)}
    if activity_questions:
        rows = session.execute(
            selected_activity_questions(activity_questions)
            .with_only_columns(SurveyQuestion.id, SurveyQuestion.current_semantic_version)
            .where(Conversation.id == conversation.id)
        ).tuples()
        if {SelectedActivityQuestion(qid, version) for qid, version in rows} != activity_questions:
            raise InvalidInputError("Ranking source is unavailable")

    mappings = {s for s in sources if isinstance(s, MappingSource)}
    if mappings:
        ids = session.scalars(
            select(Conversation.id).where(
                Conversation.id.in_([s.conversation_id for s in mappings]),
                Conversation.project_id == conversation.project_id,
                Conversation.conversation_type == ConversationType.polis,
                Conversation.deleted_at.is_(None),
                Conversation.current_content_id.is_not(None),
                Conversation.is_importing.is_(False),
            )
        )
        if {MappingSource(conversation.project_id, id_) for id_ in ids} != mappings:
            raise InvalidInputError("Ranking source is unavailable")


def save_ranking_configuration(
    *,
    session: Session,
    conversation_id: int,
    expected_revision: int,
    choices: Sequence[RankingChoice],
    default_option_id: UUID | None,
    enabled: bool,
) -> int:
    conversation = lock_conversation(session, conversation_id)
    current = current_configuration(session, conversation_id)
    if conversation is None or expected_revision != (
        current.revision if current is not None else 0
    ):
        raise InvalidInputError("Ranking configuration is unavailable or has changed")
    option_ids = {c.option_id for c in choices}
    if len(option_ids) != len(choices) or (
        default_option_id is not None and default_option_id not in option_ids
    ):
        raise InvalidInputError("Invalid ranking options or default")
    previous = set(
        session.scalars(
            select(PrioritizationRankingChoice.option_id).where(
                PrioritizationRankingChoice.conversation_id == conversation_id,
                PrioritizationRankingChoice.revision == expected_revision,
            )
        )
    )
    _validate_new_sources(
        session,
        conversation,
        {source for choice in choices if choice.new_sources for source in choice.new_sources},
    )
    options: list[PrioritizationRankingOption] = []
    sources: list[PrioritizationRankingSource] = []
    entries: list[PrioritizationRankingChoice] = []
    revision = expected_revision + 1
    for position, choice in enumerate(choices):
        label = choice.label.strip()
        if not 1 <= len(label) <= 120:
            raise InvalidInputError("Invalid ranking label")
        if choice.new_sources is None:
            if choice.option_id not in previous:
                raise InvalidInputError("Cannot reuse a missing ranking option")
        else:
            selected = choice.new_sources
            if not selected or choice.option_id in previous:
                raise InvalidInputError("New sources require a new ranking option")
            options.append(
                PrioritizationRankingOption(
                    id=choice.option_id, conversation_id=conversation_id, ranking_rule="qv_cocm_v1"
                )
            )
            sources.extend(
                _ranking_source_row(
                    source=source,
                    conversation_id=conversation_id,
                    option_id=choice.option_id,
                    position=index,
                )
                for index, source in enumerate(selected)
            )
        entries.append(
            PrioritizationRankingChoice(
                conversation_id=conversation_id,
                revision=revision,
                position=position,
                option_id=choice.option_id,
                label=label,
            )
        )
    # Generated ORM models omit FK relationships. Flush in FK dependency order.
    session.add_all(options)
    session.flush()
    session.add_all(sources)
    session.flush()
    session.add_all(entries)
    session.flush()
    session.add(
        PrioritizationRankingConfig(
            conversation_id=conversation_id,
            revision=revision,
            default_option_id=default_option_id,
            enabled=enabled,
        )
    )
    session.flush()
    return revision


def active_capture(session: Session, conversation: Conversation, mode: AnalysisInputMode):
    close = ConversationAnalysisClose
    generation = (
        close.source_revision if mode == AnalysisInputMode.closing else close.served_result_revision
    )
    query = (
        select(close.id, QvInputSnapshot.id)
        .select_from(close)
        .join(
            QvCalculation,
            (QvCalculation.conversation_id == close.conversation_id)
            & (QvCalculation.generation == generation),
        )
        .join(
            QvInputSnapshot,
            (QvInputSnapshot.id == QvCalculation.input_snapshot_id)
            & (QvInputSnapshot.calculation_id == QvCalculation.id),
        )
        .where(
            close.conversation_id == conversation.id,
            close.close_epoch == conversation.vote_buffer_epoch,
            close.source_revision == conversation.closing_target_revision,
            close.finalized_at == conversation.closed_finalized_at,
            QvCalculation.status == "ready",
        )
    )
    if not conversation.is_closed or not conversation.vote_buffer_drained:
        return None
    if mode == AnalysisInputMode.live:
        query = query.where(close.served_input_mode == mode, close.selected_input_mode == mode)
    return session.execute(query).tuples().one_or_none()


def enqueue_plural_batch(
    *,
    session: Session,
    conversation_id: int,
    expected_revision: int,
    close_id: int,
    snapshot_id: UUID,
    mode: AnalysisInputMode,
    request_id: UUID,
    mapping_views: Mapping[int, int],
) -> int:
    """Submit authorized source selections; retry with the same request ID."""
    conversation = lock_conversation(session, conversation_id)
    if conversation is None:
        raise InvalidInputError("QV activity unavailable")
    existing = session.scalar(select(QvPluralBatch).where(QvPluralBatch.request_id == request_id))
    if existing is not None:
        existing_views = {
            r.mapping_conversation_id: r.view_snapshot_id
            for r in session.scalars(
                select(QvPluralMappingInput).where(QvPluralMappingInput.batch_id == existing.id)
            )
        }
        if (
            existing.conversation_id,
            existing.config_revision,
            existing.close_id,
            existing.snapshot_id,
            existing.input_mode,
            existing_views,
        ) != (conversation_id, expected_revision, close_id, snapshot_id, mode, dict(mapping_views)):
            raise InvalidInputError("Ranking request ID already used")
        return existing.id
    current = current_configuration(session, conversation_id)
    if (
        current is None
        or not current.enabled
        or current.revision != expected_revision
        or active_capture(session, conversation, mode) != (close_id, snapshot_id)
    ):
        raise InvalidInputError("QV ranking request no longer current")
    if mapping_views:
        selected_mappings = set(
            session.scalars(
                select(PrioritizationRankingSource.mapping_conversation_id)
                .join(
                    PrioritizationRankingChoice,
                    PrioritizationRankingChoice.option_id == PrioritizationRankingSource.option_id,
                )
                .where(
                    PrioritizationRankingChoice.conversation_id == conversation_id,
                    PrioritizationRankingChoice.revision == expected_revision,
                    PrioritizationRankingSource.mapping_conversation_id.in_(mapping_views.keys()),
                )
            )
        )
        if selected_mappings != set(mapping_views):
            raise InvalidInputError("Mapping not selected in this ranking configuration")
    batch = session.scalars(
        insert(QvPluralBatch)
        .values(
            request_id=request_id,
            conversation_id=conversation_id,
            config_revision=expected_revision,
            close_id=close_id,
            snapshot_id=snapshot_id,
            input_mode=mode,
        )
        .returning(QvPluralBatch.id)
    ).one()
    if not mapping_views:
        return batch
    revisions = dict(
        session.execute(
            select(Conversation.id, PolisConversationConfig.facilitator_preference_revision)
            .join(
                PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id
            )
            .where(Conversation.id.in_(mapping_views.keys()))
        )
        .tuples()
        .all()
    )
    pins: dict[int, int] = {}
    if mode == AnalysisInputMode.closing:
        pin = QvPluralMappingInput
        rows = session.execute(
            select(pin.mapping_conversation_id, pin.candidate_id)
            .distinct(pin.mapping_conversation_id)
            .join(QvPluralBatch, QvPluralBatch.id == pin.batch_id)
            .where(
                QvPluralBatch.close_id == close_id,
                QvPluralBatch.snapshot_id == snapshot_id,
                QvPluralBatch.input_mode == mode,
                QvPluralBatch.status == "ready",
                tuple_(pin.mapping_conversation_id, pin.view_snapshot_id).in_(
                    list(mapping_views.items())
                ),
                pin.candidate_id.is_not(None),
            )
            .order_by(pin.mapping_conversation_id, QvPluralBatch.id)
        ).tuples()
        pins.update({mapping: candidate for mapping, candidate in rows if candidate is not None})
    pins.update(
        preferred_mapping_candidates(
            session=session,
            project_id=conversation.project_id,
            views={mapping: view for mapping, view in mapping_views.items() if mapping not in pins},
        )
    )
    session.execute(
        insert(QvPluralMappingInput),
        [
            {
                "batch_id": batch,
                "mapping_conversation_id": mapping,
                "view_snapshot_id": view,
                "candidate_id": pins.get(mapping),
                "checked_preference_revision": revisions.get(mapping, 0),
            }
            for mapping, view in mapping_views.items()
        ],
    )
    return batch
