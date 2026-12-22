from __future__ import annotations

from itertools import batched
from typing import TYPE_CHECKING

from sqlalchemy import Nullable, and_, select, tuple_

from agora_analysis_worker_shared.generated_models import (
    Opinion,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyQuestionOption,
    SurveyResponse,
    User,
    Vote,
)
from agora_analysis_worker_shared.survey_aggregates import (
    SurveyAnswerSnapshot,
    SurveyResponseSnapshot,
    survey_eligible_users,
)

if TYPE_CHECKING:
    from collections.abc import Collection
    from uuid import UUID

    from sqlalchemy.orm import Session

    from agora_analysis_worker_shared.survey_aggregates import SurveyConfigSnapshot
    from agora_analysis_worker_shared.survey_choice_capture import ProjectSurvey

    type SurveyBatch = tuple[int | None, SurveyConfigSnapshot, list[SurveyResponseSnapshot]]


def fetch_survey_responses(
    session: Session,
    *,
    owner_ids: list[int],
    project: bool = False,
    analysis_voters_only: bool = False,
    population: tuple[tuple[int, UUID], ...] | None = None,
) -> dict[int, list[SurveyResponseSnapshot]]:
    if not owner_ids:
        return {}
    response, answer = SurveyResponse, SurveyAnswer
    selection, option = SurveyAnswerOption, SurveyQuestionOption
    owner = response.project_id if project else response.conversation_id
    query = (
        select(
            owner.label("owner_id"),
            response.participant_id,
            response.id.label("response_id"),
            response.withdrawn_at,
            response.completed_at,
            Nullable(answer.id.label("answer_id")),
            Nullable(answer.survey_question_id.label("question_id")),
            Nullable(answer.answered_question_semantic_version.label("version")),
            Nullable(selection.id.label("selection_id")),
            selection.write_in_version,
            option.project_option_id,
            Nullable(option.slug_id),
        )
        .select_from(response)
        .join(User, User.id == response.participant_id)
        .outerjoin(
            answer, and_(answer.survey_response_id == response.id, answer.deleted_at.is_(None))
        )
        .outerjoin(
            selection, and_(selection.survey_answer_id == answer.id, selection.deleted_at.is_(None))
        )
        .outerjoin(option, option.id == selection.survey_question_option_id)
        .where(owner.in_(owner_ids), User.is_deleted.is_(False))
    )
    if population is not None:
        query = query.where(tuple_(owner, response.participant_id).in_(population))
    if analysis_voters_only:
        query = query.where(
            select(Vote.id)
            .join(Opinion, Opinion.id == Vote.opinion_id)
            .where(
                Vote.author_id == response.participant_id,
                Opinion.conversation_id == response.conversation_id,
                Vote.current_content_id.is_not(None),
                Opinion.current_content_id.is_not(None),
            )
            .exists()
        )
    result: dict[int, list[SurveyResponseSnapshot]] = {key: [] for key in owner_ids}
    responses: dict[int, SurveyResponseSnapshot] = {}
    for row in session.execute(query.execution_options(yield_per=2000)):
        saved = responses.get(row.response_id)
        if saved is None:
            saved = SurveyResponseSnapshot(
                participant_id=row.participant_id,
                withdrawn=row.withdrawn_at is not None,
                response_id=row.response_id,
                completed=row.completed_at is not None,
                answers_by_question_id={},
            )
            responses[row.response_id] = saved
            result[row.owner_id].append(saved)
        if row.answer_id is None:
            continue
        item = saved.answers_by_question_id.get(row.question_id)
        if item is None:
            item = SurveyAnswerSnapshot(
                question_id=row.question_id,
                answered_question_semantic_version=row.version,
                option_slug_ids=[],
                answer_id=row.answer_id,
            )
            saved.answers_by_question_id[row.question_id] = item
        if row.selection_id is not None:
            key = str(row.project_option_id) if row.project_option_id else row.slug_id
            item.option_slug_ids.append(key)
            item.selections[key] = row.selection_id
            if row.write_in_version is not None:
                item.write_in_versions[key] = row.write_in_version
    return result


def population_responses(
    session: Session, *, owner_id: int, project: bool, users: Collection[UUID]
) -> list[SurveyResponseSnapshot]:
    return [
        response
        for batch in batched(users, 2000, strict=False)
        for response in fetch_survey_responses(
            session,
            owner_ids=[owner_id],
            project=project,
            population=tuple((owner_id, user) for user in batch),
        )[owner_id]
    ]


def survey_population(
    session: Session,
    *,
    conversation_id: int,
    project: ProjectSurvey | None,
    activity: SurveyConfigSnapshot | None,
    users: Collection[UUID],
) -> tuple[set[UUID], list[SurveyBatch]]:
    eligible = set(users)
    batches: list[SurveyBatch] = []
    for project_id, config in (
        (project.project_id if project else None, project.config if project else None),
        (None, activity),
    ):
        if config is None:
            continue
        responses = population_responses(
            session,
            owner_id=project_id if project_id is not None else conversation_id,
            project=project_id is not None,
            users=eligible,
        )
        eligible = survey_eligible_users(candidates=eligible, config=config, responses=responses)
        batches.append((project_id, config, responses))
    return eligible, batches
