from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import create_engine, update
from sqlalchemy.orm import Session

from content_translation_worker.db import fetch_ranking_item_source
from content_translation_worker.generated_models import (
    AnalysisInputMode,
    Base,
    Conversation,
    ConversationAnalysisClose,
    ConversationLanguageSettingsSource,
    ConversationType,
    DirectoryVisibility,
    ParticipationMode,
    Project,
    QvCalculation,
    QvCalculationState,
    QvInputItem,
    QvInputSnapshot,
    RankingConversationStatsCheckpoint,
    RankingConversationStatsItem,
    RankingConversationStatsSnapshot,
    RankingItem,
    RankingItemContent,
    RankingItemLifecycleStatus,
    User,
)


def test_accepted_qv_revision_is_eligible_but_unpublished_redacted_and_hidden_sources_are_not() -> (
    None
):
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(
        engine,
        tables=[
            Base.metadata.tables[model.__tablename__]
            for model in (
                User,
                Project,
                Conversation,
                ConversationAnalysisClose,
                RankingItem,
                RankingItemContent,
                RankingConversationStatsSnapshot,
                RankingConversationStatsItem,
                RankingConversationStatsCheckpoint,
                QvCalculation,
                QvCalculationState,
                QvInputSnapshot,
                QvInputItem,
            )
        ],
    )
    now = datetime.now(UTC)
    version = uuid.uuid4()
    calculation_id = uuid.uuid4()
    snapshot_id = uuid.uuid4()
    with Session(engine) as session:
        session.add(
            Project(
                id=1,
                slug="project",
                title="Project",
                directory_visibility=DirectoryVisibility.listed,
                participation_mode=ParticipationMode.guest,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            Conversation(
                id=1,
                slug_id="qvtest01",
                project_id=1,
                current_content_id=1,
                is_importing=False,
                is_closed=True,
                closed_finalized_at=now,
                closing_target_revision=1,
                dynamic_translation_enabled=True,
                language_settings_source=ConversationLanguageSettingsSource.conversation_override,
                participation_mode=ParticipationMode.guest,
                conversation_type=ConversationType.prioritizing,
                created_at=now,
                updated_at=now,
                last_reacted_at=now,
            )
        )
        session.add(
            RankingItem(
                id=1,
                slug_id="item0001",
                conversation_id=1,
                current_content_id=2,
                is_seed=True,
                lifecycle_status=RankingItemLifecycleStatus.active,
                created_at=now,
                updated_at=now,
            )
        )
        session.add_all(
            [
                RankingItemContent(
                    id=1,
                    public_id=version,
                    ranking_item_id=1,
                    conversation_content_id=1,
                    title="Frozen original",
                    body="Frozen body",
                    content="<p>Frozen original</p><p>Frozen body</p>",
                    content_plain_text="Frozen original\n\nFrozen body",
                    created_at=now,
                ),
                RankingItemContent(
                    id=2,
                    ranking_item_id=1,
                    conversation_content_id=1,
                    title="Newer edit",
                    content="Newer edit",
                    content_plain_text="Newer edit",
                    created_at=now,
                ),
            ]
        )
        session.flush()
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is None
        assert fetch_ranking_item_source(session, ranking_item_content_id=2) is not None
        session.add(
            QvCalculation(
                id=calculation_id,
                conversation_id=1,
                generation=1,
                status="ready",
                input_snapshot_id=snapshot_id,
                next_attempt_at=now,
                created_at=now,
                ready_at=now,
            )
        )
        session.add(
            QvCalculationState(
                conversation_id=1,
                generation=1,
                current_calculation_id=calculation_id,
            )
        )
        session.add(
            QvInputSnapshot(
                id=snapshot_id,
                calculation_id=calculation_id,
                credit_budget=100,
                credit_pricing="quadratic",
                allow_opposition=True,
                statement_set_revision=1,
                rule_version=1,
                algorithm_version=1,
                participant_count=2,
                captured_at=now,
            )
        )
        session.add(
            QvInputItem(
                snapshot_id=snapshot_id,
                item_slug_id="item0001",
                source_version=version,
                position=0,
                title="Frozen original",
                body="Frozen body",
            )
        )
        session.flush()
        source = fetch_ranking_item_source(session, ranking_item_content_id=1)
        assert source is not None
        assert source.public_id == version
        assert source.content == "<p>Frozen original</p><p>Frozen body</p>"
        # A newer Live publication need not be the one served to participants.
        conversation = session.get_one(Conversation, 1)
        close = ConversationAnalysisClose(
            conversation_id=1,
            close_epoch=conversation.vote_buffer_epoch,
            source_revision=1,
            finalized_at=now,
            selected_input_mode=AnalysisInputMode.closing,
            served_input_mode=AnalysisInputMode.closing,
        )
        live_id, live_snapshot_id = uuid.uuid4(), uuid.uuid4()
        session.add(
            QvCalculation(
                id=live_id,
                conversation_id=1,
                generation=2,
                status="ready",
                input_snapshot_id=live_snapshot_id,
                next_attempt_at=now,
                created_at=now,
                ready_at=now,
            )
        )
        session.add(
            QvInputSnapshot(
                id=live_snapshot_id,
                calculation_id=live_id,
                credit_budget=100,
                credit_pricing="quadratic",
                allow_opposition=True,
                statement_set_revision=1,
                rule_version=1,
                algorithm_version=1,
                participant_count=0,
                captured_at=now,
            )
        )
        # Without a close binding, a ready successor cannot borrow the old pointer.
        session.execute(update(QvCalculationState).values(generation=2))
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is None
        session.add(close)
        session.execute(update(QvCalculationState).values(current_calculation_id=live_id))
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is not None
        close.served_input_mode = AnalysisInputMode.live
        close.served_result_revision = 2
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is None
        close.served_input_mode = AnalysisInputMode.closing
        close.served_result_revision = None
        session.execute(update(QvInputItem).values(content="<p>Different document</p>"))
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is None
        session.execute(
            update(QvInputItem).values(content="<p>Frozen original</p><p>Frozen body</p>")
        )
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is not None
        session.execute(update(QvInputItem).values(title="", body=None))
        assert fetch_ranking_item_source(session, ranking_item_content_id=1) is None
        session.execute(update(RankingItem).values(account_hidden_at=now))
        assert fetch_ranking_item_source(session, ranking_item_content_id=2) is None
        session.execute(update(RankingItem).values(account_hidden_at=None))
        session.execute(update(Project).values(deleted_at=now))
        assert fetch_ranking_item_source(session, ranking_item_content_id=2) is None
    engine.dispose()
