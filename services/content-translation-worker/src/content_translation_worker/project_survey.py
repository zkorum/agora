from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from content_translation_worker.generated_models import (
    Project,
    ProjectContentTranslationSourceKind,
    ProjectSurveyQuestionTranslation,
    ProjectSurveyRevision,
)
from content_translation_worker.models import ProjectSurveyOption, ProjectSurveyQuestionSource

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from content_translation_worker.generated_models import DisplayLanguageCode
    from content_translation_worker.models import (
        ProjectSurveyQuestionRevision,
        ProjectSurveyTranslationBundle,
    )


class _Question(BaseModel):
    id: UUID
    prompt: str = Field(pattern=r"\S")
    options: tuple[ProjectSurveyOption, ...] = Field(min_length=2)


class _Definition(BaseModel):
    questions: list[_Question]


def fetch_project_survey_question(
    session: Session, *, key: ProjectSurveyQuestionRevision
) -> ProjectSurveyQuestionSource | None:
    # A newer definition does not supersede a revision pinned by an activity.
    row = session.execute(
        select(ProjectSurveyRevision.definition, ProjectSurveyRevision.source_version)
        .join(Project, Project.id == ProjectSurveyRevision.project_id)
        .where(
            ProjectSurveyRevision.project_id == key.project_id,
            ProjectSurveyRevision.revision == key.revision,
            Project.deleted_at.is_(None),
            Project.current_content_id.is_not(None),
        )
        .with_for_update(read=True, of=Project)
    ).one_or_none()
    if row is None or row.definition is None:
        return None
    try:
        definition = _Definition.model_validate(row.definition)
    except ValidationError:
        return None
    matches = [question for question in definition.questions if question.id == key.question_id]
    if len(matches) != 1:
        return None
    question = matches[0]
    if len({option.id for option in question.options}) != len(question.options):
        return None
    return ProjectSurveyQuestionSource(
        key=key, source_version=row.source_version, prompt=question.prompt, options=question.options
    )


def has_project_survey_translation(
    session: Session, *, key: ProjectSurveyQuestionRevision, language: DisplayLanguageCode
) -> bool:
    translation = ProjectSurveyQuestionTranslation
    return (
        session.scalar(
            select(translation.id).where(
                translation.project_id == key.project_id,
                translation.revision == key.revision,
                translation.question_id == key.question_id,
                translation.display_language_code == language,
                translation.deleted_at.is_(None),
            )
        )
        is not None
    )


def persist_project_survey_translation(
    session: Session, *, bundle: ProjectSurveyTranslationBundle
) -> None:
    key = bundle.source.key
    for translation in bundle.translations:
        # Each immutable key is complete in one insert. A concurrent manual row wins.
        session.execute(
            pg_insert(ProjectSurveyQuestionTranslation)
            .values(
                project_id=key.project_id,
                revision=key.revision,
                question_id=key.question_id,
                display_language_code=translation.language,
                translated_prompt=translation.prompt,
                translated_options={str(option.id): option.label for option in translation.options},
                source_kind=ProjectContentTranslationSourceKind.machine,
                created_at=func.now(),
                updated_at=func.now(),
            )
            .on_conflict_do_nothing()
        )
