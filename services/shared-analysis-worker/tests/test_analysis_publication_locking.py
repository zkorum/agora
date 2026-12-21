from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from typing import TYPE_CHECKING
from uuid import uuid4

import pytest
from sqlalchemy import DefaultClause, MetaData, create_engine, event, func, select, update
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from agora_analysis_worker_shared.db import (
    AnalysisWorkStatePersistenceError,
    ClaimedWorkItem,
    StoredInputSnapshot,
    persist_analysis_baselines_batch,
    persist_empty_vote_matrix_results_batch,
)
from agora_analysis_worker_shared.generated_models import (
    AnalysisExportVoteSource,
    AnalysisInputSnapshot,
    AnalysisSnapshot,
    AnalysisWorkState,
    Base,
    Conversation,
    ConversationLanguageSettingsSource,
    ConversationParticipant,
    ConversationType,
    ConversationViewSnapshot,
    OpinionGroupVariant,
    ParticipationMode,
    PolisConversationConfig,
    PolisVotingPresentation,
    RealtimeEventOutbox,
    User,
    Vote,
    VoteContent,
    VoteEnumAll,
)
from agora_analysis_worker_shared.input_snapshot import VoteInputRow, prepare_input_snapshot
from agora_analysis_worker_shared.retained_inputs import (
    AnalysisViewCounters,
    LiveAnalysisResultInput,
    prepare_analysis_baseline,
)

if TYPE_CHECKING:
    from collections.abc import Iterator

    from sqlalchemy import Engine


@pytest.fixture
def publication_postgres_engine() -> Iterator[Engine]:
    dsn = os.getenv("AGORA_TEST_POSTGRES_DSN")
    if dsn is None:
        pytest.skip("Set AGORA_TEST_POSTGRES_DSN to run publication lock/lease tests")
    schema = f"publication_lease_test_{uuid4().hex}"
    base = create_engine(
        dsn.replace("postgresql://", "postgresql+psycopg://", 1),
        connect_args={"options": "-c lock_timeout=5000 -c statement_timeout=10000"},
    )
    engine = base.execution_options(schema_translate_map={None: schema})
    try:
        with base.begin() as connection:
            connection.execute(CreateSchema(schema))
        metadata = MetaData()
        for table in Base.metadata.tables.values():
            copied = table.to_metadata(metadata)
            if "created_at" in copied.c:
                copied.c.created_at.server_default = DefaultClause(func.now())
        metadata.create_all(engine)
        yield engine
    finally:
        # Only the uniquely named schema created by this fixture is disposable.
        with base.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True, if_exists=True))
        base.dispose()


def test_export_links_respect_detachment_withdrawal_and_retry(
    publication_postgres_engine: Engine,
) -> None:
    engine = publication_postgres_engine
    now = datetime.now(UTC)
    user_id = uuid4()
    participant_id = uuid4()
    other = uuid4()
    with Session(engine) as session, session.begin():
        session.add(User(id=user_id, username="test", created_at=now, updated_at=now))
        session.add(
            ConversationParticipant(
                id=participant_id, conversation_id=1, user_id=user_id, created_at=now
            )
        )
        for revision in (1, 2, 3):
            session.add(
                Vote(
                    id=revision,
                    author_id=user_id if revision != 2 else other,
                    participant_id=participant_id,
                    opinion_id=revision,
                    current_content_id=None if revision == 3 else revision,
                    created_at=now,
                    updated_at=now,
                )
            )
            session.add(
                VoteContent(
                    id=revision,
                    vote_id=revision,
                    opinion_content_id=revision,
                    vote=VoteEnumAll.agree,
                    created_at=now,
                )
            )
    rows = [
        VoteInputRow(
            conversation_id=1,
            data_generation=1,
            user_id=user_id,
            participant_id=participant_id,
            opinion_id=i,
            opinion_content_id=i,
            vote="agree",
            vote_revision_id=i,
        )
        for i in (3, 1, 2, 4)
    ]
    baseline = prepare_analysis_baseline(
        complete=prepare_input_snapshot(conversation_id=1, data_generation=1, rows=rows),
        effective=prepare_input_snapshot(conversation_id=1, data_generation=1, rows=rows[1:3]),
    )
    stored = persist_analysis_baselines_batch(engine, baselines=[baseline])[1]
    with Session(engine) as session, session.begin():
        assert session.get_one(AnalysisInputSnapshot, stored.id).export_votes_revoked_at is None
        complete = session.scalars(
            select(AnalysisInputSnapshot).where(AnalysisInputSnapshot.id != stored.id)
        ).one()
        assert complete.export_votes_revoked_at is not None
        links = session.scalars(select(AnalysisExportVoteSource)).all()
        assert {link.input_snapshot_id for link in links} == {stored.id, complete.id}
        for link in links:
            assert (link.participant_index, link.opinion_index, link.revision_id) == (0, 0, 1)
            link.revision_id = None
    assert persist_analysis_baselines_batch(engine, baselines=[baseline])[1] == stored
    with Session(engine) as session:
        assert session.scalars(select(AnalysisExportVoteSource.revision_id)).all() == [None, None]


@pytest.mark.parametrize("change", ["expired", "heartbeat", "append", "withdrawal"])
def test_publication_rechecks_lease_and_inputs_after_lock_wait(
    publication_postgres_engine: Engine,
    change: str,
) -> None:
    engine = publication_postgres_engine
    if change == "heartbeat":
        engine = engine.execution_options(isolation_level="REPEATABLE READ")
    now = datetime.now(UTC)
    claim = ClaimedWorkItem(
        id=1,
        conversation_id=1,
        conversation_slug_id="lease001",
        opinion_group_spec_id=1,
        data_generation=1,
        attempt_count=1,
        lease_token="publication-lease",
        persisted_analysis_snapshot_id=None,
    )
    with Session(engine) as session, session.begin():
        session.add(
            PolisConversationConfig(
                id=1,
                analysis_data_generation=5,
                analysis_invalidation_generation=1,
                voting_presentation=PolisVotingPresentation.list,
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            Conversation(
                id=1,
                slug_id=claim.conversation_slug_id,
                project_id=1,
                polis_config_id=1,
                current_content_id=1,
                language_settings_source=ConversationLanguageSettingsSource.conversation_override,
                participation_mode=ParticipationMode.account_required,
                conversation_type=ConversationType.polis,
                created_at=now,
                updated_at=now,
                last_reacted_at=now,
            )
        )
        session.add(
            OpinionGroupVariant(id=1, opinion_group_spec_id=1, group_count=2, created_at=now)
        )
        session.add(
            AnalysisWorkState(
                id=claim.id,
                conversation_id=claim.conversation_id,
                opinion_group_spec_id=claim.opinion_group_spec_id,
                running_data_generation=claim.data_generation,
                lease_owner="worker",
                lease_token=claim.lease_token,
                lease_expires_at=now + timedelta(minutes=5),
                created_at=now,
                updated_at=now,
            )
        )
    vote_change = change in {"append", "withdrawal"}
    locked_table = Conversation if vote_change else AnalysisWorkState
    waiting_for_lock = Event()
    prepared = prepare_input_snapshot(conversation_id=1, data_generation=1, rows=[])

    def record_lock(
        _connection: object,
        _cursor: object,
        statement: str,
        _parameters: object,
        _context: object,
        _executemany: bool,
    ) -> None:
        if "FOR UPDATE" in statement and locked_table.__tablename__ in statement:
            waiting_for_lock.set()

    def publish() -> list[int]:
        return persist_empty_vote_matrix_results_batch(
            engine,
            claims=[claim],
            stored_input_snapshots_by_conversation_id={
                1: StoredInputSnapshot(
                    id=1, conversation_id=1, data_generation=1, input_hash=prepared.input_hash
                )
            },
            inputs_by_conversation_id={
                1: LiveAnalysisResultInput(
                    numerical=prepared, counters=AnalysisViewCounters(0, 0, 0, 0, 0, 0)
                )
            },
        )

    with ThreadPoolExecutor(max_workers=1) as executor:
        with Session(engine) as blocker, blocker.begin():
            blocker.execute(select(locked_table.id).with_for_update()).all()
            event.listen(engine, "before_cursor_execute", record_lock)
            publishing = executor.submit(publish)
            assert waiting_for_lock.wait(timeout=5)
            if vote_change:
                blocker.execute(update(Conversation).values(last_reacted_at=func.now()))
                blocker.execute(
                    update(PolisConversationConfig).values(
                        analysis_data_generation=6,
                        analysis_invalidation_generation=6 if change == "withdrawal" else 1,
                    )
                )
            else:
                blocker.execute(
                    update(AnalysisWorkState).values(
                        lease_expires_at=func.clock_timestamp()
                        if change == "expired"
                        else now + timedelta(minutes=10)
                    )
                )
        try:
            if change == "expired":
                with pytest.raises(AnalysisWorkStatePersistenceError, match="no longer active"):
                    publishing.result(timeout=10)
            else:
                assert publishing.result(timeout=10) == [claim.conversation_id]
        finally:
            event.remove(engine, "before_cursor_execute", record_lock)
    with Session(engine) as session:
        expected = 1 if change in {"heartbeat", "append"} else 0
        for model in (AnalysisSnapshot, ConversationViewSnapshot, RealtimeEventOutbox):
            assert session.scalar(select(func.count()).select_from(model)) == expected
