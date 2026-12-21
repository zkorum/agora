"""Capture survey evidence in the ranking read transaction, publish with its scores."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from agora_analysis_worker_shared.activity_survey_catalogue import fetch_active_survey_configs
from agora_analysis_worker_shared.generated_models import (
    SurveyAggregateSnapshot,
    SurveyChoiceCapture,
)
from agora_analysis_worker_shared.survey_aggregates import (
    PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
)
from agora_analysis_worker_shared.survey_choice_capture import (
    project_surveys_by_conversation,
)
from agora_analysis_worker_shared.survey_publication import (
    SurveySource,
    publish_survey_source,
    survey_source,
)
from agora_analysis_worker_shared.survey_responses import survey_population
from sqlalchemy import insert

if TYPE_CHECKING:
    from uuid import UUID

    from sqlalchemy.orm import Session


@dataclass(frozen=True)
class SurveyInputs:
    eligible: set[UUID]
    sources: tuple[SurveySource, ...]


def load_surveys(session: Session, candidates: dict[int, set[UUID]]) -> dict[int, SurveyInputs]:
    configs = fetch_active_survey_configs(session, owner_ids=list(candidates))
    projects = project_surveys_by_conversation(session, candidates.keys())
    result: dict[int, SurveyInputs] = {}
    for cid, users in candidates.items():
        eligible, batches = survey_population(
            session,
            conversation_id=cid,
            project=projects.get(cid),
            activity=configs.get(cid),
            users=users,
        )
        sources = tuple(
            survey_source(config, responses, project_id=pid) for pid, config, responses in batches
        )
        result[cid] = SurveyInputs(eligible, sources)
    return result


def publish_survey(
    session: Session,
    *,
    conversation_id: int,
    stats_id: int,
    input_id: UUID,
    sources: tuple[SurveySource, ...],
    participants: dict[UUID, int],
    closing_indices: tuple[int, ...] | None,
) -> None:
    if not sources:
        return
    capture_id = session.execute(
        insert(SurveyChoiceCapture)
        .values(
            conversation_id=conversation_id,
            ranking_input_snapshot_id=input_id,
        )
        .returning(SurveyChoiceCapture.id)
    ).scalar_one()
    activity = next((source for source in sources if not source.project), None)
    aggregate_id = session.execute(
        insert(SurveyAggregateSnapshot)
        .values(
            conversation_id=conversation_id,
            ranking_stats_snapshot_id=stats_id,
            survey_choice_capture_id=capture_id,
            survey_config_id=activity.owner_id if activity else None,
            survey_config_revision=activity.revision if activity else None,
            suppression_threshold=PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        )
        .returning(SurveyAggregateSnapshot.id)
    ).scalar_one()
    for source in sources:
        publish_survey_source(
            session,
            source=source,
            capture_id=capture_id,
            aggregate_id=aggregate_id,
            participants=participants,
            closing_indices=closing_indices,
        )
