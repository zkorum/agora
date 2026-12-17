from __future__ import annotations

import logging
import signal
import time
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import ExitStack
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any
from urllib.parse import unquote, urlparse

from pydantic import TypeAdapter, ValidationError
from valkey import Valkey

from import_worker.config import Settings
from import_worker.database import create_primary_engine, create_session_factory
from import_worker.generated_diagnostics import FailureStreak, configure_logging, error_summary
from import_worker.generated_import_contracts import FailureReason
from import_worker.google_language_detection import initialize_google_language_detection_service
from import_worker.importer import (
    ImportIdentity,
    ImportProcessResult,
    cleanup_stale_imports,
    complete_ready_imports,
    heartbeat_imports,
    mark_import_failed,
    process_import_request,
)
from import_worker.queue import (
    IMPORT_BUFFER_KEY,
    ImportNotificationEvent,
    ImportValkeyClient,
    extract_minimal_import_request,
    pop_import_requests,
    push_import_event,
)

if TYPE_CHECKING:
    from sqlalchemy.engine import Engine
    from sqlalchemy.orm import Session, sessionmaker

    from import_worker.importer import (
        AnalysisQueueSchedule,
        ContentTranslationQueueSchedule,
    )
    from import_worker.language_detection import GoogleLanguageDetector
    from import_worker.queue import ImportRequest, InvalidImportItem

ANALYSIS_DIRTY_KEY = "analysis:dirty"
CONTENT_TRANSLATION_DIRTY_KEY = "content-translation:dirty"
CONTENT_TRANSLATION_EAGER_VISIBLE_PRIORITY = 1
CONTENT_TRANSLATION_PRIORITY_SCORE_OFFSET = 10_000_000_000_000
STARTUP_RETRY_INTERVAL_SECONDS = 5.0

logging.basicConfig(
    level=logging.INFO,
    format="[%(asctime)s] %(levelname)s %(name)s: %(message)s",
)
LOGGER = logging.getLogger(__name__)
type LpopResult = str | list[str] | None
LPOP_RESULT: TypeAdapter[LpopResult] = TypeAdapter(LpopResult)
INT_RESULT = TypeAdapter(int)
_running = True


class SyncValkeyClient:
    def __init__(self, client: Any) -> None:
        self._client = client

    def lpop(self, name: str, count: int | None = None) -> str | list[str] | None:
        return LPOP_RESULT.validate_python(self._client.lpop(name, count=count))

    def llen(self, name: str) -> int:
        return INT_RESULT.validate_python(self._client.llen(name))

    def rpush(self, name: str, *values: str) -> int:
        return INT_RESULT.validate_python(self._client.rpush(name, *values))

    def zadd(self, name: str, mapping: dict[str, int], nx: bool = False) -> int:
        return INT_RESULT.validate_python(self._client.zadd(name, mapping, nx=nx))

    def close(self) -> None:
        self._client.close()


type ProcessedImport = ImportProcessResult | ImportNotificationEvent | None


@dataclass(frozen=True)
class ConnectedImportQueue:
    client: ImportValkeyClient
    queue_depth: int


def _create_valkey_client(url: str) -> ImportValkeyClient:
    parsed_url = urlparse(url)
    use_tls = parsed_url.scheme in {"valkeys", "rediss"}
    host = parsed_url.hostname or "localhost"
    port = parsed_url.port or 6379
    username = unquote(parsed_url.username) if parsed_url.username is not None else None
    password = unquote(parsed_url.password) if parsed_url.password is not None else None
    return SyncValkeyClient(
        Valkey(
            host=host,
            port=port,
            username=username,
            password=password,
            ssl=use_tls,
            decode_responses=True,
        ),
    )


def _sleep_before_retry(seconds: float) -> None:
    deadline = time.monotonic() + seconds
    while _running:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(0.5, remaining))


def _create_primary_engine_with_retry(*, connection_string: str) -> Engine | None:
    while _running:
        try:
            return create_primary_engine(connection_string)
        except Exception as error:
            LOGGER.warning(
                "Import worker PostgreSQL unavailable %s; retrying in %.1fs",
                error_summary(error),
                STARTUP_RETRY_INTERVAL_SECONDS,
            )
            _sleep_before_retry(STARTUP_RETRY_INTERVAL_SECONDS)
    return None


def _connect_to_valkey_with_retry(*, url: str) -> ConnectedImportQueue | None:
    while _running:
        vk: ImportValkeyClient | None = None
        try:
            vk = _create_valkey_client(url)
            queue_depth = vk.llen(IMPORT_BUFFER_KEY)
            return ConnectedImportQueue(client=vk, queue_depth=queue_depth)
        except Exception as error:
            if vk is not None:
                try:
                    vk.close()
                except Exception as close_error:
                    LOGGER.warning(
                        "Failed to close unavailable import Valkey client %s",
                        error_summary(close_error),
                    )
            LOGGER.warning(
                "Import worker Valkey unavailable %s; retrying in %.1fs",
                error_summary(error),
                STARTUP_RETRY_INTERVAL_SECONDS,
            )
            _sleep_before_retry(STARTUP_RETRY_INTERVAL_SECONDS)
    return None


def _schedule_analysis(
    vk: ImportValkeyClient,
    *,
    schedule: AnalysisQueueSchedule | None,
) -> None:
    if schedule is None:
        return
    LOGGER.info(
        "Queueing imported conversation for math work conversationId=%s "
        "conversationSlugId=%s enqueuedAtMs=%s",
        schedule.conversation_id,
        schedule.conversation_slug_id,
        schedule.enqueued_at_ms,
    )
    vk.zadd(
        ANALYSIS_DIRTY_KEY,
        {str(schedule.conversation_id): schedule.enqueued_at_ms},
        nx=True,
    )


def _schedule_content_translation(
    vk: ImportValkeyClient,
    *,
    schedule: ContentTranslationQueueSchedule | None,
) -> None:
    if schedule is None:
        return
    score = (
        CONTENT_TRANSLATION_EAGER_VISIBLE_PRIORITY * CONTENT_TRANSLATION_PRIORITY_SCORE_OFFSET
        + schedule.enqueued_at_ms
    )
    LOGGER.info(
        "Queueing imported content translation work count=%s enqueuedAtMs=%s",
        len(schedule.work_ids),
        schedule.enqueued_at_ms,
    )
    vk.zadd(
        CONTENT_TRANSLATION_DIRTY_KEY,
        {str(work_id): score for work_id in schedule.work_ids},
    )


def _handle_processed_import(vk: ImportValkeyClient, *, processed: ProcessedImport) -> None:
    if isinstance(processed, ImportProcessResult):
        _schedule_analysis(
            vk,
            schedule=processed.analysis_schedule,
        )
        _schedule_content_translation(
            vk,
            schedule=processed.content_translation_schedule,
        )
        if processed.notification is not None:
            push_import_event(vk, event=processed.notification)
    elif processed is not None:
        push_import_event(vk, event=processed)


def _process_request(
    *,
    session_factory: sessionmaker[Session],
    request: ImportRequest,
    google_detector: GoogleLanguageDetector | None,
    polis_fetch_timeout_seconds: float,
) -> ProcessedImport:
    with session_factory() as session:
        try:
            LOGGER.debug("Processing %s import", request.type)
            result = process_import_request(
                session,
                request=request,
                google_detector=google_detector,
                polis_fetch_timeout_seconds=polis_fetch_timeout_seconds,
            )
            if result is None:
                LOGGER.info("Skipped inactive import")
            else:
                LOGGER.info("Published %s import", request.type)
            return result
        except Exception as error:
            LOGGER.error("Import failed %s", error_summary(error))
            session.rollback()
            failure_event = mark_import_failed(
                session,
                import_slug_id=request.import_slug_id,
                user_id=request.actor_user_id,
                failure_reason=FailureReason.processing_error,
            )
            return failure_event


def _handle_invalid_item(
    *,
    session_factory: sessionmaker[Session],
    invalid_item: InvalidImportItem,
) -> ImportNotificationEvent | None:
    minimal = extract_minimal_import_request(invalid_item.parsed_json)
    if minimal is None:
        LOGGER.warning("Cannot extract importSlugId/userId from invalid item")
        return None
    LOGGER.warning("Marking malformed import item failed")
    with session_factory() as session:
        return mark_import_failed(
            session,
            import_slug_id=minimal.import_slug_id,
            user_id=minimal.user_id,
            failure_reason=FailureReason.invalid_data_format,
        )


def _cleanup_stale(
    *,
    session_factory: sessionmaker[Session],
    stale_threshold_ms: int,
    active_imports: frozenset[ImportIdentity],
) -> list[ImportNotificationEvent]:
    with session_factory() as session:
        heartbeat_imports(session, imports=active_imports)
        events = cleanup_stale_imports(
            session,
            stale_threshold_ms=stale_threshold_ms,
        )
        if events:
            LOGGER.info("Cleaned up %s stale imports", len(events))
        return events


def _push_stale_cleanup_events(
    *,
    vk: ImportValkeyClient,
    session_factory: sessionmaker[Session],
    stale_threshold_ms: int,
    active_imports: frozenset[ImportIdentity],
) -> None:
    for event in _cleanup_stale(
        session_factory=session_factory,
        stale_threshold_ms=stale_threshold_ms,
        active_imports=active_imports,
    ):
        push_import_event(vk, event=event)


def _push_ready_import_events(
    *,
    vk: ImportValkeyClient,
    session_factory: sessionmaker[Session],
) -> None:
    with session_factory() as session:
        for event in complete_ready_imports(session):
            push_import_event(vk, event=event)


def _create_google_language_detector(settings: Settings) -> GoogleLanguageDetector | None:
    if settings.google_application_credentials_path is None:
        LOGGER.info("Import worker Google language detection is not configured")
        return None
    return initialize_google_language_detection_service(
        google_application_credentials_path=settings.google_application_credentials_path,
        google_cloud_project_id=settings.google_cloud_project_id,
        google_cloud_translation_location=settings.google_cloud_translation_location,
        google_cloud_translation_endpoint=settings.google_cloud_translation_endpoint,
        google_cloud_translation_timeout_seconds=settings.google_cloud_translation_timeout_seconds,
    )


def run_worker(settings: Settings) -> None:
    LOGGER.info(
        "Starting import worker (flush_interval_ms=%s, max_batch_size=%s, "
        "max_concurrency=%s, polis_fetch_timeout_seconds=%s)",
        settings.flush_interval_ms,
        settings.max_batch_size,
        settings.max_concurrency,
        settings.polis_fetch_timeout_seconds,
    )

    def request_stop(signum: int, frame: object) -> None:
        del frame
        global _running
        LOGGER.info("Signal %s received, stopping import worker", signum)
        _running = False

    signal.signal(signal.SIGTERM, request_stop)
    signal.signal(signal.SIGINT, request_stop)

    engine = _create_primary_engine_with_retry(
        connection_string=settings.connection_string,
    )
    if engine is None:
        LOGGER.info("Import worker shutdown before PostgreSQL became available")
        return

    with ExitStack() as resources:
        resources.callback(engine.dispose)
        LOGGER.info("Import worker PostgreSQL connection verified")
        session_factory = create_session_factory(engine)
        google_detector = _create_google_language_detector(settings)
        connected_queue = _connect_to_valkey_with_retry(url=str(settings.valkey_url))
        if connected_queue is None:
            LOGGER.info("Import worker shutdown before Valkey became available")
            return

        resources.callback(connected_queue.client.close)
        LOGGER.info("Import worker Valkey connected (queue_depth=%s)", connected_queue.queue_depth)
        _run_loop(
            settings=settings,
            session_factory=session_factory,
            google_detector=google_detector,
            vk=connected_queue.client,
        )


def _run_loop(
    *,
    settings: Settings,
    session_factory: sessionmaker[Session],
    google_detector: GoogleLanguageDetector | None,
    vk: ImportValkeyClient,
) -> None:
    cleanup_interval_seconds = (
        settings.stale_cleanup_every_n_flushes * settings.flush_interval_ms / 1000
    )
    started = time.monotonic()
    last_cleanup = started - cleanup_interval_seconds
    next_sample = started + 60
    backlogged = False
    polls = FailureStreak(LOGGER, "import_queue")
    completions = FailureStreak(LOGGER, "import_completion")

    with ThreadPoolExecutor(max_workers=settings.max_concurrency) as executor:
        pending_futures: dict[Future[ProcessedImport], ImportRequest] = {}
        while _running:
            completed_futures = [future for future in pending_futures if future.done()]
            for future in completed_futures:
                pending_futures.pop(future)
                try:
                    _handle_processed_import(vk, processed=future.result())
                except Exception as error:
                    LOGGER.error("Failed to handle import result %s", error_summary(error))

            # Lifecycle maintenance must run even when every ingestion slot is
            # occupied, polling fails, or the queue never becomes idle.
            try:
                _push_ready_import_events(vk=vk, session_factory=session_factory)
                completions.succeeded()
            except Exception as error:
                completions.failed(error)

            now = time.monotonic()
            if now >= next_sample:
                next_sample = now + 60
                try:
                    depth = vk.llen(IMPORT_BUFFER_KEY)
                    if depth or backlogged:
                        LOGGER.info(
                            "event=import_backlog queue_depth=%d active=%d",
                            depth,
                            len(pending_futures),
                        )
                    backlogged = depth > 0
                except Exception as error:
                    LOGGER.warning("Import backlog sample failed %s", error_summary(error))
            if now - last_cleanup >= cleanup_interval_seconds:
                try:
                    _push_stale_cleanup_events(
                        vk=vk,
                        session_factory=session_factory,
                        stale_threshold_ms=settings.stale_threshold_ms,
                        active_imports=frozenset(
                            ImportIdentity(
                                slug_id=request.import_slug_id, user_id=request.actor_user_id
                            )
                            for request in pending_futures.values()
                        ),
                    )
                except Exception as error:
                    LOGGER.error("Stale import cleanup failed %s", error_summary(error))
                last_cleanup = now

            available_capacity = settings.max_concurrency - len(pending_futures)
            if available_capacity <= 0:
                time.sleep(settings.flush_interval_ms / 1000)
                continue

            try:
                batch = pop_import_requests(
                    vk,
                    count=min(settings.max_batch_size, available_capacity),
                )
                polls.succeeded()
            except Exception as error:
                polls.failed(error)
                time.sleep(settings.flush_interval_ms / 1000)
                continue

            for invalid_item in batch.invalid_items:
                try:
                    event = _handle_invalid_item(
                        session_factory=session_factory,
                        invalid_item=invalid_item,
                    )
                    if event is not None:
                        push_import_event(vk, event=event)
                except Exception as error:
                    LOGGER.error(
                        "Failed to mark invalid import item failed %s", error_summary(error)
                    )

            if not batch.requests:
                time.sleep(settings.flush_interval_ms / 1000)
                continue

            LOGGER.info("Dequeued %s import requests", len(batch.requests))

            for request in batch.requests:
                future = executor.submit(
                    _process_request,
                    session_factory=session_factory,
                    request=request,
                    google_detector=google_detector,
                    polis_fetch_timeout_seconds=settings.polis_fetch_timeout_seconds,
                )
                pending_futures[future] = request


def main() -> None:
    configure_logging()
    while _running:
        try:
            run_worker(Settings())
            LOGGER.info("Import worker stopped")
            return
        except ValidationError:
            LOGGER.error("Import worker invalid configuration errorType=ValidationError")
            raise SystemExit(1) from None
        except Exception as error:
            LOGGER.error(
                "Import worker crashed; restarting in %.1fs %s",
                STARTUP_RETRY_INTERVAL_SECONDS,
                error_summary(error),
            )
            _sleep_before_retry(STARTUP_RETRY_INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
