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
    Conversation,
    DisplayLanguageCode,
    Project,
    ProjectContent,
    ProjectTranslationTargetLanguage,
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionContentTranslation,
    SurveyQuestionOption,
    SurveyQuestionOptionContent,
    SurveyQuestionOptionContentTranslation,
)
from content_translation_worker.generation import generate_translation_bundle
from content_translation_worker.models import (
    ClaimedContentTranslationWork,
    PreparedContentTranslation,
    SurveyRevision,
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
        SurveyConfig,
        SurveyQuestion,
        SurveyQuestionOption,
        SurveyQuestionContent,
        SurveyQuestionOptionContent,
        SurveyQuestionContentTranslation,
        SurveyQuestionOptionContentTranslation,
        Conversation,
        ContentTranslationWork,
    )
    Base.metadata.create_all(engine, tables=[Base.metadata.tables[m.__tablename__] for m in tables])
    now = datetime.now(UTC)
    key = SurveyRevision(content_id=1, option_content_ids=(1, 2))
    claim = ClaimedContentTranslationWork(
        source_revision=key,
        conversation_slug_id=None,
        display_language_code=DisplayLanguageCode.fr,
        lease_token=uuid4(),
        work_ids=(1,),
    )
    with Session(engine) as session:
        for source in ("survey_question_content", "survey_question_option_content"):
            session.connection().exec_driver_sql(
                f"CREATE UNIQUE INDEX {source}_translation_key "
                f"ON {source}_translation ({source}_id,display_language_code)"
            )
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
        dates = {"created_at": now, "updated_at": now}
        session.add(SurveyConfig(id=1, project_id=1, **dates))
        for i, text in enumerate(["Which?", "Unrequested"], 1):
            session.add(
                SurveyQuestion(
                    id=i,
                    project_id=1,
                    project_question_id=uuid4(),
                    survey_config_id=1,
                    slug_id=uuid4().hex[:8],
                    current_content_id=i,
                    question_type="choice",
                    choice_display="auto",
                    display_order=i,
                    is_required=False,
                    **dates,
                )
            )
            session.add(
                SurveyQuestionContent(
                    id=i, survey_question_id=i, question_text=text, constraints={}, created_at=now
                )
            )
        for i, text in enumerate(["Sun", "Moon"], 1):
            session.add(
                SurveyQuestionOption(
                    id=i,
                    project_option_id=uuid4(),
                    slug_id=uuid4().hex[:8],
                    survey_question_id=1,
                    current_content_id=i,
                    display_order=i,
                    **dates,
                )
            )
            session.add(
                SurveyQuestionOptionContent(
                    id=i, survey_question_option_id=i, option_text=text, created_at=now
                )
            )
        session.add(
            ContentTranslationWork(
                id=claim.id,
                source_kind=claim.source_kind,
                survey_question_content_id=1,
                survey_question_option_content_ids=[1, 2],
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
        output = session.scalars(select(SurveyQuestionContentTranslation)).one_or_none()
        if removed_during_generation:
            assert result.status == "missing_source"
            assert output is None
        else:
            assert result.status == "completed"
            assert output is not None
            assert output.survey_question_content_id == 1
            assert output.translated_question_text == "Lequel ?"
            assert list(
                session.scalars(
                    select(SurveyQuestionOptionContentTranslation.translated_option_text).order_by(
                        SurveyQuestionOptionContentTranslation.survey_question_option_content_id
                    )
                )
            ) == ["Soleil", "Lune"]
