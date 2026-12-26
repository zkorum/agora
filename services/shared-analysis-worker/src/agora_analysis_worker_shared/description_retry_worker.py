from __future__ import annotations

import time
from contextlib import ExitStack
from functools import partial
from typing import TYPE_CHECKING

from sqlalchemy.exc import SQLAlchemyError

from agora_analysis_worker_shared.ai_description_work import (
    description_materialization_snapshot,
    fetch_claimable_ai_description_work_conversation_ids,
    materialize_requested_description_translation_work,
    materialize_requested_lineage_description_work,
    recover_expired_ai_description_work,
)
from agora_analysis_worker_shared.description_retry_processor import (
    TranslateDescriptions,
    process_ai_description_conversation_ids,
)
from agora_analysis_worker_shared.description_wakeups import (
    connect_wakeups,
    wait_for_descriptions,
    wake_translations,
)
from agora_analysis_worker_shared.logging_utils import log_database_error
from agora_analysis_worker_shared.postgres_engine import create_ready_postgres_engine
from agora_analysis_worker_shared.worker_progress import monitor_worker_progress

if TYPE_CHECKING:
    import logging
    from collections.abc import Callable

    from sqlalchemy import Engine

    from agora_analysis_worker_shared.ai_description_work import DescriptionMaterializationSnapshot
    from agora_analysis_worker_shared.config import (
        AiDescriptionWorkerSettings,
        DescriptionTranslationWorkerSettings,
    )
    from agora_analysis_worker_shared.description_retry_processor import GenerateDescriptions
    from agora_analysis_worker_shared.simulation_providers import SimulationRuntime

NO_CLAIM_LOG_INTERVAL_SECONDS = 60.0
DATABASE_RETRY_INITIAL_SECONDS = 5.0
DATABASE_RETRY_MAX_SECONDS = 60.0
IDLE_BACKOFF_MAX_SECONDS = 5.0


def run_description_retry_worker(
    *,
    settings: AiDescriptionWorkerSettings | DescriptionTranslationWorkerSettings,
    worker_id: str,
    work: GenerateDescriptions | TranslateDescriptions,
    simulation_runtime: SimulationRuntime | None,
    should_continue: Callable[[], bool],
    sleep: Callable[[float], None],
    logger: logging.Logger,
    log_prefix: str,
) -> None:
    translating = isinstance(work, TranslateDescriptions)
    kind = "translation" if translating else "lineage"
    materialize = (
        materialize_requested_description_translation_work
        if translating
        else materialize_requested_lineage_description_work
    )
    with (
        monitor_worker_progress(logger=logger, log_prefix=log_prefix) as report_phase,
        ExitStack() as resources,
    ):
        phase = "connecting-primary"

        def set_phase(next_phase: str) -> None:
            nonlocal phase
            phase = next_phase
            report_phase(next_phase)

        def connect(role: str, dsn: str) -> Engine | None:
            set_phase(f"connecting-{role}")
            engine = create_ready_postgres_engine(
                connection_string=dsn,
                role=role,
                logger=logger,
                log_prefix=log_prefix,
                retry_interval_seconds=DATABASE_RETRY_INITIAL_SECONDS,
                should_continue=should_continue,
                sleep_fn=sleep,
                statement_timeout_seconds=settings.db_statement_timeout_seconds,
                idle_transaction_timeout_seconds=settings.db_idle_transaction_timeout_seconds,
            )
            if engine is not None:
                resources.callback(engine.dispose)
            return engine

        primary_engine = connect("primary", settings.connection_string)
        if primary_engine is None:
            return
        read_engine = primary_engine
        if settings.read_dsn != settings.connection_string:
            read_engine = connect("read", settings.read_dsn)
            if read_engine is None:
                return
        logger.info(
            "%s PostgreSQL connected statement_timeout_default_seconds=%d "
            "idle_transaction_timeout_default_seconds=%d materialization_interval_seconds=%.1f",
            log_prefix,
            settings.db_statement_timeout_seconds,
            settings.db_idle_transaction_timeout_seconds,
            settings.db_materialization_interval_seconds,
        )

        last_recover = time.monotonic() - settings.running_recovery_interval_seconds
        check_interval = min(IDLE_BACKOFF_MAX_SECONDS, settings.db_materialization_interval_seconds)
        last_check = time.monotonic() - check_interval
        last_materialize = last_check
        last_empty_snapshot: DescriptionMaterializationSnapshot | None = None
        last_no_claim_warning = time.monotonic() - NO_CLAIM_LOG_INTERVAL_SECONDS
        consecutive_failures = 0
        retry_delay = DATABASE_RETRY_INITIAL_SECONDS
        wakeups = (
            connect_wakeups(str(settings.valkey_url))
            if "valkey_url" in settings.model_fields_set
            else None
        )
        if wakeups is not None:
            resources.callback(wakeups.close)
        pending_ids: list[int] = []
        idle_delay = settings.worker_poll_idle_sleep_seconds
        max_idle_delay = max(IDLE_BACKOFF_MAX_SECONDS, idle_delay)

        while should_continue():
            cycle_started_at = time.monotonic()
            try:
                if cycle_started_at - last_recover >= settings.running_recovery_interval_seconds:
                    set_phase("recovering-primary")
                    recovered_ids = recover_expired_ai_description_work(
                        primary_engine,
                        translation_enabled=translating,
                        include_lineage_descriptions=not translating,
                        include_translations=translating,
                    )
                    last_recover = time.monotonic()
                    if recovered_ids:
                        logger.info(
                            "%s Recovered expired %s work for %d conversation(s)",
                            log_prefix,
                            kind,
                            len(recovered_ids),
                        )

                materialized_ids: list[int] = []
                reconcile = time.monotonic() - last_check >= check_interval
                if reconcile:
                    set_phase("materializing-primary")
                    snapshot = description_materialization_snapshot(
                        primary_engine, translating=translating, previous=last_empty_snapshot
                    )
                    if (
                        snapshot is None
                        or last_empty_snapshot is None
                        or snapshot.latest_request_id != last_empty_snapshot.latest_request_id
                        or (
                            snapshot.transactions != last_empty_snapshot.transactions
                            and time.monotonic() - last_materialize
                            >= settings.db_materialization_interval_seconds
                        )
                    ):
                        materialized_ids = materialize(
                            primary_engine,
                            limit=settings.db_claim_batch_size,
                            require_activated_view_snapshot=True,
                            include_checkpoints=True,
                        )
                        last_empty_snapshot = None if materialized_ids else snapshot
                        last_materialize = time.monotonic()
                    last_check = time.monotonic()
                    if materialized_ids:
                        logger.info(
                            "%s Materialized requested %s work for %d conversation(s)",
                            log_prefix,
                            kind,
                            len(materialized_ids),
                        )

                claimable_ids, pending_ids = pending_ids, []
                if not claimable_ids or reconcile:
                    scan_engine = primary_engine if materialized_ids else read_engine
                    set_phase(
                        "scanning-primary" if scan_engine is primary_engine else "scanning-read"
                    )
                    discovered = fetch_claimable_ai_description_work_conversation_ids(
                        scan_engine,
                        limit=settings.db_claim_batch_size,
                        ai_description_epoch=settings.ai_description_epoch,
                        translation_enabled=translating,
                        include_lineage_descriptions=not translating,
                        include_translations=translating,
                        require_activated_view_snapshot=True,
                        retry_cooldown_seconds=settings.retry_cooldown_seconds,
                    )
                    claimable_ids = list(dict.fromkeys([*discovered, *claimable_ids]))
                if not should_continue():
                    return
                processed_count = 0
                if claimable_ids:
                    set_phase(f"processing-{kind}s")
                    processed_count = process_ai_description_conversation_ids(
                        primary_engine=primary_engine,
                        worker_id=worker_id,
                        conversation_ids=claimable_ids,
                        lease_ttl_seconds=settings.lease_ttl_seconds,
                        heartbeat_interval_seconds=settings.heartbeat_interval_seconds,
                        claim_limit=settings.db_claim_batch_size,
                        max_workers=settings.max_ai_description_concurrency,
                        ai_description_epoch=settings.ai_description_epoch,
                        retry_cooldown_seconds=settings.retry_cooldown_seconds,
                        work=work,
                        wake_translations=(
                            partial(wake_translations, wakeups) if wakeups is not None else None
                        ),
                        simulation_runtime=simulation_runtime,
                        log_prefix=log_prefix,
                    )
            except SQLAlchemyError as error:
                last_empty_snapshot = None
                consecutive_failures += 1
                log_database_error(
                    logger=logger,
                    message=f"{log_prefix} Database operation failed; retrying",
                    error=error,
                    context={
                        "phase": phase,
                        "consecutive_failures": consecutive_failures,
                        "cycle_seconds": round(time.monotonic() - cycle_started_at, 1),
                        "retry_seconds": retry_delay,
                    },
                )
                set_phase("database-backoff")
                sleep(retry_delay)
                retry_delay = min(retry_delay * 2, DATABASE_RETRY_MAX_SECONDS)
                continue

            if consecutive_failures:
                logger.info(
                    "%s Database polling recovered after %d failed cycle(s) claimable_count=%d",
                    log_prefix,
                    consecutive_failures,
                    len(claimable_ids),
                )
                consecutive_failures = 0
                retry_delay = DATABASE_RETRY_INITIAL_SECONDS

            now = time.monotonic()
            if processed_count:
                idle_delay = settings.worker_poll_idle_sleep_seconds
                logger.info(
                    "%s Processed %d %s work item(s) cycle_seconds=%.1f",
                    log_prefix,
                    processed_count,
                    kind,
                    now - cycle_started_at,
                )
            else:
                if claimable_ids and now - last_no_claim_warning >= NO_CLAIM_LOG_INTERVAL_SECONDS:
                    logger.warning(
                        "%s Claimable %s conversations yielded no claimed work; "
                        "conversation_count=%d cycle_seconds=%.1f",
                        log_prefix,
                        kind,
                        len(claimable_ids),
                        now - cycle_started_at,
                    )
                    last_no_claim_warning = now
                set_phase("idle")
                hints = (
                    wait_for_descriptions(
                        wakeups,
                        translating=translating,
                        timeout=idle_delay,
                        limit=settings.db_claim_batch_size,
                    )
                    if wakeups is not None
                    else None
                )
                if hints is None:
                    sleep(idle_delay)
                else:
                    pending_ids = hints
                idle_delay = min(idle_delay * 2, max_idle_delay)
