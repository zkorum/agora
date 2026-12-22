"""Private option selections in the coordinate system of one numerical input."""

from __future__ import annotations

from dataclasses import dataclass
from itertools import batched
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import insert, select

from agora_analysis_worker_shared.activity_survey_catalogue import fetch_active_survey_configs
from agora_analysis_worker_shared.generated_models import (
    Conversation,
    SurveyAggregateOption,
    SurveyAggregateQuestion,
    SurveyChoiceCaptureSource,
    SurveyChoiceSelection,
    SurveyQuestionType,
)

if TYPE_CHECKING:
    from collections.abc import Collection, Iterable, Sequence

    from sqlalchemy.orm import Session

    from agora_analysis_worker_shared.survey_aggregates import (
        SurveyChoiceAnswer,
        SurveyConfigSnapshot,
        SurveyQuestionSnapshot,
    )


@dataclass(frozen=True)
class ProjectSurvey:
    project_id: int
    config: SurveyConfigSnapshot

    @property
    def revision(self) -> int:
        return self.config.current_revision


def load_project_surveys(
    session: Session, project_ids: Collection[int]
) -> dict[int, ProjectSurvey]:
    configs = fetch_active_survey_configs(session, owner_ids=list(project_ids), project=True)
    return {pid: ProjectSurvey(pid, c) for pid, c in configs.items()}


def project_surveys_by_conversation(
    session: Session, conversation_ids: Collection[int]
) -> dict[int, ProjectSurvey]:
    if not conversation_ids:
        return {}
    projects = dict(
        session.execute(
            select(Conversation.id, Conversation.project_id).where(
                Conversation.id.in_(conversation_ids)
            )
        )
        .tuples()
        .all()
    )
    surveys = load_project_surveys(session, set(projects.values()))
    return {cid: surveys[pid] for cid, pid in projects.items() if pid in surveys}


@dataclass(frozen=True)
class CatalogueOption:
    identity: int | UUID
    key: str
    order: int
    label: str
    content_id: int | None = None


@dataclass(frozen=True)
class CatalogueQuestion:
    identity: int | UUID
    key: str
    order: int
    prompt: str
    required: bool
    protected: bool
    version: int
    minimum: int | None
    maximum: int | None
    activity_content_id: UUID | None
    options: list[CatalogueOption]


def survey_catalogue(
    questions: Sequence[SurveyQuestionSnapshot], *, project: bool = False
) -> list[CatalogueQuestion]:
    catalogue: list[CatalogueQuestion] = []
    for q in questions:
        if q.question_type != SurveyQuestionType.choice:
            continue
        minimum, maximum = q.constraints.get("minSelections"), q.constraints.get("maxSelections")
        catalogue.append(
            CatalogueQuestion(
                UUID(q.slug_id) if project else q.id,
                q.slug_id,
                q.display_order,
                q.question_text,
                q.is_required,
                q.is_public_aggregate_suppression_enabled,
                q.current_semantic_version,
                minimum if isinstance(minimum, int) else None,
                maximum if isinstance(maximum, int) else None,
                q.content_public_id,
                [
                    CatalogueOption(
                        UUID(o.slug_id) if project else o.id,
                        o.slug_id,
                        o.display_order,
                        o.option_text,
                        o.content_id,
                    )
                    for o in q.options
                ],
            )
        )
    return catalogue


@dataclass(frozen=True)
class CatalogueIds:
    questions: dict[str, int]
    options: dict[tuple[str, str], int]


def persist_source(
    session: Session,
    *,
    capture_id: int,
    project: bool,
    owner_id: int,
    revision: int,
    catalogue: Sequence[CatalogueQuestion],
) -> CatalogueIds:
    source = SurveyChoiceCaptureSource
    owner = (
        dict(project_id=owner_id, project_survey_revision=revision)
        if project
        else dict(survey_config_id=owner_id, survey_config_revision=revision)
    )
    source_id = session.scalar(
        insert(source).values(capture_id=capture_id, **owner).returning(source.id)
    )
    question, option = SurveyAggregateQuestion, SurveyAggregateOption
    question_ids: dict[str, int] = {}
    option_ids: dict[tuple[str, str], int] = {}
    for chunk in batched(catalogue, 500, strict=False):
        rows = session.execute(
            insert(question).returning(question.id, sort_by_parameter_order=True),
            [
                dict(
                    capture_id=capture_id,
                    source_id=source_id,
                    question_order=q.order,
                    question_type=SurveyQuestionType.choice,
                    question_text=q.prompt,
                    is_required=q.required,
                    is_public_aggregate_suppression_enabled=q.protected,
                    question_semantic_version=q.version,
                    min_selections=q.minimum,
                    max_selections=q.maximum,
                    activity_content_public_id=q.activity_content_id,
                    **(
                        dict(project_question_id=q.identity)
                        if project
                        else dict(survey_question_id=q.identity, question_slug_id=q.key)
                    ),
                )
                for q in chunk
            ],
        ).scalars()
        question_ids.update((q.key, row) for q, row in zip(chunk, rows, strict=True))
    for chunk in batched(((q, o) for q in catalogue for o in q.options), 1000, strict=False):
        rows = session.execute(
            insert(option).returning(option.id, sort_by_parameter_order=True),
            [
                dict(
                    survey_aggregate_question_id=question_ids[q.key],
                    option_order=o.order,
                    option_text=o.label,
                    option_content_id=o.content_id,
                    **(
                        dict(project_option_id=o.identity)
                        if project
                        else dict(survey_question_option_id=o.identity, option_slug_id=o.key)
                    ),
                )
                for q, o in chunk
            ],
        ).scalars()
        option_ids.update(((q.key, o.key), row) for (q, o), row in zip(chunk, rows, strict=True))
    return CatalogueIds(question_ids, option_ids)


def persist_selections(
    session: Session,
    *,
    capture_id: int,
    ids: CatalogueIds,
    choices: Iterable[SurveyChoiceAnswer[int]],
) -> None:
    rows = (
        dict(
            capture_id=capture_id,
            question_id=ids.questions[a.question_slug_id],
            participant_index=a.participant_key,
            option_id=ids.options[a.question_slug_id, o],
        )
        for a in choices
        for o in a.option_slug_ids
    )
    for chunk in batched(rows, 1000, strict=False):
        session.execute(insert(SurveyChoiceSelection), list(chunk))
