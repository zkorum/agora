from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import and_, select

from content_translation_worker.generated_models import (
    Conversation,
    DisplayLanguageCode,
    Project,
    ProjectContent,
    ProjectTranslationTargetLanguage,
)

if TYPE_CHECKING:
    from sqlalchemy.orm import Session


def enabled_conversation_conditions():
    return and_(
        Conversation.current_content_id.is_not(None),
        Conversation.deleted_at.is_(None),
        Conversation.is_importing.is_(False),
        Project.deleted_at.is_(None),
        Project.dynamic_translation_enabled.is_(True),
    )


def project_translation_targets(
    session: Session, *, project_id: int
) -> frozenset[DisplayLanguageCode]:
    parent = session.execute(
        select(ProjectContent.source_language_code)
        .select_from(Project)
        .outerjoin(ProjectContent, ProjectContent.id == Project.current_content_id)
        .where(
            Project.id == project_id,
            Project.deleted_at.is_(None),
            Project.dynamic_translation_enabled.is_(True),
            ProjectContent.deleted_at.is_(None),
        )
    ).one_or_none()
    if parent is None:
        return frozenset()
    try:
        default = DisplayLanguageCode(parent.source_language_code)
    except ValueError:
        default = DisplayLanguageCode.en
    manual = session.scalars(
        select(ProjectTranslationTargetLanguage.language_code)
        .where(
            ProjectTranslationTargetLanguage.project_id == project_id,
            ProjectTranslationTargetLanguage.deleted_at.is_(None),
        )
        .order_by(ProjectTranslationTargetLanguage.id)
        .limit(2)
    )
    return frozenset([default, *manual])


def conversation_translation_targets(
    session: Session, *, conversation_slug_id: str
) -> frozenset[DisplayLanguageCode]:
    project_id = session.scalar(
        select(Conversation.project_id)
        .join(Project, Project.id == Conversation.project_id)
        .where(Conversation.slug_id == conversation_slug_id, enabled_conversation_conditions())
    )
    if project_id is None:
        return frozenset()
    return project_translation_targets(session, project_id=project_id)
