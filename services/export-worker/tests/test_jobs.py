"""Use EXPORT_TEST_DATABASE_URL for PostgreSQL lease tests; isolate all rows in a new schema."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta
from unittest.mock import Mock
from urllib.parse import unquote
from uuid import uuid4

import pytest
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.engine import Connection, Engine

from export_worker import generated_models as m
from export_worker.__main__ import run_job
from export_worker.capture import capture_session
from export_worker.jobs import (
    MAX_ATTEMPTS,
    AccessRevoked,
    Job,
    Superseded,
    claim,
    failed,
    publish,
    register_upload,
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
                m.ConversationExportObject,
                m.ConversationExportArtifact,
                m.ConversationExportRequest,
                m.ConversationExportRequestFile,
                m.ConversationViewSnapshot,
                m.ConversationExportDisclosure,
                m.Notification,
                m.NotificationExport,
                m.RealtimeEventOutbox,
            )
        ]
        m.Base.metadata.create_all(conn, tables=tables)
        conn.execute(insert(m.ConversationExportDisclosure).values(conversation_id=1))
        # The generated worker model intentionally omits migration-owned unique indexes.
        conn.exec_driver_sql(
            "CREATE UNIQUE INDEX notification_slug_test_idx ON notification(slug_id)"
        )
        enqueue_export(conn, view_id=1)
    return db


def enqueue_export(conn: Connection, *, view_id: int) -> None:
    now = datetime.now()
    conn.execute(
        insert(m.ConversationViewSnapshot).values(
            id=view_id,
            conversation_id=1,
            opinion_group_spec_id=1,
            analysis_snapshot_id=1,
            view_reason="analysis_completed",
            is_closed=False,
            opinion_count=1,
            vote_count=0,
            participant_count=0,
            total_opinion_count=1,
            total_vote_count=0,
            total_participant_count=0,
            moderated_opinion_count=0,
            hidden_opinion_count=0,
            created_at=now,
            activated_at=now,
        )
    )
    gen = conn.scalar(
        insert(m.ConversationExportGeneration)
        .values(
            slug_id=f"native{view_id}",
            conversation_id=1,
            format="xlsx",
            view_snapshot_id=view_id,
            snapshot_pinned=True,
            pinned_input_mode="closing",
            status="queued",
            next_attempt_at=now - timedelta(days=1),
            collecting_ends_at=now,
            created_at=now,
            updated_at=now,
        )
        .returning(m.ConversationExportGeneration.id)
    )
    request_id = conn.scalar(
        insert(m.ConversationExportRequest)
        .values(
            slug_id=f"request{view_id}",
            generation_id=gen,
            user_id=uuid4(),
            conversation_id=1,
            status="processing",
            expires_at=now + timedelta(days=1),
            created_at=now,
            updated_at=now,
        )
        .returning(m.ConversationExportRequest.id)
    )
    artifact_id = conn.scalar(
        insert(m.ConversationExportArtifact)
        .values(
            generation_id=gen,
            audience="owner",
            file_type="bundle",
            file_name="activity.xlsx",
            status="queued",
            created_at=now,
            updated_at=now,
        )
        .returning(m.ConversationExportArtifact.id)
    )
    conn.execute(
        insert(m.ConversationExportRequestFile).values(
            request_id=request_id,
            artifact_id=artifact_id,
            file_type="bundle",
            audience="owner",
            created_at=now,
        )
    )


@pytest.mark.parametrize(
    "view_replayed, replica_revision, request_replayed, survey, replacement, use_replica",
    [
        (False, 1, True, None, None, False),
        (True, None, True, None, None, False),
        (True, 0, True, None, None, False),
        (True, 1, False, None, None, False),
        (True, 1, True, None, None, True),
        (True, 1, True, 1, None, False),
        (True, 1, True, None, 2, False),
    ],
)
def test_capture_uses_replica_after_snapshot_and_request_replay(
    engine: Engine,
    replica_db: Engine,
    view_replayed: bool,
    replica_revision: int | None,
    request_replayed: bool,
    survey: int | None,
    replacement: int | None,
    use_replica: bool,
    monkeypatch,
) -> None:
    monkeypatch.setattr("export_worker.capture.require_access", Mock())
    view = m.Base.metadata.tables[m.ConversationViewSnapshot.__tablename__]
    request = m.Base.metadata.tables[m.ConversationExportRequest.__tablename__]
    disclosure = m.Base.metadata.tables[m.ConversationExportDisclosure.__tablename__]
    m.Base.metadata.create_all(replica_db, tables=[view, request, disclosure])
    with engine.begin() as writer:
        writer.execute(update(m.ConversationExportDisclosure).values(revision=1))
        writer.execute(
            update(view).values(
                survey_aggregate_snapshot_id=survey, close_replacement_generation=replacement
            )
        )
    if replica_revision is not None:
        with replica_db.begin() as reader:
            reader.execute(
                insert(m.ConversationExportDisclosure).values(
                    conversation_id=1, revision=replica_revision
                )
            )
    with engine.connect() as writer, replica_db.begin() as reader:
        if view_replayed:
            reader.execute(insert(view), dict(writer.execute(select(view)).mappings().one()))
        if request_replayed:
            reader.execute(insert(request), dict(writer.execute(select(request)).mappings().one()))
    job = claim(engine)
    assert isinstance(job, Job)
    expected = replica_db if use_replica else engine
    with capture_session(engine, replica=replica_db, job=job) as session:
        assert session.get_bind() is expected
        # A concurrent commit after the routing check must not change the capture's view.
        with expected.begin() as conn:
            conn.execute(update(view).values(export_revoked_at=func.now()))
        assert session.scalars(select(view.c.export_revoked_at)).one() is None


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


def test_deleted_request_cannot_capture_or_publish(engine: Engine) -> None:
    job = claim(engine)
    assert isinstance(job, Job)
    with engine.begin() as conn:
        conn.execute(update(m.ConversationExportRequest).values(deleted_at=func.now()))

    with pytest.raises(Superseded), capture_session(engine, replica=None, job=job):
        pytest.fail("A deleted request must not begin capture")
    assert not renew(engine, job=job)
    with pytest.raises(Superseded):
        publish(engine, job=job, key="deleted", size=1, filename="deleted.xlsx")


@pytest.mark.parametrize("hard", [False, True])
def test_snapshot_deletion_ends_only_its_job(engine, hard):
    job = claim(engine)
    assert isinstance(job, Job)
    with engine.begin() as conn:
        if hard:
            conn.execute(delete(m.ConversationViewSnapshot))
        else:
            conn.execute(update(m.ConversationViewSnapshot).values(export_revoked_at=func.now()))
        enqueue_export(conn, view_id=2)
    # Capture aborts before contacting the object store.
    store = Mock()
    run_job(engine, replica=None, job=job, s3=store, bucket="unused", region="eu-west-1")
    store.upload_file.assert_not_called()
    with engine.connect() as conn:
        assert (
            conn.scalar(
                select(m.ConversationExportRequest.failure_reason).where(
                    m.ConversationExportRequest.id == job.request_id
                )
            )
            == "snapshot_deleted"
        )
        assert (
            conn.scalar(
                select(m.ConversationExportGeneration.lease_token).where(
                    m.ConversationExportGeneration.id == job.generation_id
                )
            )
            is None
        )
        assert (
            conn.scalar(
                select(m.ConversationExportArtifact.s3_key).where(
                    m.ConversationExportArtifact.id == job.artifact_id
                )
            )
            is None
        )
        assert conn.scalar(select(func.count()).select_from(m.NotificationExport)) == 1
    next_job = claim(engine)
    assert isinstance(next_job, Job) and next_job.snapshot_id == 2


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


def seed_owner_access(engine: Engine, job: Job, *, revoked: bool) -> None:
    models = [
        m.User,
        m.Conversation,
        m.Organization,
        m.OrganizationMembership,
        m.ProjectOrganizationOwnership,
        m.Project,
    ]
    tables = [m.Base.metadata.tables[model.__tablename__] for model in models]
    m.Base.metadata.create_all(engine, tables=tables)
    now = datetime.now()
    timestamps = {"created_at": now, "updated_at": now}
    with engine.begin() as conn:
        conn.execute(
            insert(m.Project).values(
                id=1,
                title="Project",
                slug="project",
                directory_visibility="listed",
                participation_mode="guest",
                **timestamps,
            )
        )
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
                id=1,
                user_id=job.requester,
                organization_id=1,
                role="moderator" if revoked else "manager",
                **timestamps,
            )
        )


def test_public_capture_loses_access_when_the_activity_reopens(engine):
    claimed = claim(engine)
    assert isinstance(claimed, Job)
    job = replace(claimed, owner=False, include_votes=False)
    seed_owner_access(engine, job, revoked=True)
    with engine.begin() as conn:
        conn.execute(
            update(m.Conversation).values(
                community_results_visibility="while_closed", is_closed=True
            )
        )
    with capture_session(engine, replica=None, job=job):
        pass
    with engine.begin() as conn:
        conn.execute(update(m.Conversation).values(is_closed=False))
    with pytest.raises(AccessRevoked), capture_session(engine, replica=None, job=job):
        pass


@pytest.mark.parametrize("revoked", [False, True])
def test_publication_requires_current_owner_access(engine, revoked):
    job = claim(engine)
    assert isinstance(job, Job)
    seed_owner_access(engine, job, revoked=revoked)
    register_upload(engine, job=job, key="attempt", bucket="private-test", region="eu-west-1")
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


@pytest.mark.parametrize(
    "format, title, object_name, download_name, fallback",
    [
        (
            "xlsx",
            "Priorités / du quartier",
            "activity.xlsx",
            "Priorités du quartier — 2026-12-08.xlsx",
            "Priorites du quartier - 2026-12-08.xlsx",
        ),
        (
            "parquet",
            "地域の課題",
            "activity-data.zip",
            "地域の課題 — 2026-12-08 — Parquet.zip",
            "Activity abcdef01 - 2026-12-08 - Parquet.zip",
        ),
    ],
)
def test_download_uses_checkpoint_title_and_date(
    engine, monkeypatch, format, title, object_name, download_name, fallback
):
    with engine.begin() as conn:
        conn.execute(update(m.ConversationExportGeneration).values(format=format))
    job = claim(engine)
    assert isinstance(job, Job)
    seed_owner_access(engine, job, revoked=False)
    monkeypatch.setattr(
        "export_worker.__main__.capture",
        Mock(
            return_value={
                "title": title,
                "computedAt": "2026-12-08T19:00:00+00:00",
                "activityId": "abcdef01",
            }
        ),
    )

    def write_file(out, *, path, metadata):
        path.write_bytes(b"x")

    monkeypatch.setattr("export_worker.__main__.spreadsheet", write_file)
    monkeypatch.setattr("export_worker.__main__.parquet_package", write_file)
    store = Mock()
    run_job(engine, replica=None, job=job, s3=store, bucket="private", region="eu-west-1")

    upload = store.upload_file.call_args
    key = upload.args[2]
    assert key.endswith(f"/{object_name}")
    disposition = upload.kwargs["ExtraArgs"]["ContentDisposition"]
    assert disposition.isascii()
    assert disposition.startswith(f'attachment; filename="{fallback}"; ')
    assert unquote(disposition.split("filename*=UTF-8''", 1)[1]) == download_name
    with engine.connect() as conn:
        assert conn.scalar(select(m.ConversationExportArtifact.file_name)) == download_name
        assert conn.scalar(select(m.ConversationExportObject.s3_key)) == key


@pytest.mark.parametrize("change", ["soft_delete", "hard_delete", "redact"])
def test_change_during_upload_discards_private_object(engine, monkeypatch, change):
    job = claim(engine)
    assert isinstance(job, Job)
    seed_owner_access(engine, job, revoked=False)
    monkeypatch.setattr(
        "export_worker.__main__.capture",
        Mock(
            return_value={
                "title": "Community priorities",
                "computedAt": "2026-12-08T19:00:00+00:00",
                "activityId": "activity",
            }
        ),
    )
    monkeypatch.setattr(
        "export_worker.__main__.spreadsheet", lambda out, *, path, metadata: path.write_bytes(b"x")
    )

    def change_during_upload(*args, **kwargs):
        with engine.begin() as conn:
            if change == "redact":
                conn.execute(update(m.ConversationExportDisclosure).values(revision=1))
            elif change == "soft_delete":
                conn.execute(
                    update(m.ConversationViewSnapshot).values(export_revoked_at=func.now())
                )
            else:
                conn.execute(delete(m.ConversationViewSnapshot))

    store = Mock()
    store.upload_file.side_effect = change_during_upload
    run_job(engine, replica=None, job=job, s3=store, bucket="private", region="eu-west-1")
    key = store.upload_file.call_args.args[2]
    store.delete_object.assert_called_once_with(Bucket="private", Key=key)
    with engine.begin() as conn:
        assert conn.scalar(select(m.ConversationExportArtifact.s3_key)) is None
        if change != "redact":
            assert (
                conn.scalar(select(m.ConversationExportRequest.failure_reason))
                == "snapshot_deleted"
            )
            return
        assert conn.scalar(select(m.ConversationExportRequest.status)) == "processing"
        assert conn.scalar(select(func.count()).select_from(m.NotificationExport)) == 0
        conn.execute(update(m.ConversationExportGeneration).values(next_attempt_at=func.now()))
    retry = claim(engine)
    assert isinstance(retry, Job)
    assert retry.snapshot_id == job.snapshot_id and retry.token != job.token
    assert retry.input_mode == job.input_mode == m.AnalysisInputMode.closing
    assert retry.disclosure_revision == 1 and retry.attempt == job.attempt
    store.upload_file.side_effect = None
    run_job(engine, replica=None, job=retry, s3=store, bucket="private", region="eu-west-1")
    with engine.connect() as conn:
        assert conn.scalar(select(m.ConversationExportRequest.status)) == "completed"
