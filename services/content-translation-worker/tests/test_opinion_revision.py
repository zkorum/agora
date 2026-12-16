from __future__ import annotations

import sqlite3
import uuid
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Literal

import pytest
from sqlalchemy import create_engine, delete, update
from sqlalchemy.orm import Session

import content_translation_worker.db as translation_db
from content_translation_worker.db import (
    prepare_claimed_work,
    publish_translation_bundle,
)
from content_translation_worker.generated_models import (
    AnalysisSnapshotOpinion,
    ContentTranslationSourceKind,
    ContentTranslationWork,
    ContentTranslationWorkStatus,
    Conversation,
    ConversationContent,
    ConversationLanguageSettingsSource,
    ConversationType,
    ConversationViewSnapshot,
    ConversationViewSnapshotReasonEnum,
    DisplayLanguageCode,
    LanguageDetectionProvider,
    ModerationReasonEnum,
    Opinion,
    OpinionContent,
    OpinionModeration,
    OpinionModerationAction,
    ParticipationMode,
    Project,
    SpokenLanguageCode,
    User,
)
from content_translation_worker.generation import generate_translation_bundle
from content_translation_worker.models import (
    ClaimedContentTranslationWork,
    ContentRevision,
    OpinionTranslationBundle,
    PreparedContentTranslation,
    ProcessWorkResult,
)
from content_translation_worker.simulated_translation import SimulatedTranslationService
from content_translation_worker.translation_model import SimulatedTranslationMode

if TYPE_CHECKING:
    from collections.abc import Iterator

HISTORICAL_CONTENT_ID = 10
CURRENT_CONTENT_ID = 11
CONVERSATION_ID = 20
OPINION_ID = 30
AUTHOR_ID = uuid.UUID("00000000-0000-4000-8000-000000000001")


@pytest.fixture
def opinion_revision_session() -> Iterator[Session]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with engine.connect() as connection:
        driver = connection.connection.driver_connection
        if isinstance(driver, sqlite3.Connection):
            driver.create_function(
                "clock_timestamp", 0, lambda: datetime.now(UTC).replace(tzinfo=None).isoformat(" ")
            )
    Conversation.metadata.create_all(
        engine,
        tables=[
            Conversation.metadata.tables["content_translation_work"],
            Conversation.metadata.tables["conversation"],
            Conversation.metadata.tables["conversation_content"],
            Conversation.metadata.tables["conversation_translation_target_language"],
            Conversation.metadata.tables["project"],
            Conversation.metadata.tables["project_content"],
            Conversation.metadata.tables["opinion"],
            Conversation.metadata.tables["opinion_content"],
            Conversation.metadata.tables["opinion_content_translation"],
            Conversation.metadata.tables["analysis_snapshot_opinion"],
            Conversation.metadata.tables["conversation_view_snapshot"],
            Conversation.metadata.tables["opinion_moderation"],
            Conversation.metadata.tables["user"],
        ],
    )
    now = datetime.now(UTC)
    with Session(engine) as session:
        session.add(
            User(
                id=AUTHOR_ID,
                polis_participant_id=1,
                username="opinion-author",
                is_site_moderator=False,
                is_site_org_admin=False,
                is_imported=False,
                is_deleted=False,
                deleted_at=None,
                active_conversation_count=0,
                total_conversation_count=0,
                total_opinion_count=1,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            Project(
                id=1,
                slug="project",
                title="Project",
                directory_visibility="unlisted",
                participation_mode=ParticipationMode.guest,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            ConversationContent(
                id=1,
                conversation_id=CONVERSATION_ID,
                title="Mapping",
                source_language_code=SpokenLanguageCode.en,
                created_at=now,
            )
        )
        session.add(
            Conversation(
                id=CONVERSATION_ID,
                slug_id="conv1234",
                project_id=1,
                current_content_id=1,
                dynamic_translation_enabled=True,
                is_importing=False,
                language_settings_source=(ConversationLanguageSettingsSource.conversation_override),
                participation_mode=ParticipationMode.guest,
                conversation_type=ConversationType.polis,
                created_at=now,
                updated_at=now,
                last_reacted_at=now,
            )
        )
        session.add(
            Opinion(
                id=OPINION_ID,
                slug_id="opin1234",
                author_id=AUTHOR_ID,
                conversation_id=CONVERSATION_ID,
                current_content_id=CURRENT_CONTENT_ID,
                created_at=now,
                updated_at=now,
                last_reacted_at=now,
            )
        )
        session.add_all(
            [
                OpinionContent(
                    id=HISTORICAL_CONTENT_ID,
                    public_id=uuid.uuid4(),
                    opinion_id=OPINION_ID,
                    conversation_content_id=1,
                    content="Historical statement",
                    source_language_code=SpokenLanguageCode.es,
                    source_raw_language_code="es",
                    source_language_provider=LanguageDetectionProvider.lingua,
                    source_language_confidence=1.0,
                    created_at=now,
                ),
                OpinionContent(
                    id=CURRENT_CONTENT_ID,
                    public_id=uuid.uuid4(),
                    opinion_id=OPINION_ID,
                    conversation_content_id=1,
                    content="Current statement",
                    source_language_code=SpokenLanguageCode.es,
                    source_raw_language_code="es",
                    source_language_provider=LanguageDetectionProvider.lingua,
                    source_language_confidence=1.0,
                    created_at=now,
                ),
            ]
        )
        session.add(
            AnalysisSnapshotOpinion(
                id=40,
                analysis_snapshot_id=50,
                opinion_id=OPINION_ID,
                opinion_content_id=HISTORICAL_CONTENT_ID,
                local_opinion_index=0,
                created_at=now,
            )
        )
        session.add(
            ConversationViewSnapshot(
                id=41,
                conversation_id=CONVERSATION_ID,
                opinion_group_spec_id=1,
                analysis_snapshot_id=50,
                survey_aggregate_snapshot_id=None,
                conversation_content_id=1,
                view_reason=ConversationViewSnapshotReasonEnum.analysis_completed,
                preferred_opinion_group_count=None,
                is_closed=False,
                opinion_count=1,
                vote_count=1,
                participant_count=1,
                total_opinion_count=1,
                total_vote_count=1,
                total_participant_count=1,
                moderated_opinion_count=0,
                hidden_opinion_count=0,
                activated_at=now,
                created_at=now,
            )
        )
        session.commit()
        yield session
    engine.dispose()


def test_processes_non_current_historical_opinion_revision(
    opinion_revision_session: Session,
) -> None:
    claim = _opinion_claim(opinion_content_id=HISTORICAL_CONTENT_ID)
    _add_claimed_work(opinion_revision_session, claim=claim)
    prepared = prepare_claimed_work(
        opinion_revision_session,
        claim=claim,
    )
    assert isinstance(prepared, PreparedContentTranslation)
    opinion_revision_session.commit()
    bundle = generate_translation_bundle(
        prepared=prepared,
        translation_service=_translation_service(),
        check_active=lambda: None,
    )
    assert isinstance(bundle, OpinionTranslationBundle)
    assert [item.result.translated_text for item in bundle.translations] == [
        "[simulated es->en text/html] Historical statement"
    ]


@pytest.mark.parametrize(
    "ineligible_source",
    [
        "missing_revision",
        "unreferenced_revision",
        "unactivated_snapshot",
        "deleted_opinion",
        "deleted_conversation",
        "importing_conversation",
    ],
)
def test_ineligible_opinion_revision_remains_missing_source(
    opinion_revision_session: Session,
    monkeypatch: pytest.MonkeyPatch,
    ineligible_source: Literal[
        "missing_revision",
        "unreferenced_revision",
        "unactivated_snapshot",
        "deleted_opinion",
        "deleted_conversation",
        "importing_conversation",
    ],
) -> None:
    opinion_content_id = HISTORICAL_CONTENT_ID
    if ineligible_source == "missing_revision":
        opinion_content_id = 999
    elif ineligible_source == "unreferenced_revision":
        opinion_revision_session.execute(delete(AnalysisSnapshotOpinion))
    elif ineligible_source == "unactivated_snapshot":
        opinion_revision_session.execute(update(ConversationViewSnapshot).values(activated_at=None))
    elif ineligible_source == "deleted_opinion":
        opinion_revision_session.execute(
            update(Opinion).where(Opinion.id == OPINION_ID).values(current_content_id=None)
        )
    elif ineligible_source == "deleted_conversation":
        opinion_revision_session.execute(
            update(Conversation)
            .where(Conversation.id == CONVERSATION_ID)
            .values(current_content_id=None)
        )
    else:
        opinion_revision_session.execute(
            update(Conversation).where(Conversation.id == CONVERSATION_ID).values(is_importing=True)
        )

    marked_work_ids: list[int] = []

    def mark_missing_source(
        session: Session,
        *,
        claim: ClaimedContentTranslationWork,
    ) -> None:
        del session
        marked_work_ids.append(claim.id)

    monkeypatch.setattr(translation_db, "_mark_missing_source", mark_missing_source)

    claim = _opinion_claim(opinion_content_id=opinion_content_id)
    _add_claimed_work(opinion_revision_session, claim=claim)
    result = prepare_claimed_work(
        opinion_revision_session,
        claim=claim,
    )

    assert result == ProcessWorkResult(work_id=1, status="missing_source")
    assert marked_work_ids == [1]


@pytest.mark.parametrize("ineligible_source", ["hidden", "deleted_author"])
def test_rejects_ineligible_opinion_source(
    opinion_revision_session: Session,
    ineligible_source: Literal["hidden", "deleted_author"],
) -> None:
    if ineligible_source == "hidden":
        opinion_revision_session.add(
            OpinionModeration(
                opinion_id=OPINION_ID,
                author_id=None,
                moderation_action=OpinionModerationAction.hide,
                moderation_reason=ModerationReasonEnum.spam,
                moderation_explanation=None,
                created_at=datetime.now(UTC),
                updated_at=datetime.now(UTC),
                deleted_at=None,
            )
        )
    else:
        opinion_revision_session.execute(
            update(User).where(User.id == AUTHOR_ID).values(is_deleted=True)
        )
    opinion_revision_session.flush()
    claim = _opinion_claim(opinion_content_id=HISTORICAL_CONTENT_ID)
    _add_claimed_work(opinion_revision_session, claim=claim)

    result = prepare_claimed_work(
        opinion_revision_session,
        claim=claim,
    )

    assert result == ProcessWorkResult(work_id=1, status="ineligible_source")
    work = opinion_revision_session.get(ContentTranslationWork, claim.id)
    assert work is not None
    assert work.status == ContentTranslationWorkStatus.failed
    assert work.last_error_code == "ineligible_source"
    expected_message = (
        "Opinion is hidden"
        if ineligible_source == "hidden"
        else "Opinion author account is deleted"
    )
    assert work.last_error_message == expected_message
    assert work.lease_owner is None
    assert work.lease_token is None
    assert work.lease_expires_at is None


def test_rechecks_hide_moderation_before_publication(
    opinion_revision_session: Session,
) -> None:
    claim = _opinion_claim(opinion_content_id=HISTORICAL_CONTENT_ID)
    _add_claimed_work(opinion_revision_session, claim=claim)
    prepared = prepare_claimed_work(opinion_revision_session, claim=claim)
    assert isinstance(prepared, PreparedContentTranslation)
    opinion_revision_session.commit()
    bundle = generate_translation_bundle(
        prepared=prepared,
        translation_service=_translation_service(),
        check_active=lambda: None,
    )
    opinion_revision_session.add(
        OpinionModeration(
            opinion_id=OPINION_ID,
            author_id=None,
            moderation_action=OpinionModerationAction.hide,
            moderation_reason=ModerationReasonEnum.spam,
            moderation_explanation=None,
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
            deleted_at=None,
        )
    )
    result = publish_translation_bundle(
        opinion_revision_session,
        claim=claim,
        bundle=bundle,
    )

    assert result == ProcessWorkResult(work_id=1, status="ineligible_source")
    work = opinion_revision_session.get(ContentTranslationWork, claim.id)
    assert work is not None
    assert work.status == ContentTranslationWorkStatus.failed
    assert work.last_error_code == "ineligible_source"
    assert work.last_error_message == "Opinion is hidden"


@pytest.mark.parametrize("provider_failed", [False, True])
def test_revoked_target_blocks_publication_and_provider_failure_events(
    opinion_revision_session: Session,
    provider_failed: bool,
) -> None:
    session = opinion_revision_session
    claim = _opinion_claim(opinion_content_id=CURRENT_CONTENT_ID)
    _add_claimed_work(session, claim=claim)
    prepared = prepare_claimed_work(session, claim=claim)
    assert isinstance(prepared, PreparedContentTranslation)
    session.commit()
    session.execute(update(Conversation).values(dynamic_translation_enabled=False))
    if provider_failed:
        result = translation_db.fail_claimed_work(
            session, claim=claim, error_type="TimeoutError", prepared_source=prepared.source
        )
    else:
        bundle = generate_translation_bundle(
            prepared=prepared, translation_service=_translation_service(), check_active=lambda: None
        )
        result = publish_translation_bundle(session, claim=claim, bundle=bundle)
    assert result.status == "missing_source"
    work = session.get(ContentTranslationWork, claim.id)
    assert work is not None and work.last_error_code == "missing_source"
    assert work.lease_token is None


def test_promoted_source_matching_target_needs_no_provider_call(
    opinion_revision_session: Session,
) -> None:
    session = opinion_revision_session
    claim = _opinion_claim(opinion_content_id=CURRENT_CONTENT_ID)
    _add_claimed_work(session, claim=claim)
    session.execute(
        update(OpinionContent)
        .where(OpinionContent.id == CURRENT_CONTENT_ID)
        .values(
            source_language_code="en",
            source_raw_language_code="en-US",
            source_language_provider="google_translate",
        )
    )
    assert prepare_claimed_work(session, claim=claim) == ProcessWorkResult(
        work_id=claim.id, status="completed"
    )


def _add_claimed_work(
    session: Session,
    *,
    claim: ClaimedContentTranslationWork,
) -> None:
    assert isinstance(claim.source_revision, ContentRevision)
    now = datetime.now(UTC)
    session.add(
        ContentTranslationWork(
            id=claim.id,
            conversation_id=CONVERSATION_ID,
            source_kind=claim.source_kind,
            opinion_content_id=claim.source_revision.content_id,
            display_language_code=claim.display_language_code,
            status=ContentTranslationWorkStatus.running,
            priority_rank=0,
            attempt_count=1,
            lease_owner="worker-1",
            lease_token=claim.lease_token,
            lease_expires_at=now + timedelta(minutes=1),
            requested_at=now,
            created_at=now,
            updated_at=now,
        )
    )
    session.flush()


def _opinion_claim(*, opinion_content_id: int) -> ClaimedContentTranslationWork:
    return ClaimedContentTranslationWork(
        conversation_slug_id="conv1234",
        source_revision=ContentRevision(
            kind=ContentTranslationSourceKind.opinion, content_id=opinion_content_id
        ),
        display_language_code=DisplayLanguageCode.en,
        lease_token=uuid.uuid4(),
        work_ids=(1,),
    )


def _translation_service() -> SimulatedTranslationService:
    return SimulatedTranslationService(
        mode=SimulatedTranslationMode.SUCCESS,
        retryable_failure_attempts=0,
    )
