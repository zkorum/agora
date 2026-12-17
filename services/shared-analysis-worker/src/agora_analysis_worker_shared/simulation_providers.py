from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from agora_analysis_worker_shared.ai_description_work import ClaimedAiDescriptionLocaleWorkItem
    from agora_analysis_worker_shared.config import Settings, SimulationMode

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class SimulationRuntime:
    ai_description_mode: SimulationMode
    description_translation_mode: SimulationMode
    retryable_failure_attempts: int


class SimulatedRetryableError(RuntimeError):
    pass


def build_simulation_runtime(settings: Settings) -> SimulationRuntime | None:
    if not settings.simulation_providers_enable:
        return None
    return SimulationRuntime(
        ai_description_mode=settings.ai_description_simulation_mode,
        description_translation_mode=settings.description_translation_simulation_mode,
        retryable_failure_attempts=settings.simulation_retryable_failure_attempts,
    )


def log_simulation_startup(settings: Settings) -> None:
    if settings.simulation_providers_enable:
        from agora_analysis_worker_shared import _development

        _development.log_simulation_startup(settings)


def maybe_raise_simulated_claim_error(
    *,
    runtime: SimulationRuntime | None,
    claim: ClaimedAiDescriptionLocaleWorkItem,
    phase: str,
) -> None:
    if runtime is not None:
        from agora_analysis_worker_shared import _development

        _development.maybe_raise_simulated_claim_error(runtime=runtime, claim=claim, phase=phase)


def emit_load_event(
    *,
    phase: str,
    action: str,
    outcome: str,
    conversation_slug_id: str | None = None,
    count: int | None = None,
    metadata: dict[str, str | int | bool | None] | None = None,
    scenario: str = "python-worker",
) -> None:
    payload: dict[str, object] = {
        "schemaVersion": 1,
        "timestamp": datetime.now(UTC).isoformat(),
        "scenario": scenario,
        "phase": phase,
        "action": action,
        "outcome": outcome,
    }
    if conversation_slug_id is not None:
        payload["conversationSlugId"] = conversation_slug_id
    if count is not None:
        payload["count"] = count
    if metadata is not None:
        payload["metadata"] = metadata
    log.info("AGORA_LOAD_EVENT %s", json.dumps(payload, separators=(",", ":")))
