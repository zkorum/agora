"""Private option selections in the coordinate system of one numerical input."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from functools import cached_property
from itertools import batched
from typing import TYPE_CHECKING
from uuid import UUID

from pydantic import BaseModel, Field
from sqlalchemy import func, insert, select

from agora_analysis_worker_shared.generated_models import (
    Conversation,
    ProjectSurveyAnswer,
    ProjectSurveyRevision,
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
        SurveyQuestionSnapshot,
    )


class ProjectOption(BaseModel):
    id: UUID
    label: str
    allows_text: bool = Field(default=False, alias="allowsText")


class ProjectChoiceQuestion(BaseModel):
    id: UUID
    prompt: str
    multiple: bool
    required: bool
    version: int = Field(default=1, alias="semanticVersion", gt=0)
    protected: bool = Field(default=True, alias="isPublicAggregateSuppressionEnabled")
    min_selections: int = Field(default=1, alias="minSelections", gt=0)
    max_selections: int | None = Field(default=None, alias="maxSelections", gt=0)
    options: list[ProjectOption]

    @cached_property
    def option_ids(self) -> frozenset[str]:
        return frozenset(str(option.id) for option in self.options)

    def completed(self, version: int, choices: list[str]) -> bool:
        if self.version != version:
            return False
        if not choices:
            return not self.required
        maximum = (self.max_selections or len(self.options)) if self.multiple else 1
        return (
            self.min_selections <= len(choices) <= maximum
            and len(set(choices)) == len(choices)
            and self.option_ids.issuperset(choices)
        )


class ProjectDefinition(BaseModel):
    questions: list[ProjectChoiceQuestion] = Field(min_length=1)


@dataclass(frozen=True)
class ProjectSurvey:
    project_id: int
    source_version: UUID
    revision: int
    questions: dict[UUID, ProjectChoiceQuestion]


def load_project_surveys(
    session: Session, project_ids: Collection[int]
) -> dict[int, ProjectSurvey]:
    if not project_ids:
        return {}
    revision = ProjectSurveyRevision
    latest = (
        select(revision.project_id, func.max(revision.revision).label("revision"))
        .where(revision.project_id.in_(project_ids))
        .group_by(revision.project_id)
        .subquery()
    )
    result: dict[int, ProjectSurvey] = {}
    for row in session.scalars(
        select(revision)
        .join(
            latest,
            (latest.c.project_id == revision.project_id) & (latest.c.revision == revision.revision),
        )
        .where(revision.definition.is_not(None))
    ):
        if row.definition is not None:
            definition = ProjectDefinition.model_validate(row.definition)
            result[row.project_id] = ProjectSurvey(
                row.project_id,
                row.source_version,
                row.revision,
                {q.id: q for q in definition.questions},
            )
    return result


def mapping_project_surveys(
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


def completed_project_answers(
    session: Session, survey: ProjectSurvey, account_ids: Collection[UUID]
) -> dict[UUID, dict[UUID, list[str]]]:
    """Include explicit skips in completion, but not in respondent denominators."""
    completed: dict[UUID, dict[UUID, list[str]]] = defaultdict(dict)
    answer = ProjectSurveyAnswer
    for accounts in batched(account_ids, 2000, strict=False):
        rows = session.execute(
            select(
                answer.user_id,
                answer.question_id,
                answer.semantic_version,
                answer.selected_option_ids,
            ).where(
                answer.project_id == survey.project_id,
                answer.user_id.in_(accounts),
                answer.question_id.in_(survey.questions.keys()),
                answer.deleted_at.is_(None),
            )
        ).tuples()
        for user, question_id, version, choices in rows:
            question = survey.questions.get(question_id)
            if question is not None and question.completed(version, choices):
                completed[user][question_id] = choices
    return {
        user: answers
        for user, answers in completed.items()
        if len(answers) == len(survey.questions)
    }


@dataclass(frozen=True)
class CatalogueOption:
    identity: int | UUID
    key: str
    order: int
    label: str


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


def activity_catalogue(questions: Sequence[SurveyQuestionSnapshot]) -> list[CatalogueQuestion]:
    catalogue: list[CatalogueQuestion] = []
    for q in questions:
        if q.question_type != SurveyQuestionType.choice:
            continue
        minimum, maximum = q.constraints.get("minSelections"), q.constraints.get("maxSelections")
        catalogue.append(
            CatalogueQuestion(
                q.id,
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
                    CatalogueOption(o.id, o.slug_id, o.display_order, o.option_text)
                    for o in q.options
                ],
            )
        )
    return catalogue


def project_catalogue(survey: ProjectSurvey) -> list[CatalogueQuestion]:
    return [
        CatalogueQuestion(
            q.id,
            str(q.id),
            order,
            q.prompt,
            q.required,
            q.protected,
            q.version,
            q.min_selections,
            (q.max_selections or len(q.options)) if q.multiple else 1,
            None,
            [CatalogueOption(o.id, str(o.id), i, o.label) for i, o in enumerate(q.options)],
        )
        for order, q in enumerate(survey.questions.values())
    ]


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
