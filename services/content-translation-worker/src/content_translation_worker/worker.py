from __future__ import annotations

import logging
import signal
import sys
import time
import uuid
from itertools import cycle
from typing import TYPE_CHECKING, Protocol, TypeGuard

import valkey as valkey_lib
from pydantic import ValidationError
from sqlalchemy import create_engine, event, select
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from valkey.exceptions import ValkeyError

from content_translation_worker.config import Settings
from content_translation_worker.db import (
    EAGER_VISIBLE_PRIORITY_RANK,
    claim_content_translation_work,
    recover_expired_leases,
    retry_failed_eager_work,
)
from content_translation_worker.generated_diagnostics import (
    FailureStreak,
    error_summary,
    worker_boundary,
)
from content_translation_worker.processing import process_claimed_work
from content_translation_worker.translation import (
    ContentTranslationProviderError,
)
from content_translation_worker.translation_service import build_content_translation_service
from content_translation_worker.valkey_client import (
    ContentTranslationValkey,
    clear_claimed_wakeups,
    zpopmin_batch,
)

if TYPE_CHECKING:
    from collections.abc import Callable

    from psycopg import Connection
    from sqlalchemy.engine import Engine

    from content_translation_worker.models import ClaimedContentTranslationWork


class ValkeyFromUrl(Protocol):
    def __call__(
        self,
        url: str,
        *,
        decode_responses: bool,
        socket_connect_timeout: float,
        socket_timeout: float,
    ) -> object: ...


class Closable(Protocol):
    def close(self) -> object: ...


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
log = logging.getLogger(__name__)

_running = True
WORKER_ID = "content-translation-worker"


def _handle_signal(signum: int, frame: object) -> None:
    global _running
    log.info("[Worker] Received signal %d, shutting down...", signum)
    _running = False


def _sleep_before_retry(seconds: float) -> None:
    deadline = time.monotonic() + seconds
    while _running:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(0.5, remaining))


def _set_session_utc(connection: Connection[tuple[object, ...]], _record: object) -> None:
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute("SET TIME ZONE 'UTC'")


def _create_engine_with_retry(
    *,
    connection_string: str,
    role: str,
    retry_interval_seconds: float,
) -> Engine | None:
    while _running:
        engine: Engine | None = None
        try:
            url = make_url(connection_string)
            if url.drivername in {"postgres", "postgresql"}:
                url = url.set(drivername="postgresql+psycopg")
            defaults = {
                "application_name": WORKER_ID,
                "connect_timeout": "10",
                "keepalives": "1",
                "keepalives_idle": "15",
                "keepalives_interval": "5",
                "keepalives_count": "3",
                "tcp_user_timeout": "30000",
            }
            url = url.update_query_dict(
                {key: value for key, value in defaults.items() if key not in url.query}
            )
            existing_options = url.query.get("options", "")
            if not isinstance(existing_options, str):
                raise ValueError("PostgreSQL options must be specified once")
            url = url.update_query_dict(
                {
                    "options": (
                        "-c statement_timeout=30000 -c lock_timeout=5000 "
                        "-c idle_in_transaction_session_timeout=60000 "
                        f"{existing_options}"
                    )
                }
            )
            engine = create_engine(
                url,
                pool_pre_ping=True,
                pool_size=2,
                max_overflow=0,
                pool_timeout=10,
                hide_parameters=True,
            )
            event.listen(engine, "connect", _set_session_utc)
            with engine.connect() as connection:
                connection.execute(select(1))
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


def _connect_to_valkey_with_retry(settings: Settings) -> ContentTranslationValkey | None:
    valkey_url = str(settings.valkey_url)
    while _running:
        vk: object | None = None
        try:
            # Wakeup cleanup runs after claim commit, before the first heartbeat.
            vk = _get_valkey_from_url()(
                valkey_url, decode_responses=True, socket_connect_timeout=2, socket_timeout=2
            )
            if not _is_content_translation_valkey(vk):
                msg = "Valkey client does not expose required synchronous methods"
                raise TypeError(msg)
            vk.ping()
            log.info("[Worker] Valkey connected")
            return vk
        except Exception as error:
            log.warning(
                "[Worker] Valkey unavailable %s; retrying in %.1fs",
                error_summary(error),
                settings.valkey_retry_interval_seconds,
            )
            if _is_closable(vk):
                vk.close()
            _sleep_before_retry(settings.valkey_retry_interval_seconds)
    return None


def _load_settings() -> Settings | None:
    try:
        return Settings()
    except ValidationError:
        log.error(
            "[Worker] Invalid configuration errorType=ValidationError. "
            "The worker cannot process translations.",
        )
        return None


def create_work_poller(
    *,
    engine: Engine,
    vk: ContentTranslationValkey,
    settings: Settings,
    worker_id: str,
) -> Callable[[], ClaimedContentTranslationWork | None]:
    next_reconcile = next_retry = time.monotonic()
    wakeups = FailureStreak(log, "translation_wakeup")
    # Alternate wakeups with indexed FIFO scans. Give interactive work two turns
    # per round, but service both lower ranks even under continuous demand.
    ranks = cycle((0, None, EAGER_VISIBLE_PRIORITY_RANK, None, 0, None, 2, None))

    def poll() -> ClaimedContentTranslationWork | None:
        nonlocal next_reconcile, next_retry
        now = time.monotonic()
        if now >= next_reconcile:
            with Session(engine) as session, session.begin():
                recovered = recover_expired_leases(session, limit=settings.batch_size)
            if recovered:
                log.info("[Worker] Recovered %d expired lease(s)", recovered)
            if recovered < settings.batch_size:
                next_reconcile = now + settings.reconcile_interval_seconds
        if now >= next_retry:
            with Session(engine) as session, session.begin():
                retried = retry_failed_eager_work(
                    session,
                    limit=settings.batch_size,
                    initial_seconds=settings.retry_initial_seconds,
                    maximum_seconds=settings.retry_maximum_seconds,
                )
            if retried:
                log.info("[Worker] Retrying %d failed eager work item(s)", retried)
            if retried < settings.batch_size:
                next_retry = now + settings.retry_initial_seconds

        rank = next(ranks)
        work_ids: list[int] = []
        if rank is None:
            try:
                work_ids = [item.work_id for item in zpopmin_batch(vk, count=1)]
                wakeups.succeeded()
            except ValkeyError as error:
                wakeups.failed(error)
        with Session(engine) as session, session.begin():
            claim = claim_content_translation_work(
                session,
                worker_id=worker_id,
                work_ids=work_ids or None,
                priority_rank=rank,
                candidate_limit=settings.batch_size,
                lease_ttl_seconds=settings.lease_ttl_seconds,
            )
            if claim is None and (work_ids or rank is not None):
                # Neither a stale wakeup nor an empty rank should cause an idle sleep.
                claim = claim_content_translation_work(
                    session,
                    worker_id=worker_id,
                    work_ids=None,
                    candidate_limit=settings.batch_size,
                    lease_ttl_seconds=settings.lease_ttl_seconds,
                )
        if claim is not None and (claim.id not in work_ids or len(claim.work_ids) > 1):
            # Retire only hints for the committed lease, never pop an unrelated job.
            try:
                clear_claimed_wakeups(vk, work_ids=claim.work_ids)
            except ValkeyError as error:
                log.warning("[Worker] Wakeup cleanup failed %s", error_summary(error))
        return claim

    return poll


def main() -> int:
    settings = _load_settings()
    if settings is None:
        return 1

    signal.signal(signal.SIGTERM, _handle_signal)
    signal.signal(signal.SIGINT, _handle_signal)

    worker_id = f"{WORKER_ID}:{uuid.uuid4()}"
    log.info(
        "[Worker] Starting content-translation-worker id=%s provider=%s translation_model=%s",
        worker_id,
        settings.translation_provider.value,
        settings.google_cloud_translation_model.value,
    )

    try:
        translation_service = build_content_translation_service(settings)
    except ContentTranslationProviderError as error:
        log.error("[Worker] Translation provider initialization failed: %s", error_summary(error))
        return 1

    vk = _connect_to_valkey_with_retry(settings)
    if vk is None:
        return 0

    primary_engine = _create_engine_with_retry(
        connection_string=settings.connection_string,
        role="primary",
        retry_interval_seconds=settings.db_retry_interval_seconds,
    )
    if primary_engine is None:
        vk.close()
        return 0

    try:
        poll_work = create_work_poller(
            engine=primary_engine, vk=vk, settings=settings, worker_id=worker_id
        )
        log.info("[Worker] Ready")
        while _running:
            try:
                claim = poll_work()
                if claim is None:
                    _sleep_before_retry(settings.poll_interval_seconds)
                    continue

                log.debug(
                    "[Worker] Processing translation work_id=%d source_kind=%s "
                    "target_language=%s conversationSlugId=%s",
                    claim.id,
                    claim.source_kind.value,
                    claim.display_language_code.value,
                    claim.conversation_slug_id,
                )
                result = process_claimed_work(
                    engine=primary_engine,
                    claim=claim,
                    translation_service=translation_service,
                    settings=settings,
                )
                log.info(
                    "[Worker] Processed translation work_id=%d source_kind=%s "
                    "target_language=%s status=%s",
                    result.work_id,
                    claim.source_kind.value,
                    claim.display_language_code.value,
                    result.status,
                )
            except SQLAlchemyError as error:
                log.error(
                    "[Worker] Database operation failed %s; retrying in %.1fs",
                    error_summary(error),
                    settings.db_retry_interval_seconds,
                )
                _sleep_before_retry(settings.db_retry_interval_seconds)
    finally:
        primary_engine.dispose()
        vk.close()
        log.info("[Worker] Shutdown complete")

    return 0


def _is_content_translation_valkey(value: object) -> TypeGuard[ContentTranslationValkey]:
    return (
        callable(getattr(value, "zpopmin", None))
        and callable(getattr(value, "zadd", None))
        and callable(getattr(value, "zrem", None))
        and callable(getattr(value, "zcard", None))
        and callable(getattr(value, "ping", None))
        and callable(getattr(value, "close", None))
    )


def _is_closable(value: object) -> TypeGuard[Closable]:
    return callable(getattr(value, "close", None))


def _get_valkey_from_url() -> ValkeyFromUrl:
    candidate: object = getattr(valkey_lib, "from_url", None)
    if not _is_valkey_from_url(candidate):
        msg = "valkey.from_url is unavailable"
        raise TypeError(msg)
    return candidate


def _is_valkey_from_url(value: object) -> TypeGuard[ValkeyFromUrl]:
    return callable(value)


if __name__ == "__main__":
    with worker_boundary():
        sys.exit(main())
