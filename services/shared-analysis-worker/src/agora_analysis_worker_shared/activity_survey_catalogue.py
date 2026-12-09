from __future__ import annotations

from typing import TYPE_CHECKING

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import and_, select

from agora_analysis_worker_shared.generated_models import (
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyQuestionOptionContent,
)
from agora_analysis_worker_shared.survey_aggregates import (
    SurveyConfigSnapshot,
    SurveyOptionSnapshot,
    SurveyQuestionSnapshot,
)

STRING_OBJECT_DICT_ADAPTER = TypeAdapter(dict[str, object])

if TYPE_CHECKING:
    from sqlalchemy.orm import Session


def _parse_string_object_dict(value: object) -> dict[str, object]:
    try:
        return STRING_OBJECT_DICT_ADAPTER.validate_python(value)
    except ValidationError:
        return {}


def fetch_active_survey_configs(
    session: Session,
    *,
    conversation_ids: list[int],
) -> dict[int, SurveyConfigSnapshot]:
    if not conversation_ids:
        return {}
    config_query = select(
        SurveyConfig.id,
        SurveyConfig.conversation_id,
        SurveyConfig.current_revision,
    ).where(
        and_(
            SurveyConfig.conversation_id.in_(sorted(set(conversation_ids))),
            SurveyConfig.deleted_at.is_(None),
        )
    )
    config_rows = session.execute(
        config_query.order_by(SurveyConfig.conversation_id, SurveyConfig.id)
    ).all()
    config_by_conversation_id = {row.conversation_id: row for row in config_rows}
    if not config_by_conversation_id:
        return {}

    question_query = (
        select(
            SurveyQuestion.id,
            SurveyQuestion.survey_config_id,
            SurveyQuestion.slug_id,
            SurveyQuestion.question_type,
            SurveyQuestion.current_semantic_version,
            SurveyQuestion.display_order,
            SurveyQuestion.is_required,
            SurveyQuestion.is_public_aggregate_suppression_enabled,
            SurveyQuestionContent.question_text,
            SurveyQuestionContent.constraints,
            SurveyQuestionContent.public_id,
            SurveyQuestionContent.id.label("content_id"),
        )
        .join(
            SurveyQuestionContent,
            SurveyQuestion.current_content_id == SurveyQuestionContent.id,
        )
        .where(
            and_(
                SurveyQuestion.survey_config_id.in_(
                    [row.id for row in config_by_conversation_id.values()]
                ),
                SurveyQuestion.current_content_id.is_not(None),
            )
        )
    )
    question_rows = session.execute(
        question_query.order_by(SurveyQuestion.survey_config_id, SurveyQuestion.display_order)
    ).all()
    question_ids = [row.id for row in question_rows]
    options_by_question_id: dict[int, list[SurveyOptionSnapshot]] = {}
    if question_ids:
        option_rows = session.execute(
            select(
                SurveyQuestionOption.id,
                SurveyQuestionOption.survey_question_id,
                SurveyQuestionOption.slug_id,
                SurveyQuestionOptionContent.id.label("content_id"),
                SurveyQuestionOption.allows_text,
                SurveyQuestionOption.display_order,
                SurveyQuestionOptionContent.option_text,
            )
            .join(
                SurveyQuestionOptionContent,
                SurveyQuestionOption.current_content_id == SurveyQuestionOptionContent.id,
            )
            .where(
                and_(
                    SurveyQuestionOption.survey_question_id.in_(question_ids),
                    SurveyQuestionOption.current_content_id.is_not(None),
                )
            )
            .order_by(
                SurveyQuestionOption.survey_question_id,
                SurveyQuestionOption.display_order,
            )
        ).all()

        for row in option_rows:
            options_by_question_id.setdefault(row.survey_question_id, []).append(
                SurveyOptionSnapshot(
                    id=row.id,
                    slug_id=row.slug_id,
                    display_order=row.display_order,
                    option_text=row.option_text,
                    content_id=row.content_id,
                    allows_text=row.allows_text,
                )
            )

    questions_by_config_id: dict[int, list[SurveyQuestionSnapshot]] = {}
    for row in question_rows:
        constraints = _parse_string_object_dict(row.constraints)
        questions_by_config_id.setdefault(row.survey_config_id, []).append(
            SurveyQuestionSnapshot(
                id=row.id,
                slug_id=row.slug_id,
                display_order=row.display_order,
                question_type=row.question_type,
                question_text=row.question_text,
                is_required=row.is_required,
                is_public_aggregate_suppression_enabled=(
                    row.is_public_aggregate_suppression_enabled
                ),
                current_semantic_version=row.current_semantic_version,
                constraints=constraints,
                content_public_id=row.public_id,
                content_id=row.content_id,
                options=options_by_question_id.get(row.id, []),
            )
        )

    return {
        conversation_id: SurveyConfigSnapshot(
            id=row.id,
            current_revision=row.current_revision,
            questions=questions_by_config_id.get(row.id, []),
        )
        for conversation_id, row in config_by_conversation_id.items()
    }
