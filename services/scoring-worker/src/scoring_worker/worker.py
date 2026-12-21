"""Solidago scoring worker.

Batch architecture:
    1. ZPOPMIN batch (filter out backed-off conversations)
    2. Acquire PostgreSQL advisory locks per conversation
    3. Capture scoring inputs and persist private prepared evidence on primary
    4. Parallel Solidago via ThreadPoolExecutor (no DB during scoring)
    5. Recheck inputs, then persist scores and immutable stats snapshots

Scaling (future ECS/EKS):
    Monitor ZCARD for queue depth trend. Multiple identical workers
    share the sorted set and serialize each conversation with advisory locks.
    Reconciliation should move to a dedicated service when scaling.

Run with: uv run python -m scoring_worker.worker
"""

from __future__ import annotations

import logging
import os
import signal
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import ExitStack
from functools import lru_cache
from typing import TYPE_CHECKING

from pydantic import ValidationError
from sqlalchemy import make_url, text

from scoring_worker.closing import record_failed_live_result, refresh_pending_closing_results
from scoring_worker.config import Settings
from scoring_worker.db import (
    PublicationCallback,
    ScoredEntity,
    ScoringPublication,
    UserScoreEntry,
    acquire_conversation_locks,
    persist_scoring_batch,
    prepare_scoring_inputs,
    reconcile_unscored_conversations,
)
from scoring_worker.generated_diagnostics import configure_logging, error_summary
from scoring_worker.observations import build_participant_counts
from scoring_worker.pipeline_config import COMPARISON_RECIPE
from scoring_worker.postgres_engine import create_scoring_engine
from scoring_worker.scoring import (
    ConversationScoringOutput,
    score_comparison_observations,
    warmup,
)
from scoring_worker.telemetry import emit_performance_event
from scoring_worker.valkey_client import (
    DirtyConversation,
    create_queue_client,
    mark_dirty,
    queue_depth,
    zpopmin_batch,
)

if TYPE_CHECKING:
    import valkey as valkey_lib
    from sqlalchemy import Engine

    from scoring_worker.observations import ComparisonObservation
    from scoring_worker.prepared_inputs import PreparedConversationInputs

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
log = logging.getLogger(__name__)

_running = True
STARTUP_RETRY_INTERVAL_SECONDS = 5.0


def _handle_signal(signum: int, frame: object) -> None:
    global _running
    log.info("[Worker] Received signal %d, shutting down...", signum)
    _running = False


@lru_cache(maxsize=4)
def _score_local_observations(
    entity_ids: tuple[str, ...],
    observations: tuple[ComparisonObservation, ...],
) -> ConversationScoringOutput | None:
    return score_comparison_observations(
        entity_ids=entity_ids, observations=observations, recipe=COMPARISON_RECIPE
    )


def _score_one(
    *,
    inputs: PreparedConversationInputs,
    performance_enabled: bool = False,
    conversation_slug_id: str | None = None,
    batch_id: str | None = None,
) -> ConversationScoringOutput | None:
    """Score a single conversation (called in thread pool)."""
    started = time.perf_counter()
    outcome = "failure"
    try:
        # Only local indices enter the cache. Map personal scores to this revision's
        # response IDs after scoring, including on a cache hit.
        observations = inputs.observations
        if (
            inputs.recipe != COMPARISON_RECIPE
            or len(observations) > 50_000
            or len(inputs.entity_ids) * len(inputs.participants) > 50_000
        ):
            result = score_comparison_observations(
                entity_ids=inputs.entity_ids, observations=observations, recipe=inputs.recipe
            )
        else:
            cached = _score_local_observations(inputs.entity_ids, observations)
            result = (
                ConversationScoringOutput(
                    global_scores=cached.global_scores.copy(),
                    user_scores={i: rows.copy() for i, rows in cached.user_scores.items()},
                )
                if cached is not None
                else None
            )
        outcome = "success" if result is not None else "skip"
        return result
    finally:
        if performance_enabled:
            emit_performance_event(
                enabled=performance_enabled,
                action="compute_completed",
                outcome=outcome,
                conversation_slug_id=conversation_slug_id,
                duration_ms=(time.perf_counter() - started) * 1000,
                metadata={
                    "batchId": batch_id,
                    "inputRevision": inputs.revision,
                    "itemCount": len(inputs.entity_ids),
                    "comparisonCount": len(inputs.tasks),
                    "participantCount": len(inputs.participants),
                },
            )


def report_rejected_revisions(
    publications: dict[int, ScoringPublication],
    *,
    enabled: bool,
    batch_id: str,
    conversations: list[DirtyConversation],
    expected: dict[int, int],
) -> None:
    for item in conversations:
        cid = item.conversation_id
        publication = publications.get(cid)
        if publication is not None and publication.status in {"invalidated", "missing"}:
            emit_performance_event(
                enabled=enabled,
                action="revision_rejected",
                outcome="skip",
                conversation_slug_id=item.slug_id,
                metadata={
                    "batchId": batch_id,
                    "expectedRevision": expected.get(cid),
                    "observedRevision": publication.observed_revision,
                    "reason": publication.status,
                },
            )


def create_publication_callback(
    *,
    conversations: list[DirtyConversation],
    input_revisions: dict[int, int],
    batch_id: str,
    performance_enabled: bool,
    vk: valkey_lib.Valkey,
) -> PublicationCallback:
    items_by_id = {item.conversation_id: item for item in conversations}

    def on_publication(*, conversation_id: int, publication: ScoringPublication) -> None:
        item = items_by_id[conversation_id]
        emit_performance_event(
            enabled=performance_enabled,
            action="publication_completed",
            outcome="success" if publication.status == "published" else "skip",
            conversation_slug_id=item.slug_id,
            metadata={
                "batchId": batch_id,
                "inputRevision": input_revisions[conversation_id],
                "observedRevision": publication.observed_revision,
                "status": publication.status,
            },
        )
        if publication.needs_requeue:
            mark_dirty(vk, member=item.member, weight=item.weight)

    return on_publication


def deduplicate_batch(batch: list[DirtyConversation]) -> list[DirtyConversation]:
    """Keep one queue member per conversation, preferring its highest weight."""
    conversations: dict[int, DirtyConversation] = {}
    for item in batch:
        current = conversations.get(item.conversation_id)
        if current is None or item.weight > current.weight:
            conversations[item.conversation_id] = item
    return list(conversations.values())


def _connect_to_valkey_with_retry(settings: Settings) -> valkey_lib.Valkey | None:
    valkey_url = str(settings.valkey_url)

    while _running:
        try:
            vk = create_queue_client(valkey_url)
            vk.ping()
            log.info("[Worker] Valkey connected")
            return vk
        except Exception as error:
            log.warning(
                "[Worker] Valkey unavailable %s; retrying in %.1fs",
                error_summary(error),
                settings.valkey_retry_interval_seconds,
            )
            time.sleep(settings.valkey_retry_interval_seconds)

    return None


def _sleep_before_retry(seconds: float) -> None:
    deadline = time.monotonic() + seconds
    while _running:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(0.5, remaining))


def _create_engine_with_retry(
    *,
    connection_string: str,
    role: str,
    retry_interval_seconds: float,
) -> Engine | None:
    while _running:
        engine: Engine | None = None
        try:
            engine = create_scoring_engine(make_url(connection_string))
            with engine.connect() as connection:
                connection.execute(text("select 1"))
            log.info("[Worker] PostgreSQL %s connection verified", role)
            return engine
        except Exception as error:
            if engine is not None:
                engine.dispose()
            log.warning(
                "[Worker] PostgreSQL %s unavailable %s; retrying in %.1fs",
                role,
                error_summary(error),
                retry_interval_seconds,
            )
            _sleep_before_retry(retry_interval_seconds)
    return None


def _run_worker_once() -> None:
    settings = Settings()
    configure_logging(settings.resolved_log_level)
    emit_performance_event(
        enabled=True,
        action="logging_configured",
        outcome="info",
        metadata={
            "logLevel": settings.resolved_log_level,
            "pid": os.getpid(),
            "performanceEnabled": settings.performance_enabled,
            "maxWorkers": settings.max_workers,
            "batchSize": settings.batch_size,
            "pollSeconds": settings.poll_interval_seconds,
            "reconcileSeconds": settings.reconcile_interval_seconds,
        },
    )

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    log.info(
        "[Worker] Starting (poll: %.1fs, batch: %d, workers: %d)",
        settings.poll_interval_seconds,
        settings.batch_size,
        settings.max_workers,
    )

    # Valkey
    vk = _connect_to_valkey_with_retry(settings)
    if vk is None:
        log.info("[Worker] Shutdown complete")
        return

    with ExitStack() as resources:
        resources.callback(vk.close)
        primary_engine = _create_engine_with_retry(
            connection_string=settings.connection_string,
            role="primary",
            retry_interval_seconds=settings.valkey_retry_interval_seconds,
        )
        if primary_engine is not None:
            resources.callback(primary_engine.dispose)
            log.info("[Worker] PostgreSQL connected (pool_pre_ping=True)")
            _run_loop(settings=settings, vk=vk, primary_engine=primary_engine)
    log.info("[Worker] Shutdown complete")


def _run_loop(*, settings: Settings, vk: valkey_lib.Valkey, primary_engine: Engine) -> None:
    warmup()

    # Per-conversation backoff: conv_id -> monotonic time when retry is allowed
    backoff_until: dict[int, float] = {}

    last_reconcile = time.monotonic() - settings.reconcile_interval_seconds
    next_sample = 0.0
    backlogged = False
    log.info("[Worker] Ready")

    while _running:
        # Periodic DB reconciliation
        now = time.monotonic()
        if now >= next_sample:
            next_sample = now + 60
            try:
                depth = queue_depth(vk)
                if depth or backlogged:
                    log.info("event=scoring_backlog queue_depth=%d", depth)
                backlogged = depth > 0
            except Exception as error:
                log.warning("Scoring backlog sample failed %s", error_summary(error))
        if now - last_reconcile >= settings.reconcile_interval_seconds:
            try:
                unscored = reconcile_unscored_conversations(primary_engine)
                if unscored:
                    for conv_id, slug_id in unscored:
                        mark_dirty(
                            vk,
                            member=f"{conv_id}:{slug_id}",
                            weight=0,
                        )
                    log.info(
                        "[Worker] Reconciliation: %d conversations",
                        len(unscored),
                    )
            except Exception as error:
                log.error("[Worker] Reconciliation failed %s", error_summary(error))
            last_reconcile = now

        # Clean up old backoff entries (> 60s)
        expired = [k for k, v in backoff_until.items() if now - v > 60]
        for k in expired:
            del backoff_until[k]

        # Step 1: ZPOPMIN batch + filter backed-off conversations
        raw_batch = zpopmin_batch(vk, count=settings.batch_size)
        if not raw_batch:
            time.sleep(settings.poll_interval_seconds)
            continue

        if not _running:
            for item in raw_batch:
                mark_dirty(vk, member=item.member, weight=item.weight)
            log.info(
                "[Worker] Requeued %d unprocessed conversation(s) "
                "reason=shutdown_before_processing",
                len(raw_batch),
            )
            break

        to_process: list[DirtyConversation] = []
        for item in raw_batch:
            retry_after = backoff_until.get(item.conversation_id)
            if retry_after is not None and now < retry_after:
                # Still in backoff -- re-add to dirty, skip
                mark_dirty(vk, member=item.member, weight=item.weight)
            else:
                to_process.append(item)

        deduplicated = deduplicate_batch(to_process)
        if len(deduplicated) < len(to_process):
            log.info(
                "[Worker] Coalesced %d duplicate queue member(s)",
                len(to_process) - len(deduplicated),
            )
        to_process = deduplicated

        if not to_process:
            time.sleep(settings.poll_interval_seconds)
            continue

        conv_ids = [item.conversation_id for item in to_process]
        (
            locked_conversation_ids,
            processing_connection,
            release_conversation_locks,
        ) = acquire_conversation_locks(
            primary_engine,
            conversation_ids=conv_ids,
        )
        try:
            unlocked_items = [
                item for item in to_process if item.conversation_id not in locked_conversation_ids
            ]
            for item in unlocked_items:
                mark_dirty(vk, member=item.member, weight=item.weight)
            to_process = [
                item for item in to_process if item.conversation_id in locked_conversation_ids
            ]
            if not to_process:
                release_conversation_locks()
                time.sleep(settings.poll_interval_seconds)
                continue

            conv_ids = [item.conversation_id for item in to_process]
            batch_started = time.perf_counter()
            batch_id = str(uuid.uuid4())
            batch_slugs = ", ".join(item.slug_id for item in to_process)
            log.info(
                "[Worker] Processing %d conversation(s): %s",
                len(to_process),
                batch_slugs,
            )
        except Exception:
            release_conversation_locks()
            raise

        try:
            # Step 2: Capture one MVCC snapshot, release it and persist private
            # prepared evidence without taking lifecycle/config write locks.
            refresh_pending_closing_results(processing_connection, conversation_ids=conv_ids)
            inputs = prepare_scoring_inputs(
                processing_connection,
                conversation_ids=conv_ids,
            )
            to_process = [item for item in to_process if item.conversation_id in inputs]
            if not to_process:
                continue
            scoring_input_revisions = {cid: prepared.revision for cid, prepared in inputs.items()}
            input_fetch_ms = (time.perf_counter() - batch_started) * 1000

            # Separate: conversations with enough data vs those to clear
            to_score: list[DirtyConversation] = []
            to_clear: set[int] = set()
            for item in to_process:
                cid = item.conversation_id
                items = inputs[cid].entity_ids
                comps = inputs[cid].tasks
                if len(items) < 2 or not comps:
                    to_clear.add(cid)
                    log.info(
                        "[Worker] %s: %d items, %d comparisons -> clear",
                        item.slug_id,
                        len(items),
                        len(comps),
                    )
                else:
                    to_score.append(item)

            # Step 3: Parallel Solidago (ThreadPoolExecutor)
            scoring_results: dict[int, tuple[list[ScoredEntity], dict[str, int]]] = {}
            all_user_score_entries: list[UserScoreEntry] = []
            failed_items: list[DirtyConversation] = []

            scoring_started = time.perf_counter()
            if to_score:
                with ThreadPoolExecutor(max_workers=settings.max_workers) as pool:
                    future_to_item = {
                        pool.submit(
                            _score_one,
                            inputs=inputs[item.conversation_id],
                            performance_enabled=settings.performance_enabled,
                            conversation_slug_id=item.slug_id,
                            batch_id=batch_id,
                        ): item
                        for item in to_score
                    }

                    for future in as_completed(future_to_item):
                        item = future_to_item[future]
                        try:
                            output = future.result()
                            if output is not None:
                                pc = build_participant_counts(
                                    inputs[item.conversation_id].observations
                                )
                                scored = [
                                    ScoredEntity(
                                        entity_slug_id=r.entity_id,
                                        score=r.score,
                                        display_score=r.display_score,
                                        uncertainty_left=r.uncertainty_left,
                                        uncertainty_right=r.uncertainty_right,
                                        participant_count=pc.get(r.entity_id, 0),
                                    )
                                    for r in output.global_scores
                                ]
                                scoring_results[item.conversation_id] = (scored, pc)
                                log.info(
                                    "[Worker] %s: scored %d entities, %d users",
                                    item.slug_id,
                                    len(output.global_scores),
                                    len(output.user_scores),
                                )

                                # Map per-user scores to DB entries
                                participants = inputs[item.conversation_id].participants
                                for user_idx, user_results in output.user_scores.items():
                                    result_id = participants[user_idx].response_id
                                    for r in user_results:
                                        all_user_score_entries.append(
                                            UserScoreEntry(
                                                comparison_response_id=result_id,
                                                entity_slug_id=r.entity_id,
                                                score=r.score,
                                                display_score=r.display_score,
                                                uncertainty_left=r.uncertainty_left,
                                                uncertainty_right=r.uncertainty_right,
                                            )
                                        )
                            else:
                                to_clear.add(item.conversation_id)
                        except Exception as error:
                            if isinstance(
                                error, (ValueError, ArithmeticError)
                            ) and record_failed_live_result(
                                processing_connection,
                                conversation_id=item.conversation_id,
                                revision=inputs[item.conversation_id].revision,
                            ):
                                log.warning(
                                    "[Worker] Live scoring failure recorded conversation_id=%d %s",
                                    item.conversation_id,
                                    error_summary(error),
                                )
                                continue
                            log.error(
                                "[Worker] Solidago failed conversation_id=%d "
                                "backoff_seconds=%.1f %s",
                                item.conversation_id,
                                settings.backoff_seconds,
                                error_summary(error),
                            )
                            failed_items.append(item)

            log.info(
                "[Worker] %s: scoring and result preparation finished in %.3fs "
                "(%d scored, %d failed, %d to clear)",
                batch_slugs,
                time.perf_counter() - scoring_started,
                len(scoring_results),
                len(failed_items),
                len(to_clear),
            )

            # Step 4: Final revision locking and atomic publication
            publication_started = time.perf_counter()
            publications = persist_scoring_batch(
                processing_connection,
                inputs=inputs,
                scoring_results=scoring_results,
                user_scores=all_user_score_entries,
                conversation_ids_to_clear=list(to_clear),
                on_publication=create_publication_callback(
                    conversations=to_process,
                    input_revisions=scoring_input_revisions,
                    batch_id=batch_id,
                    performance_enabled=settings.performance_enabled,
                    vk=vk,
                ),
            )
            publication_finished = time.perf_counter()
            published_count = sum(p.status == "published" for p in publications.values())
            report_rejected_revisions(
                publications,
                enabled=settings.performance_enabled,
                batch_id=batch_id,
                conversations=to_process,
                expected=scoring_input_revisions,
            )
            emit_performance_event(
                enabled=settings.performance_enabled,
                action="batch_completed",
                outcome="success" if published_count else "skip",
                duration_ms=(publication_finished - batch_started) * 1000,
                metadata={
                    "batchId": batch_id,
                    "conversations": ",".join(item.slug_id for item in to_process),
                    "inputFetchMs": input_fetch_ms,
                    "computeAndPrepareMs": (publication_started - scoring_started) * 1000,
                    "publicationMs": (publication_finished - publication_started) * 1000,
                    "failedConversations": len(failed_items),
                    "publishedConversations": published_count,
                    "invalidatedConversations": sum(
                        p.status == "invalidated" for p in publications.values()
                    ),
                },
            )
            log.info(
                "[Worker] %s: publication attempt completed in %.3fs "
                "(published=%d/%d, processing elapsed through publication=%.3fs)",
                batch_slugs,
                publication_finished - publication_started,
                published_count,
                len(publications),
                publication_finished - batch_started,
            )

            # Handle failures: re-add with backoff
            for item in failed_items:
                backoff_until[item.conversation_id] = time.monotonic() + settings.backoff_seconds
                mark_dirty(vk, member=item.member, weight=item.weight)

        except Exception as error:
            # Entire batch failed (likely DB connection issue)
            # PostgreSQL exception details can contain private input rows even
            # when SQLAlchemy hides bind parameters. Keep the diagnostic content-free.
            log.error("[Worker] Batch failed, re-adding all %s", error_summary(error))
            for item in to_process:
                mark_dirty(vk, member=item.member, weight=item.weight)
            time.sleep(5)
        finally:
            release_conversation_locks()


def main() -> None:
    configure_logging()
    while _running:
        try:
            _run_worker_once()
            return
        except ValidationError:
            log.error("[Worker] Invalid configuration errorType=ValidationError")
            raise SystemExit(1) from None
        except Exception as error:
            log.error(
                "[Worker] Worker crashed; restarting in %.1fs %s",
                STARTUP_RETRY_INTERVAL_SECONDS,
                error_summary(error),
            )
            _sleep_before_retry(STARTUP_RETRY_INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
