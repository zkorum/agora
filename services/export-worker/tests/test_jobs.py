"""Use EXPORT_TEST_DATABASE_URL for PostgreSQL lease tests; isolate all rows in a new schema."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, insert, select, update
from sqlalchemy.engine import Engine

from export_worker import generated_models as m
from export_worker.capture import capture_session
from export_worker.jobs import (
    MAX_ATTEMPTS,
    AccessRevoked,
    Job,
    Superseded,
    claim,
    failed,
    publish,
    renew,
)


@pytest.fixture
def engine(postgres_db: Engine) -> Engine:
    db = postgres_db
    with db.begin() as conn:
        tables = [
            m.Base.metadata.tables[model.__tablename__]
            for model in (
                m.ConversationExportGeneration,
                m.ConversationExportArtifact,
                m.ConversationExportRequest,
                m.ConversationExportRequestFile,
                m.Notification,
                m.NotificationExport,
                m.RealtimeEventOutbox,
            )
        ]
        m.Base.metadata.create_all(conn, tables=tables)
        now = datetime.now()
        # The generated worker model intentionally omits migration-owned unique indexes.
        conn.exec_driver_sql(
            "CREATE UNIQUE INDEX notification_slug_test_idx ON notification(slug_id)"
        )
        gen = conn.scalar(
            insert(m.ConversationExportGeneration)
            .values(
                slug_id="native",
                conversation_id=1,
                format="xlsx",
                status="queued",
                next_attempt_at=now - timedelta(days=1),
                collecting_ends_at=now,
                created_at=now,
                updated_at=now,
            )
            .returning(m.ConversationExportGeneration.id)
        )
        conn.execute(
            insert(m.ConversationExportRequest).values(
                slug_id="request",
                generation_id=gen,
                user_id=uuid4(),
                conversation_id=1,
                status="processing",
                expires_at=now + timedelta(days=1),
                created_at=now,
                updated_at=now,
            )
        )
        conn.execute(
            insert(m.ConversationExportArtifact).values(
                generation_id=gen,
                audience="owner",
                file_type="bundle",
                file_name="activity.xlsx",
                status="queued",
                created_at=now,
                updated_at=now,
            )
        )
        conn.execute(
            insert(m.ConversationExportRequestFile).values(
                request_id=1,
                artifact_id=1,
                file_type="bundle",
                audience="owner",
                created_at=now,
            )
        )
    return db


@pytest.mark.parametrize("replay", ["before_claim", "during_wait", "still_behind"])
def test_capture_uses_replica_after_request_replays(
    engine: Engine, replica_db: Engine, monkeypatch: pytest.MonkeyPatch, replay: str
) -> None:
    request = m.Base.metadata.tables[m.ConversationExportRequest.__tablename__]
    request.create(replica_db)

    def replay_request() -> None:
        with engine.connect() as writer, replica_db.begin() as reader:
            row = writer.execute(select(request)).mappings().one()
            reader.execute(insert(request), dict(row))

    if replay == "before_claim":
        replay_request()
    job = claim(engine)
    assert isinstance(job, Job)
    waits: list[float] = []

    def replay_during_wait(delay: float) -> None:
        waits.append(delay)
        if replay == "during_wait":
            replay_request()

    monkeypatch.setattr("export_worker.capture.sleep", replay_during_wait)
    expected = engine if replay == "still_behind" else replica_db
    with capture_session(engine, replica=replica_db, job=job) as session:
        assert session.get_bind() is expected
        # A concurrent commit after the routing check must not change the capture's view.
        with expected.begin() as conn:
            conn.execute(update(m.ConversationExportRequest).values(deleted_at=func.now()))
        assert session.scalars(select(m.ConversationExportRequest.deleted_at)).one() is None
    assert waits == ([] if replay == "before_claim" else [0.5])


def test_concurrent_claim_and_stale_publish(engine):
    with ThreadPoolExecutor(max_workers=2) as pool:
        claims = [job for job in pool.map(claim, [engine, engine]) if isinstance(job, Job)]
    assert len(claims) == 1
    first = claims[0]
    assert renew(engine, job=first)
    with engine.begin() as conn:
        conn.execute(
            update(m.ConversationExportGeneration).values(
                lease_expires_at=func.now() - timedelta(minutes=1)
            )
        )
    second = claim(engine)
    assert isinstance(second, Job) and second.token != first.token and second.attempt == 2
    with pytest.raises(Superseded), capture_session(engine, replica=None, job=first):
        pytest.fail("A superseded claim must not begin capture on the writer")
    assert not renew(engine, job=first)
    with pytest.raises(Superseded):
        publish(engine, job=first, key="stale", filename="old.xlsx", size=100)
    failed(engine, job=first, retryable=False)
    assert renew(engine, job=second)
    failed(engine, job=second, retryable=False)
    failed(engine, job=second, retryable=False)
    with engine.connect() as conn:
        assert conn.scalar(select(m.ConversationExportRequest.status)) == "failed"
        assert conn.scalar(select(func.count()).select_from(m.NotificationExport)) == 1
        assert conn.scalar(select(func.count()).select_from(m.RealtimeEventOutbox)) == 1
        assert conn.scalar(select(m.ConversationExportArtifact.s3_key)) is None


def test_deleted_request_cannot_capture_or_publish(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    job = claim(engine)
    assert isinstance(job, Job)
    with engine.begin() as conn:
        conn.execute(update(m.ConversationExportRequest).values(deleted_at=func.now()))

    def unexpected_wait(_: float) -> None:
        pytest.fail("The deleted request is visible; waiting for replay cannot help")

    monkeypatch.setattr("export_worker.capture.sleep", unexpected_wait)
    with pytest.raises(Superseded), capture_session(engine, replica=engine, job=job):
        pytest.fail("A deleted request must not begin capture")
    assert not renew(engine, job=job)
    with pytest.raises(Superseded):
        publish(engine, job=job, key="deleted", size=1, filename="deleted.xlsx")


def test_retry_budget_and_backoff(engine):
    for attempt in range(1, MAX_ATTEMPTS + 1):
        job = claim(engine)
        assert isinstance(job, Job) and job.attempt == attempt
        failed(engine, job=job, retryable=True)
        assert claim(engine) is None
        if attempt < MAX_ATTEMPTS:
            with engine.begin() as conn:
                conn.execute(
                    update(m.ConversationExportGeneration).values(next_attempt_at=func.now())
                )
    with engine.connect() as conn:
        assert conn.scalar(select(m.ConversationExportRequest.status)) == "failed"
        assert conn.scalar(select(func.count()).select_from(m.NotificationExport)) == 1


@pytest.mark.parametrize("revoked", [False, True])
def test_publication_requires_current_owner_access(engine, revoked):
    job = claim(engine)
    assert isinstance(job, Job)
    models = [
        m.User,
        m.Conversation,
        m.Organization,
        m.OrganizationMembership,
        m.ProjectOrganizationOwnership,
        m.OrganizationMembershipAllProjectCapability,
    ]
    tables = [m.Base.metadata.tables[model.__tablename__] for model in models]
    m.Base.metadata.create_all(engine, tables=tables)
    now = datetime.now()
    timestamps = {"created_at": now, "updated_at": now}
    with engine.begin() as conn:
        conn.execute(
            insert(m.User).values(
                id=job.requester, polis_participant_id=1, username="requester", **timestamps
            )
        )
        conn.execute(
            insert(m.Conversation).values(
                id=job.conversation_id,
                current_content_id=1,
                slug_id="activity",
                project_id=1,
                language_settings_source="project_inherited",
                participation_mode="guest",
                conversation_type="polis",
                last_reacted_at=now,
                **timestamps,
            )
        )
        conn.execute(
            insert(m.Organization).values(
                id=1,
                slug="team",
                display_name="Team",
                default_language_code="en",
                directory_visibility="listed",
                is_full_image_path=False,
                **timestamps,
            )
        )
        conn.execute(
            insert(m.ProjectOrganizationOwnership).values(
                project_id=1, organization_id=1, created_at=now
            )
        )
        conn.execute(
            insert(m.OrganizationMembership).values(
                id=1, user_id=job.requester, organization_id=1, **timestamps
            )
        )
        conn.execute(
            insert(m.OrganizationMembershipAllProjectCapability).values(
                organization_membership_id=1,
                capability="conversation_edit",
                deleted_at=now if revoked else None,
                revoked_by_user_id=job.requester if revoked else None,
                **timestamps,
            )
        )
    if revoked:
        with pytest.raises(AccessRevoked):
            publish(engine, job=job, key="attempt", filename="activity.xlsx", size=123)
    else:
        # The vote buffer holds this row lock while persisting a batch. Publication
        # on another connection must complete before the vote transaction ends.
        with engine.begin() as voter:
            voter.execute(select(m.Conversation.id).with_for_update(key_share=True))
            publish(engine, job=job, key="attempt", filename="activity.xlsx", size=123)
        with pytest.raises(Superseded):
            publish(engine, job=job, key="duplicate", filename="activity.xlsx", size=123)
    with engine.connect() as conn:
        assert conn.scalar(select(m.ConversationExportRequest.status)) == (
            "processing" if revoked else "completed"
        )
        assert conn.scalar(select(m.ConversationExportArtifact.s3_key)) == (
            None if revoked else "attempt"
        )
        assert conn.scalar(select(func.count()).select_from(m.NotificationExport)) == (
            0 if revoked else 1
        )
