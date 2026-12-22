"""Short writer transactions for claiming and publishing native export jobs."""

from dataclasses import dataclass
from datetime import timedelta
from secrets import token_urlsafe
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, and_, func, insert, literal, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from .generated_models import (
    ActivityExportFormat,
    AnalysisInputMode,
    AnalysisSnapshot,
    Conversation,
    ConversationExportDisclosure,
    ConversationExportObject,
    ConversationViewSnapshot,
    ExportFailureReasonEnum,
    ExportGenerationStatusEnum,
    Notification,
    NotificationExport,
    Organization,
    OrganizationMembership,
    Project,
    RealtimeEventOutbox,
    User,
)
from .generated_models import (
    ConversationExportArtifact as Artifact,
)
from .generated_models import (
    ConversationExportGeneration as Generation,
)
from .generated_models import (
    ConversationExportRequest as Request,
)
from .generated_models import (
    ConversationExportRequestFile as RequestFile,
)
from .generated_models import (
    ProjectOrganizationOwnership as Ownership,
)
from .report_frame import served_frame

LEASE = timedelta(minutes=2)
MAX_ATTEMPTS = 3


class Superseded(Exception):
    """The request or attempt is no longer publishable."""


class AccessRevoked(Exception):
    """The activity or the submitted disclosure scope is no longer accessible."""


class SnapshotDeleted(Exception):
    """The pinned checkpoint is no longer exportable."""


class DisclosureChanged(Exception):
    """Render the same checkpoint again under the new redactions."""


class SnapshotIncomplete(Exception):
    """The checkpoint predates retention of data required for this export."""


@dataclass(frozen=True, slots=True)
class Job:
    generation_id: int
    request_id: int
    artifact_id: int
    conversation_id: int
    requester: UUID
    slug: str
    token: UUID
    format: ActivityExportFormat
    owner: bool
    include_votes: bool
    attempt: int
    snapshot_id: int | None
    disclosure_revision: int
    input_mode: AnalysisInputMode = AnalysisInputMode.live


def active_request() -> ColumnElement[bool]:
    return and_(
        Request.status == "processing",
        Request.deleted_at.is_(None),
        Request.expires_at > func.clock_timestamp(),
    )


def latest_export_view(
    session: Session, *, conversation: Conversation
) -> tuple[int, AnalysisInputMode] | None:
    frame = served_frame(session, conversation_id=conversation.id)
    if frame is None:
        return None
    view, analysis = ConversationViewSnapshot, AnalysisSnapshot
    query = (
        select(
            view.id,
            analysis.export_inputs_captured,
            view.export_activity_metadata.is_not(None),
            view.export_revoked_at,
        )
        .join(analysis, analysis.id == view.analysis_snapshot_id)
        .where(view.id == frame.view_id)
    )
    row = (
        session.execute(
            query.order_by(view.created_at.desc(), view.id.desc())
            .limit(1)
            .with_for_update(of=view, key_share=True, read=True)
        )
        .tuples()
        .one_or_none()
    )
    if row is None:
        return None
    id_, captured, has_metadata, revoked_at = row
    return (
        (id_, frame.input_mode)
        if conversation.is_closed or revoked_at is not None or (captured and has_metadata)
        else None
    )


def claim(engine: Engine) -> Job | Literal["retired"] | None:
    with Session(engine) as session, session.begin():
        # Recover an expired attempt even when the rest of the queue is busy.
        for status, due_at in (
            (ExportGenerationStatusEnum.processing, Generation.lease_expires_at),
            (ExportGenerationStatusEnum.queued, Generation.next_attempt_at),
        ):
            row = session.execute(
                select(Generation, Request, Artifact, active_request().label("active"))
                .join(
                    Request,
                    and_(
                        Request.generation_id == Generation.id,
                        Request.conversation_id == Generation.conversation_id,
                    ),
                )
                .join(RequestFile, RequestFile.request_id == Request.id)
                .join(
                    Artifact,
                    and_(
                        Artifact.id == RequestFile.artifact_id,
                        Artifact.generation_id == Generation.id,
                        Artifact.audience == RequestFile.audience,
                    ),
                )
                .where(
                    Generation.format.is_not(None),
                    Request.user_id.is_not(None),
                    Artifact.subject_purged.is_(False),
                    # A generic prepared plan cannot infer the partial-index predicate from $1.
                    Generation.status == literal(status.value, literal_execute=True),
                    due_at <= func.now(),
                    Artifact.file_type == "bundle",
                    RequestFile.file_type == "bundle",
                )
                .order_by(due_at, Generation.id)
                .limit(1)
                .with_for_update(of=Generation, skip_locked=True)
            ).first()
            if row is not None:
                break
        if row is None:
            return None
        generation, request, artifact, active = row
        if request.user_id is None:
            raise ValueError("Detached request cannot own an export job")
        scope = ConversationExportDisclosure
        revision = session.scalars(
            select(scope.revision)
            .where(scope.conversation_id == generation.conversation_id)
            .with_for_update(read=True)
        ).one()
        if active and not generation.snapshot_pinned:
            conversation = session.get(Conversation, generation.conversation_id)
            waiting_epoch = generation.waiting_closing_epoch
            if conversation is not None and (
                waiting_epoch is None or waiting_epoch == conversation.vote_buffer_epoch
            ):
                selected = latest_export_view(session, conversation=conversation)
                if selected is not None:
                    generation.view_snapshot_id, generation.pinned_input_mode = selected
                if generation.view_snapshot_id is None and conversation.closed_finalized_at is None:
                    if conversation.is_closed:
                        generation.waiting_closing_epoch = conversation.vote_buffer_epoch
                    session.execute(
                        update(Generation)
                        .where(Generation.id == generation.id)
                        .values(next_attempt_at=func.now() + timedelta(seconds=5))
                    )
                    return "retired"
            generation.snapshot_pinned = True
            generation.waiting_closing_epoch = None
        token = uuid4()
        if generation.format is None:
            raise ValueError("Missing native format on a claimed generation")
        job = Job(
            generation_id=generation.id,
            request_id=request.id,
            artifact_id=artifact.id,
            conversation_id=generation.conversation_id,
            requester=request.user_id,
            slug=request.slug_id,
            token=token,
            format=generation.format,
            owner=artifact.audience == "owner",
            include_votes=generation.include_votes,
            attempt=generation.attempts + 1,
            snapshot_id=generation.view_snapshot_id,
            disclosure_revision=revision,
            input_mode=generation.pinned_input_mode,
        )
        if not active:
            session.execute(
                update(Request)
                .where(
                    Request.id == request.id,
                    Request.deleted_at.is_(None),
                    Request.expires_at <= func.clock_timestamp(),
                )
                .values(deleted_at=func.now(), updated_at=func.now())
            )
            finish_failure(session, job=job, reason=ExportFailureReasonEnum.timeout)
            return "retired"
        if generation.attempts >= MAX_ATTEMPTS:
            finish_failure(session, job=job, reason=ExportFailureReasonEnum.timeout)
            return "retired"
        if job.snapshot_id is None:
            finish_failure(session, job=job, reason=ExportFailureReasonEnum.snapshot_deleted)
            return "retired"
        session.execute(
            update(Generation)
            .where(Generation.id == job.generation_id)
            .values(
                status="processing",
                attempts=job.attempt,
                lease_token=token,
                started_at=func.now(),
                heartbeat_at=func.now(),
                lease_expires_at=func.now() + LEASE,
                next_attempt_at=None,
                updated_at=func.now(),
            )
        )
        return job


def lease_matches(job: Job):
    return and_(
        Generation.id == job.generation_id,
        Generation.status == "processing",
        Generation.lease_token == job.token,
        Generation.lease_expires_at > func.clock_timestamp(),
        select(Request.id).where(Request.id == job.request_id, active_request()).exists(),
    )


def renew(engine: Engine, *, job: Job) -> bool:
    with engine.begin() as conn:
        renewed = (
            conn.scalar(
                update(Generation)
                .where(lease_matches(job))
                .values(
                    lease_expires_at=func.clock_timestamp() + LEASE,
                    heartbeat_at=func.clock_timestamp(),
                )
                .returning(Generation.id)
            )
            is not None
        )
        if renewed:
            conn.execute(
                update(ConversationExportObject)
                .where(
                    ConversationExportObject.id == job.token,
                    ConversationExportObject.cleanup_requested_at.is_(None),
                )
                .values(upload_expires_at=func.clock_timestamp() + LEASE)
            )
        return renewed


def register_upload(engine: Engine, *, job: Job, key: str, bucket: str, region: str) -> None:
    with Session(engine) as session, session.begin():
        if (
            session.scalar(select(Generation.id).where(lease_matches(job)).with_for_update())
            is None
        ):
            raise Superseded
        session.execute(
            insert(ConversationExportObject).values(
                id=job.token,
                artifact_id=job.artifact_id,
                generation_attempt=job.attempt,
                bucket_name=bucket,
                region=region,
                s3_key=key,
                upload_expires_at=func.clock_timestamp() + LEASE,
            )
        )


def require_access(session: Session, *, job: Job) -> None:
    editable = (
        select(Ownership.id)
        .join(Organization, Organization.id == Ownership.organization_id)
        .join(OrganizationMembership, OrganizationMembership.organization_id == Organization.id)
        .where(
            Ownership.project_id == Conversation.project_id,
            Ownership.deleted_at.is_(None),
            Organization.deleted_at.is_(None),
            OrganizationMembership.user_id == job.requester,
            OrganizationMembership.deleted_at.is_(None),
            OrganizationMembership.role.in_(["admin", "manager"]),
        )
    )
    allowed = (
        select(Conversation.id)
        .join(Project, Project.id == Conversation.project_id)
        .join(User, User.id == job.requester)
        .where(
            Conversation.id == job.conversation_id,
            Conversation.current_content_id.is_not(None),
            Conversation.is_importing.is_(False),
            Conversation.conversation_type == "polis",
            Conversation.deleted_at.is_(None),
            Project.deleted_at.is_(None),
            ~User.is_deleted,
        )
    )
    if job.owner:
        allowed = allowed.where(editable.exists())
    else:
        visibility = Conversation.community_results_visibility
        allowed = allowed.where(
            or_(
                visibility.is_(None),
                visibility == "everyone",
                and_(visibility == "while_closed", Conversation.is_closed),
                editable.exists(),
            )
        )
    if (job.include_votes and not job.owner) or session.scalar(allowed) is None:
        raise AccessRevoked


def terminal_notification(
    session: Session, *, job: Job, reason: ExportFailureReasonEnum | None
) -> None:
    # A slug collision must not roll back a completed upload and cause a full re-encode.
    for _ in range(5):
        notification_id = session.scalar(
            pg_insert(Notification)
            .values(
                slug_id=token_urlsafe(6),
                user_id=job.requester,
                created_at=func.now(),
                notification_type="export_failed" if reason else "export_completed",
            )
            .on_conflict_do_nothing(index_elements=[Notification.slug_id])
            .returning(Notification.id)
        )
        if notification_id is not None:
            break
    else:
        raise RuntimeError("Could not allocate an export notification slug")
    session.execute(
        insert(NotificationExport).values(
            notification_id=notification_id,
            export_request_id=job.request_id,
            export_slug_id=job.slug,
            conversation_id=job.conversation_id,
            failure_reason=reason,
            created_at=func.now(),
        )
    )
    session.execute(
        insert(RealtimeEventOutbox).values(
            event_type="native_export_notification",
            payload={"notificationId": notification_id},
            created_at=func.now(),
        )
    )


def finish_failure(session: Session, *, job: Job, reason: ExportFailureReasonEnum) -> None:
    session.execute(
        update(Generation)
        .where(Generation.id == job.generation_id)
        .values(
            status="failed",
            failure_reason=reason,
            failed_at=func.now(),
            updated_at=func.now(),
            lease_token=None,
            lease_expires_at=None,
        )
    )
    session.execute(
        update(Artifact)
        .where(Artifact.id == job.artifact_id)
        .values(
            status="failed",
            failure_reason=reason,
            updated_at=func.now(),
        )
    )
    changed = session.scalar(
        update(Request)
        .where(Request.id == job.request_id, active_request())
        .values(
            status="failed",
            failure_reason=reason,
            failed_notified_at=func.now(),
            updated_at=func.now(),
        )
        .returning(Request.id)
    )
    if changed is not None:
        terminal_notification(session, job=job, reason=reason)


def retry_after_redaction(engine: Engine, *, job: Job) -> None:
    # A legitimate redaction invalidates the rendering, not the checkpoint.
    # Don't exhaust the processing-error budget while disclosure is changing.
    with engine.begin() as conn:
        conn.execute(
            update(Generation)
            .where(lease_matches(job))
            .values(
                status="queued",
                attempts=Generation.attempts - 1,
                lease_token=None,
                lease_expires_at=None,
                next_attempt_at=func.now() + timedelta(seconds=1),
                updated_at=func.now(),
            )
        )


def failed(
    engine: Engine,
    *,
    job: Job,
    retryable: bool,
    reason: ExportFailureReasonEnum = ExportFailureReasonEnum.processing_error,
) -> Literal["lease_lost", "exhausted", "terminal", "retry"]:
    with Session(engine) as session, session.begin():
        if (
            session.scalar(select(Generation.id).where(lease_matches(job)).with_for_update())
            is None
        ):
            return "lease_lost"
        if not retryable or job.attempt >= MAX_ATTEMPTS:
            finish_failure(session, job=job, reason=reason)
            return "exhausted" if retryable else "terminal"
        backoff = timedelta(seconds=5 * 2 ** (job.attempt - 1))
        session.execute(
            update(Generation)
            .where(Generation.id == job.generation_id)
            .values(
                status="queued",
                lease_token=None,
                lease_expires_at=None,
                next_attempt_at=func.now() + backoff,
                updated_at=func.now(),
            )
        )
        return "retry"


def publish(engine: Engine, *, job: Job, key: str, size: int, filename: str) -> None:
    with Session(engine) as session, session.begin():
        # Revoking a view locks it before scheduling pruning on the disclosure
        # row. Follow the same order: completing a generation also schedules pruning.
        if session.scalar(available_snapshot(job).with_for_update(read=True)) is None:
            raise SnapshotDeleted
        if (
            session.scalar(
                update(Generation)
                .where(lease_matches(job))
                .values(
                    status="completed",
                    lease_token=None,
                    lease_expires_at=None,
                    completed_at=func.now(),
                    updated_at=func.now(),
                )
                .returning(Generation.id)
            )
            is None
        ):
            raise Superseded
        # This object is private. The API checks access again when signing; do
        # not lock a conversation or user against participation to publish a key.
        require_access(session, job=job)
        if (
            session.scalar(disclosure_revision(job).with_for_update(read=True))
            != job.disclosure_revision
        ):
            raise DisclosureChanged
        if (
            session.scalar(
                update(ConversationExportObject)
                .where(
                    ConversationExportObject.id == job.token,
                    ConversationExportObject.s3_key == key,
                    ConversationExportObject.cleanup_requested_at.is_(None),
                    ConversationExportObject.upload_expires_at > func.clock_timestamp(),
                )
                .values(upload_finished_at=func.clock_timestamp())
                .returning(ConversationExportObject.id)
            )
            is None
        ):
            raise Superseded
        if (
            session.scalar(
                update(Request)
                .where(Request.id == job.request_id, active_request())
                .values(status="completed", completed_notified_at=func.now(), updated_at=func.now())
                .returning(Request.id)
            )
            is None
        ):
            raise Superseded
        session.execute(
            update(Artifact)
            .where(Artifact.id == job.artifact_id)
            .values(
                status="completed",
                file_name=filename,
                file_size=size,
                record_count=1,
                s3_key=key,
                updated_at=func.now(),
            )
        )
        terminal_notification(session, job=job, reason=None)


def available_snapshot(job: Job):
    view = ConversationViewSnapshot
    return select(view.id).where(
        view.id == job.snapshot_id,
        view.conversation_id == job.conversation_id,
        view.export_revoked_at.is_(None),
        or_(view.activated_at.is_not(None), view.close_replacement_generation.is_not(None)),
        view.analysis_snapshot_id.is_not(None),
    )


def disclosure_revision(job: Job):
    scope = ConversationExportDisclosure
    return select(scope.revision).where(scope.conversation_id == job.conversation_id)
