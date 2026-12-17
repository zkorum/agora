from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import and_, or_, select

from content_translation_worker.generated_models import (
    Conversation,
    ConversationContent,
    ConversationTranslationTargetLanguage,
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
        or_(
            and_(
                Conversation.language_settings_source == "project_inherited",
                Project.dynamic_translation_enabled.is_(True),
            ),
            and_(
                Conversation.language_settings_source == "conversation_override",
                Conversation.dynamic_translation_enabled.is_(True),
            ),
        ),
    )


def _display_language(code: str | None) -> DisplayLanguageCode | None:
    if code is None:
        return None
    try:
        return DisplayLanguageCode(code)
    except ValueError:
        return None


def _project_targets(
    session: Session, *, project_id: int, language: str | None
) -> frozenset[DisplayLanguageCode]:
    manual = session.scalars(
        select(ProjectTranslationTargetLanguage.language_code)
        .where(
            ProjectTranslationTargetLanguage.project_id == project_id,
            ProjectTranslationTargetLanguage.deleted_at.is_(None),
        )
        .order_by(ProjectTranslationTargetLanguage.id)
        .limit(2)
    )
    return frozenset([_display_language(language) or DisplayLanguageCode.en, *manual])


def _override_targets(
    *, language: str | None, materialized: list[DisplayLanguageCode]
) -> frozenset[DisplayLanguageCode]:
    detected = _display_language(language)
    manual = [code for code in materialized[:3] if code != detected][:2]
    return frozenset(manual if detected is None else [detected, *manual])


def conversation_translation_targets(
    session: Session, *, conversation_slug_id: str
) -> frozenset[DisplayLanguageCode]:
    """Read current policy after the source's conversation lock has been acquired."""
    parent = session.execute(
        select(
            Conversation.id,
            Conversation.project_id,
            Conversation.language_settings_source,
            ConversationContent.source_language_code.label("conversation_language"),
            ProjectContent.source_language_code.label("project_language"),
        )
        .join(Project, Project.id == Conversation.project_id)
        .join(ConversationContent, ConversationContent.id == Conversation.current_content_id)
        .outerjoin(ProjectContent, ProjectContent.id == Project.current_content_id)
        .where(Conversation.slug_id == conversation_slug_id, enabled_conversation_conditions())
    ).one_or_none()
    if parent is None:
        return frozenset()
    if parent.language_settings_source == "project_inherited":
        return _project_targets(
            session, project_id=parent.project_id, language=parent.project_language
        )
    target = ConversationTranslationTargetLanguage
    materialized = session.scalars(
        select(target.language_code)
        .where(target.conversation_id == parent.id, target.deleted_at.is_(None))
        .order_by(target.id)
        .limit(3)
    )
    return _override_targets(language=parent.conversation_language, materialized=list(materialized))


def project_target_allowed(
    session: Session,
    *,
    project_id: int,
    targets: tuple[DisplayLanguageCode, ...],
    survey: bool,
) -> bool:
    """Shared questions can use an override even when project translation is off.
    Project text itself always requires the project switch, including activity reads.
    """
    parent = session.execute(
        select(Project.dynamic_translation_enabled, ProjectContent.source_language_code)
        .join(ProjectContent, ProjectContent.id == Project.current_content_id)
        .where(
            Project.id == project_id,
            Project.deleted_at.is_(None),
            ProjectContent.deleted_at.is_(None),
        )
    ).one_or_none()
    if parent is None:
        return False
    if parent.dynamic_translation_enabled:
        if _project_targets(
            session, project_id=project_id, language=parent.source_language_code
        ).intersection(targets):
            return True
    elif not survey:
        return False
    # Read all overrides together. Never combine the detected language of one
    # activity with the manual languages of another when applying the cap.
    target = ConversationTranslationTargetLanguage
    rows = session.execute(
        select(Conversation.id, ConversationContent.source_language_code, target.language_code)
        .join(ConversationContent, ConversationContent.id == Conversation.current_content_id)
        .outerjoin(
            target, and_(target.conversation_id == Conversation.id, target.deleted_at.is_(None))
        )
        .where(
            Conversation.project_id == project_id,
            Conversation.deleted_at.is_(None),
            Conversation.is_importing.is_(False),
            Conversation.language_settings_source == "conversation_override",
            Conversation.dynamic_translation_enabled.is_(True),
        )
        .order_by(Conversation.id, target.id)
    )
    overrides: dict[int, list[DisplayLanguageCode]] = {}
    for conversation_id, language, code in rows:
        manual = overrides.setdefault(conversation_id, [])
        if code is not None:
            manual.append(code)
        if _override_targets(language=language, materialized=manual).intersection(targets):
            return True
    return False
