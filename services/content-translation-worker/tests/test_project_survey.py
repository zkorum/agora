from __future__ import annotations

import sqlite3
from datetime import UTC, datetime, timedelta
from unittest.mock import create_autospec
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session

from content_translation_worker.db import prepare_claimed_work, publish_translation_bundle
from content_translation_worker.generated_models import (
    Base,
    ContentTranslationWork,
    DisplayLanguageCode,
    Project,
    ProjectContent,
    ProjectSurveyQuestionTranslation,
    ProjectSurveyRevision,
    ProjectTranslationTargetLanguage,
)
from content_translation_worker.generation import generate_translation_bundle
from content_translation_worker.models import (
    ClaimedContentTranslationWork,
    PreparedContentTranslation,
    ProjectSurveyQuestionRevision,
)
from content_translation_worker.translation import (
    ContentTranslationResult,
    ContentTranslationService,
)


@pytest.mark.parametrize("removed_during_generation", [False, True])
def test_only_the_requested_project_question_is_translated_while_the_project_exists(
    removed_during_generation: bool,
) -> None:
    engine = create_engine("sqlite://")
    tables = (
        Project,
        ProjectContent,
        ProjectTranslationTargetLanguage,
        ProjectSurveyRevision,
        ContentTranslationWork,
        ProjectSurveyQuestionTranslation,
    )
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[m.__tablename__] for m in tables])
    now = datetime.now(UTC)
    key = ProjectSurveyQuestionRevision(project_id=1, revision=2, question_id=uuid4())
    claim = ClaimedContentTranslationWork(
        source_revision=key,
        conversation_slug_id=None,
        display_language_code=DisplayLanguageCode.fr,
        lease_token=uuid4(),
        work_ids=(1,),
    )
    sun, moon = str(uuid4()), str(uuid4())
    question = {
        "id": str(key.question_id),
        "prompt": "Which?",
        "options": [{"id": sun, "label": "Sun"}, {"id": moon, "label": "Moon"}],
    }
    other = {**question, "id": str(uuid4()), "prompt": "Unrequested"}
    with Session(engine) as session:
        driver = session.connection().connection.driver_connection
        assert isinstance(driver, sqlite3.Connection)
        driver.create_function(
            "clock_timestamp", 0, lambda: now.replace(tzinfo=None).isoformat(" ")
        )
        session.add(
            Project(
                id=1,
                current_content_id=1,
                dynamic_translation_enabled=True,
                slug="example",
                title="Not survey content",
                directory_visibility="unlisted",
                participation_mode="guest",
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            ProjectContent(
                id=1, project_id=1, title="Project", source_language_code="fr", created_at=now
            )
        )
        session.add(
            ProjectSurveyRevision(
                project_id=1,
                revision=2,
                definition={"questions": [other, question]},
                created_at=now,
            )
        )
        session.add(
            ProjectSurveyRevision(project_id=1, revision=3, definition=None, created_at=now)
        )
        session.add(
            ContentTranslationWork(
                id=claim.id,
                source_kind=claim.source_kind,
                project_id=key.project_id,
                project_survey_revision=key.revision,
                project_survey_question_id=key.question_id,
                display_language_code=claim.display_language_code,
                status="running",
                lease_token=claim.lease_token,
                lease_expires_at=now + timedelta(minutes=1),
                created_at=now,
                updated_at=now,
            )
        )
        prepared = prepare_claimed_work(session, claim=claim)
        assert isinstance(prepared, PreparedContentTranslation)
        session.commit()
        service = create_autospec(ContentTranslationService, instance=True)
        service.translate_texts.return_value = [
            ContentTranslationResult(text, None, None) for text in ("Lequel ?", "Soleil", "Lune")
        ]
        bundle = generate_translation_bundle(
            prepared=prepared, translation_service=service, check_active=lambda: None
        )
        service.translate_texts.assert_called_once_with(
            texts=["Which?", "Sun", "Moon"],
            source_language_code=None,
            target_language_code="fr",
            mime_type="text/plain",
        )
        if removed_during_generation:
            session.execute(update(Project).values(deleted_at=now))
        result = publish_translation_bundle(session, claim=claim, bundle=bundle)
        output = session.scalars(select(ProjectSurveyQuestionTranslation)).one_or_none()
        if removed_during_generation:
            assert result.status == "missing_source"
            assert output is None
        else:
            assert result.status == "completed"
            assert output is not None
            assert output.project_id == 1
            assert output.revision == 2
            assert output.question_id == key.question_id
            assert output.translated_prompt == "Lequel ?"
            assert output.translated_options == {sun: "Soleil", moon: "Lune"}
