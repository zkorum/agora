"""Resolve the selected activity survey questions for a private QV calculation."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from sqlalchemy import func, select, tuple_, type_coerce
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import aliased

from credit_voting_worker.generated_models import (
    Conversation,
    ConversationLink,
    ConversationType,
    QvCalculation,
    QvInputBallotEligibility,
    QvInputSnapshot,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyQuestionType,
    SurveyResponse,
    User,
)

if TYPE_CHECKING:
    from collections.abc import Set
    from uuid import UUID

    from sqlalchemy.orm import Session


@dataclass(frozen=True)
class SelectedActivityQuestion:
    question_id: int
    semantic_version: int


@dataclass(frozen=True)
class ActivityQuestionMatches:
    conversation_id: int
    content_public_id: UUID
    survey_revision: int
    public_suppression_enabled: bool
    by_ballot: dict[int, int] = field(default_factory=dict, repr=False)


def selected_activity_questions(questions: Set[SelectedActivityQuestion]):
    """Only the target's survey and its active, directly linked same-project Mapping."""
    mapping = aliased(Conversation)
    return (
        select(
            SurveyQuestion.id,
            SurveyQuestion.conversation_id,
            SurveyQuestion.current_semantic_version,
            SurveyQuestionContent.public_id,
            SurveyConfig.current_revision,
            SurveyQuestion.is_public_aggregate_suppression_enabled,
        )
        .select_from(Conversation)
        .outerjoin(ConversationLink, ConversationLink.target_conversation_id == Conversation.id)
        .outerjoin(
            mapping,
            (mapping.id == ConversationLink.source_conversation_id)
            & (mapping.project_id == Conversation.project_id)
            & (mapping.conversation_type == ConversationType.polis)
            & mapping.deleted_at.is_(None)
            & mapping.current_content_id.is_not(None)
            & mapping.is_importing.is_(False),
        )
        .join(
            SurveyConfig,
            (SurveyConfig.conversation_id == Conversation.id)
            | (SurveyConfig.conversation_id == mapping.id),
        )
        .join(SurveyQuestion, SurveyQuestion.survey_config_id == SurveyConfig.id)
        .join(SurveyQuestionContent, SurveyQuestionContent.id == SurveyQuestion.current_content_id)
        .where(
            Conversation.deleted_at.is_(None),
            Conversation.current_content_id.is_not(None),
            SurveyConfig.deleted_at.is_(None),
            tuple_(SurveyQuestion.id, SurveyQuestion.current_semantic_version).in_(
                [(q.question_id, q.semantic_version) for q in questions]
            ),
            SurveyQuestion.question_type == SurveyQuestionType.choice,
            type_coerce(SurveyQuestionContent.constraints, JSONB).contains(
                {"type": "choice", "minSelections": 1, "maxSelections": 1}
            ),
            ~type_coerce(SurveyQuestionContent.constraints, JSONB).contains({"multiple": True}),
            SurveyQuestionContent.constraints["geography"].as_string().is_(None),
        )
    )


def resolve_activity_survey_matches(
    *, session: Session, snapshot_id: UUID, questions: Set[SelectedActivityQuestion]
) -> dict[SelectedActivityQuestion, ActivityQuestionMatches]:
    """An absent question is unavailable; a usable question can have no matching ballots."""
    if not questions:
        return {}
    sources = (
        selected_activity_questions(questions)
        .join(QvCalculation, QvCalculation.conversation_id == Conversation.id)
        .join(QvInputSnapshot, QvInputSnapshot.calculation_id == QvCalculation.id)
        .where(QvInputSnapshot.id == snapshot_id)
        .cte("selected_questions")
    )
    valid_matches = (
        select(
            SurveyAnswer.survey_question_id,
            QvInputBallotEligibility.ballot_index,
            func.min(SurveyQuestionOption.id).label("option_id"),
        )
        .select_from(sources)
        .join(SurveyAnswer, SurveyAnswer.survey_question_id == sources.c.id)
        .join(SurveyResponse, SurveyResponse.id == SurveyAnswer.survey_response_id)
        .join(
            QvInputBallotEligibility,
            QvInputBallotEligibility.user_id == SurveyResponse.participant_id,
        )
        .join(User, User.id == QvInputBallotEligibility.user_id)
        .join(SurveyAnswerOption, SurveyAnswerOption.survey_answer_id == SurveyAnswer.id)
        .join(
            SurveyQuestionOption,
            SurveyQuestionOption.id == SurveyAnswerOption.survey_question_option_id,
        )
        .where(
            QvInputBallotEligibility.snapshot_id == snapshot_id,
            QvInputBallotEligibility.is_account_hidden.is_(False),
            User.is_deleted.is_(False),
            SurveyResponse.withdrawn_at.is_(None),
            SurveyAnswer.deleted_at.is_(None),
            SurveyAnswer.answered_question_semantic_version == sources.c.current_semantic_version,
            SurveyAnswerOption.deleted_at.is_(None),
        )
        .group_by(SurveyAnswer.survey_question_id, QvInputBallotEligibility.ballot_index)
        # Count retired selections too: one current plus one retired selection
        # is not a valid single-choice answer.
        .having(func.count() == 1, func.count(SurveyQuestionOption.current_content_id) == 1)
        .subquery()
    )
    rows = session.execute(
        select(
            sources.c.id,
            sources.c.conversation_id,
            sources.c.current_semantic_version,
            sources.c.public_id,
            sources.c.current_revision,
            sources.c.is_public_aggregate_suppression_enabled,
            valid_matches.c.ballot_index,
            valid_matches.c.option_id,
        )
        .select_from(sources)
        .outerjoin(valid_matches, valid_matches.c.survey_question_id == sources.c.id)
        .execution_options(yield_per=1000)
    ).tuples()
    results: dict[SelectedActivityQuestion, ActivityQuestionMatches] = {}
    for question_id, cid, version, content_id, revision, protected, index, option_id in rows:
        key = SelectedActivityQuestion(question_id, version)
        if key not in results:
            results[key] = ActivityQuestionMatches(cid, content_id, revision, protected)
        if index is not None and option_id is not None:
            results[key].by_ballot[index] = option_id
    return results
