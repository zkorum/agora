from __future__ import annotations

from dataclasses import dataclass
from itertools import groupby
from typing import TYPE_CHECKING

from agora_analysis_worker_shared.generated_models import SurveyQuestionType
from agora_analysis_worker_shared.survey_aggregates import (
    SurveyAnswerSnapshot,
    SurveyConfigSnapshot,
    SurveyOptionSnapshot,
    SurveyQuestionSnapshot,
    SurveyResponseSnapshot,
    is_survey_response_complete_valid,
)
from sqlalchemy import Nullable, func, select

from credit_voting_worker.generated_models import (
    ConversationParticipant,
    CreditVotingConfig,
    QvAllocation,
    QvResponse,
    QvResponseVersion,
    RankingItem,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyResponse,
    User,
)
from credit_voting_worker.generated_rules import QV_RULE_VERSION
from credit_voting_worker.project_survey import (
    ProjectSurvey,
    load_project_survey,
    project_survey_eligible_accounts,
)
from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from collections.abc import Collection, Mapping, Sequence
    from uuid import UUID

    from sqlalchemy import Select
    from sqlalchemy.orm import Session
    from sqlalchemy.sql.elements import ColumnElement


@dataclass(frozen=True)
class QvItemInput:
    slug_id: str
    content_id: int


@dataclass(frozen=True)
class QvAllocationInput:
    item_slug_id: str
    votes: int


def project_live_ballot(
    *,
    version: QvResponseVersion,
    allocations: Sequence[QvAllocation],
    config: CreditVotingConfig,
    items: Mapping[int, QvItemInput],
) -> tuple[QvAllocationInput, ...]:
    """Validate the saved ballot before projecting current item availability."""
    if (
        not allocations
        or version.credit_budget != config.credit_budget
        or version.credit_pricing != "quadratic"
        or version.allow_opposition != config.allow_opposition
        or version.rule_version != QV_RULE_VERSION
        or version.statement_set_revision != config.statement_set_revision
        or sum(row.votes**2 for row in allocations) != version.credits_spent
        or not 1 <= version.credits_spent <= config.credit_budget
    ):
        raise InvalidInputError("Unsupported QV ballot provenance")
    if any(
        row.votes == 0
        or row.votes**2 > config.credit_budget
        or (row.votes < 0 and not config.allow_opposition)
        for row in allocations
    ):
        raise InvalidInputError("Invalid QV ballot allocations")

    projected: list[QvAllocationInput] = []
    for row in allocations:
        item = items.get(row.item_id)
        if item is not None and item.content_id == row.content_id and row.deleted_at is None:
            # Exclusion never transfers credits or changes surviving signed votes.
            projected.append(QvAllocationInput(item_slug_id=item.slug_id, votes=row.votes))
    return tuple(projected)


def _available_allocation_condition() -> ColumnElement[bool]:
    return (
        select(QvAllocation.item_id)
        .join(RankingItem, RankingItem.id == QvAllocation.item_id)
        .where(
            QvAllocation.version_id == QvResponse.current_version_id,
            QvAllocation.deleted_at.is_(None),
            RankingItem.current_content_id == QvAllocation.content_id,
            RankingItem.deleted_at.is_(None),
            RankingItem.account_hidden_at.is_(None),
            RankingItem.is_seed.is_(True),
        )
        .exists()
    )


def eligible_response_query(*, conversation_id: int) -> Select[tuple[UUID, UUID]]:
    """Account-eligible saved ballots; capture validates before projecting choices."""
    return (
        select(QvResponseVersion.id, User.id)
        .select_from(QvResponse)
        .join(ConversationParticipant, ConversationParticipant.id == QvResponse.participant_id)
        .join(User, User.id == ConversationParticipant.user_id)
        .join(QvResponseVersion, QvResponseVersion.id == QvResponse.current_version_id)
        .where(
            QvResponse.conversation_id == conversation_id,
            QvResponse.deleted_at.is_(None),
            QvResponse.account_hidden_at.is_(None),
            QvResponseVersion.deleted_at.is_(None),
            User.is_deleted.is_(False),
        )
    )


def _load_activity_survey(*, session: Session, conversation_id: int) -> SurveyConfigSnapshot | None:
    config = session.scalars(
        select(SurveyConfig).where(
            SurveyConfig.conversation_id == conversation_id,
            SurveyConfig.deleted_at.is_(None),
        )
    ).one_or_none()
    if config is None:
        return None
    questions = (
        session.execute(
            select(SurveyQuestion, SurveyQuestionContent.constraints)
            .join(
                SurveyQuestionContent, SurveyQuestionContent.id == SurveyQuestion.current_content_id
            )
            .where(SurveyQuestion.survey_config_id == config.id)
        )
        .tuples()
        .all()
    )
    options_by_question: dict[int, list[SurveyOptionSnapshot]] = {}
    if questions:
        options = session.scalars(
            select(SurveyQuestionOption).where(
                SurveyQuestionOption.survey_question_id.in_([q.id for q, _ in questions]),
                SurveyQuestionOption.current_content_id.is_not(None),
            )
        )
        for option in options:
            options_by_question.setdefault(option.survey_question_id, []).append(
                SurveyOptionSnapshot(
                    id=option.id,
                    slug_id=option.slug_id,
                    display_order=option.display_order,
                    option_text="",
                )
            )
    return SurveyConfigSnapshot(
        id=config.id,
        current_revision=config.current_revision,
        questions=[
            SurveyQuestionSnapshot(
                id=q.id,
                slug_id=q.slug_id,
                display_order=q.display_order,
                question_type=SurveyQuestionType(q.question_type.value),
                question_text="",
                is_required=q.is_required,
                is_public_aggregate_suppression_enabled=q.is_public_aggregate_suppression_enabled,
                current_semantic_version=q.current_semantic_version,
                constraints=constraints,
                options=options_by_question.get(q.id, []),
            )
            for q, constraints in questions
        ],
    )


def _activity_survey_eligible_accounts(
    *,
    session: Session,
    conversation_id: int,
    config: SurveyConfigSnapshot,
    account_ids: Collection[UUID],
) -> set[UUID]:
    # Keep retired selected options: an invalid choice must not turn into an explicit skip.
    rows = session.execute(
        select(
            SurveyResponse.participant_id,
            SurveyAnswer.survey_question_id,
            SurveyAnswer.answered_question_semantic_version,
            SurveyAnswer.text_value_html,
            SurveyAnswer.text_value_plain_text,
            Nullable(
                func.array_agg(SurveyQuestionOption.slug_id).filter(
                    SurveyQuestionOption.id.is_not(None)
                )
            ),
        )
        .join_from(
            SurveyResponse, SurveyAnswer, SurveyAnswer.survey_response_id == SurveyResponse.id
        )
        .outerjoin(
            SurveyAnswerOption,
            (SurveyAnswerOption.survey_answer_id == SurveyAnswer.id)
            & SurveyAnswerOption.deleted_at.is_(None),
        )
        .outerjoin(
            SurveyQuestionOption,
            SurveyQuestionOption.id == SurveyAnswerOption.survey_question_option_id,
        )
        .where(
            SurveyResponse.conversation_id == conversation_id,
            SurveyResponse.participant_id.in_(account_ids),
            SurveyResponse.withdrawn_at.is_(None),
            SurveyAnswer.survey_question_id.in_([q.id for q in config.questions]),
            SurveyAnswer.deleted_at.is_(None),
        )
        .group_by(SurveyResponse.participant_id, SurveyAnswer.id)
        .order_by(SurveyResponse.participant_id)
        .execution_options(yield_per=500)
    ).tuples()
    eligible: set[UUID] = set()
    for participant_id, answers in groupby(rows, key=lambda row: row[0]):
        response = SurveyResponseSnapshot(
            participant_id=participant_id,
            withdrawn=False,
            answers_by_question_id={
                question_id: SurveyAnswerSnapshot(
                    question_id, version, list(choices or ()), html, text
                )
                for _, question_id, version, html, text, choices in answers
            },
        )
        if is_survey_response_complete_valid(config=config, response=response):
            eligible.add(participant_id)
    return eligible


@dataclass(frozen=True)
class ParticipationSurveys:
    project: ProjectSurvey | None
    activity: SurveyConfigSnapshot | None


def load_participation_surveys(
    *, session: Session, conversation_id: int, project_id: int
) -> ParticipationSurveys | None:
    project = load_project_survey(session, project_id)
    activity = _load_activity_survey(session=session, conversation_id=conversation_id)
    if not ((project and project.questions) or (activity and activity.questions)):
        return None
    return ParticipationSurveys(project=project, activity=activity)


def survey_eligible_accounts(
    *,
    session: Session,
    conversation_id: int,
    surveys: ParticipationSurveys,
    account_ids: Collection[UUID],
) -> set[UUID]:
    eligible = (
        project_survey_eligible_accounts(
            session=session, survey=surveys.project, account_ids=account_ids
        )
        if surveys.project is not None
        else set(account_ids)
    )
    if not eligible or surveys.activity is None or not surveys.activity.questions:
        return eligible
    return _activity_survey_eligible_accounts(
        session=session,
        conversation_id=conversation_id,
        config=surveys.activity,
        account_ids=eligible,
    )


def count_live_participants(*, session: Session, conversation_id: int, project_id: int) -> int:
    candidates = eligible_response_query(conversation_id=conversation_id).where(
        _available_allocation_condition()
    )
    surveys = load_participation_surveys(
        session=session, conversation_id=conversation_id, project_id=project_id
    )
    if surveys is None:
        return session.scalars(select(func.count()).select_from(candidates.subquery())).one()
    total = 0
    # Bound the SQL IN lists and Python memory; never load sparse ballot values to count people.
    account_ids = session.scalars(
        candidates.with_only_columns(User.id).execution_options(yield_per=500)
    )
    for batch in account_ids.partitions(500):
        total += len(
            survey_eligible_accounts(
                session=session,
                conversation_id=conversation_id,
                surveys=surveys,
                account_ids=batch,
            )
        )
    return total
