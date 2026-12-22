from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, NotRequired, TypedDict
from uuid import UUID, uuid4

from sqlalchemy import insert, select, update

from agora_analysis_worker_shared.generated_models import (
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyQuestionOptionContent,
    SurveyResponse,
)

if TYPE_CHECKING:
    from sqlalchemy import Connection


class Option(TypedDict):
    id: str
    label: str
    allowsText: NotRequired[bool]


class Question(TypedDict):
    id: str
    prompt: str
    multiple: bool
    required: bool
    options: list[Option]
    semanticVersion: NotRequired[int]
    isPublicAggregateSuppressionEnabled: NotRequired[bool]
    minSelections: NotRequired[int]
    maxSelections: NotRequired[int]


class Survey(TypedDict):
    questions: list[Question]


def publish_project_questions(
    db: Connection, *, project_id: int, revision: int, definition: Survey | None
) -> None:
    now = datetime.now(UTC)
    dates = {"created_at": now, "updated_at": now}
    if definition is None:
        db.execute(
            update(SurveyConfig)
            .where(SurveyConfig.project_id == project_id)
            .values(deleted_at=now, current_revision=revision)
        )
        return
    config = db.execute(
        insert(SurveyConfig)
        .values(project_id=project_id, current_revision=revision, **dates)
        .returning(SurveyConfig.id)
    ).scalar_one()
    for order, q in enumerate(definition["questions"]):
        question = db.execute(
            insert(SurveyQuestion)
            .values(
                survey_config_id=config,
                project_id=project_id,
                project_question_id=UUID(q["id"]),
                question_type="choice",
                choice_display="auto",
                slug_id=uuid4().hex[:8],
                display_order=order,
                current_semantic_version=q.get("semanticVersion", 1),
                is_required=q["required"],
                is_public_aggregate_suppression_enabled=q.get(
                    "isPublicAggregateSuppressionEnabled", True
                ),
                **dates,
            )
            .returning(SurveyQuestion.id)
        ).scalar_one()
        content = db.execute(
            insert(SurveyQuestionContent)
            .values(
                survey_question_id=question,
                question_text=q["prompt"],
                constraints={
                    "type": "choice",
                    "minSelections": q.get("minSelections", 1),
                    "maxSelections": q.get("maxSelections") if q["multiple"] else 1,
                    "multiple": q["multiple"],
                },
                created_at=now,
            )
            .returning(SurveyQuestionContent.id)
        ).scalar_one()
        db.execute(
            update(SurveyQuestion)
            .where(SurveyQuestion.id == question)
            .values(current_content_id=content)
        )
        for i, o in enumerate(q["options"]):
            option = db.execute(
                insert(SurveyQuestionOption)
                .values(
                    survey_question_id=question,
                    project_option_id=UUID(o["id"]),
                    slug_id=uuid4().hex[:8],
                    display_order=i,
                    allows_text=o.get("allowsText", False),
                    **dates,
                )
                .returning(SurveyQuestionOption.id)
            ).scalar_one()
            label = db.execute(
                insert(SurveyQuestionOptionContent)
                .values(survey_question_option_id=option, option_text=o["label"], created_at=now)
                .returning(SurveyQuestionOptionContent.id)
            ).scalar_one()
            db.execute(
                update(SurveyQuestionOption)
                .where(SurveyQuestionOption.id == option)
                .values(current_content_id=label)
            )


def save_project_answer(
    db: Connection,
    *,
    project_id: int,
    user_id: UUID,
    question_id: UUID,
    selected_option_ids: list[str],
    semantic_version: int = 1,
    completed: bool = True,
    write_in_version: UUID | None = None,
) -> int:
    now = datetime.now(UTC)
    dates = {"created_at": now, "updated_at": now}
    question = db.scalar(
        select(SurveyQuestion.id).where(
            SurveyQuestion.project_id == project_id,
            SurveyQuestion.project_question_id == question_id,
        )
    )
    assert question is not None
    response = db.scalar(
        select(SurveyResponse.id).where(
            SurveyResponse.project_id == project_id, SurveyResponse.participant_id == user_id
        )
    )
    if response is None:
        response = db.execute(
            insert(SurveyResponse)
            .values(
                project_id=project_id,
                participant_id=user_id,
                completed_at=now if completed else None,
                **dates,
            )
            .returning(SurveyResponse.id)
        ).scalar_one()
    answer = db.execute(
        insert(SurveyAnswer)
        .values(
            survey_response_id=response,
            project_id=project_id,
            survey_question_id=question,
            answered_question_semantic_version=semantic_version,
            **dates,
        )
        .returning(SurveyAnswer.id)
    ).scalar_one()
    for index, value in enumerate(selected_option_ids):
        option = db.scalar(
            select(SurveyQuestionOption.id).where(
                SurveyQuestionOption.survey_question_id == question,
                SurveyQuestionOption.project_option_id == UUID(value),
            )
        )
        assert option is not None
        version = write_in_version if index == 0 else None
        db.execute(
            insert(SurveyAnswerOption).values(
                survey_answer_id=answer,
                survey_question_id=question,
                survey_question_option_id=option,
                write_in_version=version,
                write_in="Private detail" if version else None,
            )
        )
    return answer
