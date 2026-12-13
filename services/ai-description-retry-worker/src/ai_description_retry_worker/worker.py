from __future__ import annotations

import logging
import signal
import uuid
from threading import Event

from agora_analysis_worker_shared.ai_description_work import (
    AI_DESCRIPTION_OUTPUT_RETRY_COOLDOWN_SECONDS,
)
from agora_analysis_worker_shared.config import (
    AiDescriptionWorkerSettings,
    MathUpdaterConfigError,
    validate_ai_description_config,
)
from agora_analysis_worker_shared.description_retry_processor import GenerateDescriptions
from agora_analysis_worker_shared.description_retry_worker import run_description_retry_worker
from agora_analysis_worker_shared.description_services import (
    build_description_generator,
    build_description_language_detector,
)
from agora_analysis_worker_shared.logging_utils import LOG_FORMAT, configure_worker_logging
from agora_analysis_worker_shared.simulation_providers import (
    build_simulation_runtime,
    log_simulation_startup,
)
from pydantic import ValidationError

log = logging.getLogger(__name__)
LOG_PREFIX = "[AiDescriptionRetryWorker]"


def main() -> None:
    logging.basicConfig(level=logging.INFO, format=LOG_FORMAT)
    try:
        settings = AiDescriptionWorkerSettings()
    except ValidationError:
        log.error("%s Invalid configuration errorType=ValidationError", LOG_PREFIX)
        raise SystemExit(1) from None
    configure_worker_logging(log_level=settings.effective_log_level)
    stop = Event()

    def handle_signal(signum: int, frame: object) -> None:
        log.info("%s Received signal %d, shutting down", LOG_PREFIX, signum)
        stop.set()

    def sleep(seconds: float) -> None:
        stop.wait(seconds)

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)
    worker_id = f"ai-desc:{uuid.uuid4()}"
    log.info(
        "%s Starting worker_id=%s claim_batch=%d ai=%d lease_ttl=%ds "
        "heartbeat=%ds recovery=%ds retry_cooldown=%ds output_retry_cooldown=%ds",
        LOG_PREFIX,
        worker_id,
        settings.db_claim_batch_size,
        settings.max_ai_description_concurrency,
        settings.lease_ttl_seconds,
        settings.heartbeat_interval_seconds,
        settings.running_recovery_interval_seconds,
        settings.retry_cooldown_seconds,
        min(settings.retry_cooldown_seconds, AI_DESCRIPTION_OUTPUT_RETRY_COOLDOWN_SECONDS),
    )
    try:
        validate_ai_description_config(settings)
    except MathUpdaterConfigError:
        log.error("%s Configuration errorType=MathUpdaterConfigError", LOG_PREFIX)
        raise SystemExit(1) from None
    log_simulation_startup(settings)
    simulation_runtime = build_simulation_runtime(settings)
    description_generator = build_description_generator(
        settings, secondary_detector=build_description_language_detector(settings)
    )
    if description_generator is None:
        log.info("%s AI description generation disabled", LOG_PREFIX)
        return
    log.info(
        "%s AI description generation enabled provider_mode=%s model=%s region=%s "
        "connect_timeout=%ss read_timeout=%ss max_tokens=%d concurrency=%d",
        LOG_PREFIX,
        "simulation" if settings.ai_description_simulation_enabled else "bedrock",
        settings.aws_ai_label_summary_model_id,
        settings.aws_ai_label_summary_region,
        settings.aws_client_connect_timeout_seconds,
        settings.aws_ai_label_summary_read_timeout_seconds,
        settings.aws_ai_label_summary_max_tokens,
        settings.max_ai_description_concurrency,
    )
    run_description_retry_worker(
        settings=settings,
        worker_id=worker_id,
        work=GenerateDescriptions(generate=description_generator),
        simulation_runtime=simulation_runtime,
        should_continue=lambda: not stop.is_set(),
        sleep=sleep,
        logger=log,
        log_prefix=LOG_PREFIX,
    )
    log.info("%s Shutdown complete", LOG_PREFIX)


if __name__ == "__main__":
    main()
