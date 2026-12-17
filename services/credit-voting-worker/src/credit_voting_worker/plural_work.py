"""Compute private aggregate publications. Only approved batches enter this queue."""

from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import asdict, dataclass
from datetime import timedelta
from itertools import batched
from typing import TYPE_CHECKING
from uuid import uuid4

from agora_analysis_worker_shared.generated_models import PolisConversationConfig
from agora_analysis_worker_shared.logging_utils import log_worker_error_summary
from sqlalchemy import func, insert, literal, select, update
from sqlalchemy.exc import DataError, IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, aliased

from credit_voting_worker.closing_survey import frozen_survey_matches
from credit_voting_worker.generated_models import (
    AnalysisInputMode,
    Conversation,
    ConversationAnalysisClose,
    ConversationLink,
    ConversationType,
    PrioritizationRankingChoice,
    PrioritizationRankingSource,
    QvPluralBatch,
    QvPluralMappingInput,
    QvPluralResult,
    QvPluralResultItem,
)
from credit_voting_worker.plural_activity_survey import SelectedActivityQuestion
from credit_voting_worker.plural_config import (
    active_capture,
    current_configuration,
    lock_conversation,
)
from credit_voting_worker.plural_sources import (
    MappingSelection,
    MappingSource,
    ProjectQuestion,
    RankingSource,
    preferred_mapping_candidates,
    resolve_sources,
)
from credit_voting_worker.plural_tally import (
    Group,
    PluralTally,
    SnapshotMemberships,
    calculate_plural_tallies,
)
from credit_voting_worker.work import InvalidInputError, retry_delay_seconds

if TYPE_CHECKING:
    from collections.abc import Callable
    from uuid import UUID

    from sqlalchemy import Engine

    from credit_voting_worker.plural_sources import OmittedSource, SourceProvenance


@dataclass(frozen=True)
class _Result:
    option_id: UUID
    versions: list[SourceProvenance | OmittedSource]
    tally: PluralTally


def _source(row: PrioritizationRankingSource) -> RankingSource:
    if row.activity_question_id is not None and row.semantic_version is not None:
        return SelectedActivityQuestion(row.activity_question_id, row.semantic_version)
    if row.project_id is not None:
        if row.mapping_conversation_id is not None:
            return MappingSource(row.project_id, row.mapping_conversation_id)
        if row.project_question_id is not None and row.semantic_version is not None:
            return ProjectQuestion(row.project_id, row.project_question_id, row.semantic_version)
    raise InvalidInputError("Invalid Plural Voting source")


def _calculate(
    *, session: Session, batch: QvPluralBatch, project_id: int, should_stop: Callable[[], bool]
) -> list[_Result]:
    choice = PrioritizationRankingChoice
    requested = select(choice.option_id).where(
        choice.conversation_id == batch.conversation_id, choice.revision == batch.config_revision
    )
    existing = select(QvPluralResult.id).where(
        QvPluralResult.option_id == choice.option_id, QvPluralResult.batch_id == batch.id
    )
    requested = requested.where(~existing.exists())
    if batch.input_mode == AnalysisInputMode.closing:
        frozen = select(QvPluralResult.id).where(
            QvPluralResult.option_id == choice.option_id,
            QvPluralResult.snapshot_id == batch.snapshot_id,
            QvPluralResult.input_mode == AnalysisInputMode.closing,
        )
        requested = requested.where(~frozen.exists())
    pending = session.scalars(requested.order_by(choice.position)).all()
    if not pending:
        return []
    sources: dict[UUID, list[RankingSource]] = defaultdict(list)
    for row in session.scalars(
        select(PrioritizationRankingSource)
        .where(PrioritizationRankingSource.option_id.in_(pending))
        .order_by(PrioritizationRankingSource.option_id, PrioritizationRankingSource.position)
    ):
        sources[row.option_id].append(_source(row))
    pins = {
        row.mapping_conversation_id: MappingSelection(row.view_snapshot_id, row.candidate_id)
        for row in session.scalars(
            select(QvPluralMappingInput).where(QvPluralMappingInput.batch_id == batch.id)
        )
        if row.candidate_id is not None
    }
    selected_sources = {s for selected in sources.values() for s in selected}
    closing = batch.input_mode == AnalysisInputMode.closing
    resolved_sources = resolve_sources(
        session=session,
        snapshot_id=batch.snapshot_id,
        project_id=project_id,
        selected={s for s in selected_sources if not closing or isinstance(s, MappingSource)},
        pins=pins,
    )
    if closing:
        resolved_sources.update(
            frozen_survey_matches(
                session,
                snapshot_id=batch.snapshot_id,
                conversation_id=batch.conversation_id,
                project_id=project_id,
                selected=selected_sources,
            )
        )
    option_versions: list[list[SourceProvenance | OmittedSource]] = []
    membership_sets: list[SnapshotMemberships] = []
    for option in pending:
        if should_stop():
            raise InterruptedError("Plural Voting calculation stopped")
        selected = sources[option]
        if not selected:
            raise InvalidInputError("Missing sources for Plural Voting option")
        matches: dict[int, set[Group]] = defaultdict(set)
        versions: list[SourceProvenance | OmittedSource] = []
        omitted: set[int] = set()
        for i, source in enumerate(selected):
            resolved = resolved_sources.get(source)
            if resolved is None:
                omitted.add(i)
                versions.append({"kind": "omitted", "position": i})
                continue
            versions.append(resolved.version)
            for ballot, group_id in resolved.by_ballot.items():
                matches[ballot].add((i, group_id))
        memberships = SnapshotMemberships(
            batch.snapshot_id,
            len(selected),
            {i: frozenset(groups) for i, groups in matches.items()},
            frozenset(omitted),
        )
        option_versions.append(versions)
        membership_sets.append(memberships)
    tallies = calculate_plural_tallies(
        session=session,
        snapshot_id=batch.snapshot_id,
        options=membership_sets,
        should_stop=should_stop,
    )
    return [
        _Result(option, versions, tally)
        for option, versions, tally in zip(pending, option_versions, tallies, strict=True)
    ]


def _persist(session: Session, batch: QvPluralBatch, results: list[_Result]) -> None:
    if not results:
        return
    result_ids = dict(
        session.execute(
            insert(QvPluralResult).returning(QvPluralResult.option_id, QvPluralResult.id),
            [
                dict(
                    batch_id=batch.id,
                    option_id=result.option_id,
                    snapshot_id=batch.snapshot_id,
                    input_mode=batch.input_mode,
                    coverage=asdict(result.tally.coverage),
                    source_versions=result.versions,
                )
                for result in results
            ],
        )
        .tuples()
        .all()
    )
    rows = (
        dict(
            result_id=result_ids[result.option_id],
            snapshot_id=batch.snapshot_id,
            item_slug_id=slug,
            support_hundredths=int(score.support * 100),
            opposition_hundredths=int(score.opposition * 100),
            net_hundredths=int(score.net * 100),
        )
        for result in results
        for slug, score in result.tally.scores.items()
    )
    for chunk in batched(rows, 1000, strict=False):
        session.execute(insert(QvPluralResultItem), list(chunk))


def _current(session: Session, batch: QvPluralBatch, conversation: Conversation | None) -> bool:
    config = current_configuration(session, batch.conversation_id)
    return (
        conversation is not None
        and config is not None
        and config.enabled
        and config.revision == batch.config_revision
        and active_capture(session, conversation, batch.input_mode)
        == (batch.close_id, batch.snapshot_id)
        and session.scalar(
            select(func.max(QvPluralBatch.id)).where(
                QvPluralBatch.close_id == batch.close_id,
                QvPluralBatch.input_mode == batch.input_mode,
            )
        )
        == batch.id
    )


def _mappings_still_available(
    session: Session, target: Conversation, results: list[_Result]
) -> bool:
    ids: set[int] = set()
    survey_owners: set[int] = set()
    for result in results:
        for version in result.versions:
            if version["kind"] == "mapping":
                ids.add(version["conversationId"])
            elif version["kind"] == "activity_question" and version["conversationId"] != target.id:
                survey_owners.add(version["conversationId"])
    if survey_owners:
        linked_id = session.scalar(
            select(ConversationLink.source_conversation_id)
            .where(ConversationLink.target_conversation_id == target.id)
            .with_for_update(read=True)
        )
        if survey_owners != {linked_id}:
            return False
        ids.update(survey_owners)
    if not ids:
        return True
    active = session.scalars(
        select(Conversation.id)
        .where(
            Conversation.id.in_(ids),
            Conversation.project_id == target.project_id,
            Conversation.conversation_type == ConversationType.polis,
            Conversation.deleted_at.is_(None),
            Conversation.current_content_id.is_not(None),
            Conversation.is_importing.is_(False),
        )
        .order_by(Conversation.id)
        .with_for_update(read=True)
    )
    return set(active) == ids


def _refresh_saved_preferences(session: Session) -> bool:
    """Recheck only the latest approved Live batch on its original ballot and Mapping views."""
    pin, batch, config = QvPluralMappingInput, QvPluralBatch, PolisConversationConfig
    close = ConversationAnalysisClose
    serving_live = (
        close.selected_input_mode == AnalysisInputMode.live,
        close.served_input_mode == AnalysisInputMode.live,
    )
    newer = aliased(batch)
    newer_live = select(newer.id).where(
        newer.close_id == batch.close_id, newer.input_mode == batch.input_mode, newer.id > batch.id
    )
    job = session.scalar(
        select(batch)
        .join(close, close.id == batch.close_id)
        .join(pin, pin.batch_id == batch.id)
        .join(Conversation, Conversation.id == pin.mapping_conversation_id)
        .join(config, config.id == Conversation.polis_config_id)
        .where(
            batch.input_mode == AnalysisInputMode.live,
            batch.status == "ready",
            *serving_live,
            config.facilitator_preference_revision > pin.checked_preference_revision,
            ~newer_live.exists(),
        )
        .order_by(batch.id)
        .limit(1)
    )
    if job is None:
        return False
    target = lock_conversation(session, job.conversation_id)
    # Mode can change between discovery and the target lock. Leave the revision
    # pending until this Live publication can actually be refreshed.
    if session.scalar(select(close.id).where(close.id == job.close_id, *serving_live)) is None:
        return True
    rows = (
        session.execute(
            select(pin, config.facilitator_preference_revision)
            .join(Conversation, Conversation.id == pin.mapping_conversation_id)
            .join(config, config.id == Conversation.polis_config_id)
            .where(pin.batch_id == job.id)
            .order_by(pin.mapping_conversation_id)
            .with_for_update(of=pin)
        )
        .tuples()
        .all()
    )
    views = {
        p.mapping_conversation_id: p.view_snapshot_id
        for p, revision in rows
        if revision > p.checked_preference_revision
    }
    for p, revision in rows:
        p.checked_preference_revision = revision
    if not views or target is None or not _current(session, job, target):
        return True
    candidates = preferred_mapping_candidates(
        session=session, project_id=target.project_id, views=views
    )
    changed = {
        p.mapping_conversation_id
        for p, _ in rows
        if p.mapping_conversation_id in views
        and p.candidate_id != candidates.get(p.mapping_conversation_id)
    }
    if not changed:
        return True
    new_batch = session.scalars(
        insert(batch)
        .values(
            conversation_id=target.id,
            config_revision=job.config_revision,
            close_id=job.close_id,
            snapshot_id=job.snapshot_id,
            input_mode=AnalysisInputMode.live,
            request_id=uuid4(),
        )
        .returning(batch.id)
    ).one()
    session.execute(
        insert(pin),
        [
            dict(
                batch_id=new_batch,
                mapping_conversation_id=p.mapping_conversation_id,
                view_snapshot_id=p.view_snapshot_id,
                checked_preference_revision=revision,
                candidate_id=candidates.get(p.mapping_conversation_id)
                if p.mapping_conversation_id in changed
                else p.candidate_id,
            )
            for p, revision in rows
        ],
    )
    # One publication covers all configured options. Carry forward unaffected aggregate
    # scores; only options using a changed opinion-group source need a new tally.
    result, item = QvPluralResult, QvPluralResultItem
    previous = aliased(result)
    affected = (
        select(PrioritizationRankingSource.option_id)
        .where(
            PrioritizationRankingSource.option_id == previous.option_id,
            PrioritizationRankingSource.mapping_conversation_id.in_(changed),
        )
        .exists()
    )
    session.execute(
        insert(result).from_select(
            [
                result.batch_id,
                result.option_id,
                result.snapshot_id,
                result.input_mode,
                result.coverage,
                result.source_versions,
            ],
            select(
                literal(new_batch),
                previous.option_id,
                previous.snapshot_id,
                previous.input_mode,
                previous.coverage,
                previous.source_versions,
            ).where(previous.batch_id == job.id, ~affected),
        )
    )
    session.execute(
        insert(item).from_select(
            [
                item.result_id,
                item.snapshot_id,
                item.item_slug_id,
                item.support_hundredths,
                item.opposition_hundredths,
                item.net_hundredths,
            ],
            select(
                result.id,
                item.snapshot_id,
                item.item_slug_id,
                item.support_hundredths,
                item.opposition_hundredths,
                item.net_hundredths,
            )
            .select_from(result)
            .join(
                previous, (previous.option_id == result.option_id) & (previous.batch_id == job.id)
            )
            .join(item, item.result_id == previous.id)
            .where(result.batch_id == new_batch),
        )
    )
    return True


def process_next_plural_batch(
    *, engine: Engine, should_stop: Callable[[], bool], lease_seconds: int
) -> bool:
    # attempt_count fences a reclaimed request; next_attempt_at doubles as its
    # lease deadline. Keep the claim transaction out of the expensive tally.
    with Session(engine) as session, session.begin():
        job = session.scalar(
            select(QvPluralBatch)
            .where(
                QvPluralBatch.status == "queued",
                QvPluralBatch.next_attempt_at <= func.clock_timestamp(),
            )
            .order_by(QvPluralBatch.next_attempt_at, QvPluralBatch.id)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if job is None:
            return _refresh_saved_preferences(session)
        job_id, conversation_id, attempt = job.id, job.conversation_id, job.attempt_count + 1
        session.execute(
            update(QvPluralBatch)
            .where(QvPluralBatch.id == job_id)
            .values(
                attempt_count=attempt,
                next_attempt_at=func.clock_timestamp() + timedelta(seconds=lease_seconds),
            )
        )
    claim_conditions = (
        QvPluralBatch.id == job_id,
        QvPluralBatch.attempt_count == attempt,
        QvPluralBatch.status == "queued",
    )
    claimed = select(QvPluralBatch).where(*claim_conditions)
    change_claim = update(QvPluralBatch).where(*claim_conditions)
    try:
        with (
            engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection,
            Session(connection) as reader,
            reader.begin(),
        ):
            # Another worker skips this row even if a large tally outlasts
            # its lease. Config edits and new batches use different rows.
            batch = reader.scalar(claimed.with_for_update(key_share=True))
            if batch is None:
                return True
            conversation = reader.get(Conversation, conversation_id)
            project_id = conversation.project_id if conversation is not None else None
            results = (
                _calculate(
                    session=reader, batch=batch, project_id=project_id, should_stop=should_stop
                )
                if project_id is not None and _current(reader, batch, conversation)
                else None
            )
            # Keep ownership between releasing the snapshot and publishing
            # under the fresh conversation lock, even after a long tally.
            reader.execute(
                change_claim.values(
                    next_attempt_at=func.clock_timestamp() + timedelta(seconds=lease_seconds)
                )
            )
        if should_stop():
            raise InterruptedError("Plural Voting calculation stopped")
        with Session(engine) as writer, writer.begin():
            target = lock_conversation(writer, conversation_id)
            batch = writer.scalar(claimed.with_for_update())
            if batch is None:
                return True
            if (
                results is None
                or target is None
                or target.project_id != project_id
                or not _current(writer, batch, target)
            ):
                batch.status = "superseded"
            elif not _mappings_still_available(writer, target, results):
                # The batch is current, but one source moved during the tally.
                # Re-read it on the writer and calculate without that Mapping.
                writer.execute(change_claim.values(next_attempt_at=func.clock_timestamp()))
            else:
                _persist(writer, batch, results)
                batch.status = "ready"
    except InterruptedError:
        with Session(engine) as writer, writer.begin():
            writer.execute(change_claim.values(next_attempt_at=func.clock_timestamp()))
        raise
    except (InvalidInputError, SQLAlchemyError) as error:
        log_worker_error_summary(
            logger=logging.getLogger(__name__), message="Plural Voting batch deferred", error=error
        )
        with Session(engine) as writer, writer.begin():
            if isinstance(error, (InvalidInputError, DataError, IntegrityError)):
                writer.execute(change_claim.values(status="failed"))
            else:
                writer.execute(
                    change_claim.values(
                        next_attempt_at=func.clock_timestamp()
                        + timedelta(seconds=retry_delay_seconds(attempt))
                    )
                )
    return True
