from __future__ import annotations

from dataclasses import dataclass
from itertools import batched
from typing import TYPE_CHECKING

from sqlalchemy import insert, select

from agora_analysis_worker_shared.generated_models import (
    SurveyAggregateOption,
    SurveyAggregateQuestion,
    SurveyAggregateResult,
    SurveyAggregateSnapshot,
    SurveyChoiceSelection,
)
from agora_analysis_worker_shared.survey_aggregates import (
    PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
    SurveyChoiceAnswer,
    SurveyResponseSnapshot,
    build_suppressed_survey_choice_results,
    prepare_survey_choice_answers,
)
from agora_analysis_worker_shared.survey_choice_capture import (
    CatalogueIds,
    persist_selections,
    persist_source,
    survey_catalogue,
)

if TYPE_CHECKING:
    import uuid
    from collections.abc import Iterable, Mapping, Sequence

    from sqlalchemy.orm import Session

    from agora_analysis_worker_shared.survey_aggregates import (
        SurveyAggregateGroupMembership,
        SurveyConfigSnapshot,
    )
    from agora_analysis_worker_shared.survey_choice_capture import CatalogueQuestion


@dataclass(frozen=True)
class SurveySource:
    project: bool
    owner_id: int
    revision: int
    catalogue: list[CatalogueQuestion]
    choices: list[SurveyChoiceAnswer[uuid.UUID]]


def survey_source(
    config: SurveyConfigSnapshot,
    responses: Iterable[SurveyResponseSnapshot],
    *,
    project_id: int | None = None,
) -> SurveySource:
    return SurveySource(
        project=project_id is not None,
        owner_id=config.id if project_id is None else project_id,
        revision=config.current_revision,
        catalogue=survey_catalogue(config.questions, project=project_id is not None),
        choices=prepare_survey_choice_answers(
            config=config, responses=responses, participant_key_for=lambda user: user
        ),
    )


def publish_survey_source(
    session: Session,
    *,
    source: SurveySource,
    capture_id: int,
    aggregate_id: int,
    participants: Mapping[uuid.UUID, int],
    closing_indices: Sequence[int] | None,
    memberships: Sequence[SurveyAggregateGroupMembership[uuid.UUID]] = (),
) -> None:
    ids = persist_source(
        session,
        capture_id=capture_id,
        project=source.project,
        owner_id=source.owner_id,
        revision=source.revision,
        catalogue=source.catalogue,
    )
    answers = [a for a in source.choices if a.participant_key in participants]
    _persist_choice_results(
        session,
        aggregate_id=aggregate_id,
        ids=ids,
        option_keys={q.key: [o.key for o in q.options] for q in source.catalogue},
        answers=answers,
        memberships=memberships,
        suppression_threshold=PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
    )
    if closing_indices is not None:
        persist_selections(
            session,
            capture_id=capture_id,
            ids=ids,
            choices=(
                SurveyChoiceAnswer(
                    closing_indices[participants[a.participant_key]],
                    a.question_slug_id,
                    a.option_slug_ids,
                )
                for a in answers
            ),
        )


def _persist_choice_results[Key](
    session: Session,
    *,
    aggregate_id: int,
    ids: CatalogueIds,
    option_keys: Mapping[str, Sequence[str]],
    answers: list[SurveyChoiceAnswer[Key]],
    memberships: Sequence[SurveyAggregateGroupMembership[Key]],
    suppression_threshold: int,
) -> None:
    results = build_suppressed_survey_choice_results(
        option_slugs_by_question=option_keys,
        answers=answers,
        group_memberships=memberships,
        suppression_threshold=suppression_threshold,
        include_overall=True,
    )
    for chunk in batched(results, 1000, strict=False):
        session.execute(
            insert(SurveyAggregateResult),
            [
                dict(
                    survey_aggregate_snapshot_id=aggregate_id,
                    candidate_id=r.candidate_id,
                    group_id=r.group_id,
                    scope=r.scope,
                    survey_aggregate_question_id=ids.questions[r.question_key],
                    survey_aggregate_option_id=ids.options[
                        r.question_key, r.option_key.split(":", 1)[1]
                    ],
                    suppressed_count=r.suppressed_count,
                    suppressed_percentage=r.suppressed_percentage,
                    full_count=r.full_count,
                    full_percentage=r.full_percentage,
                    respondent_count=r.respondent_count,
                    is_suppressed=r.is_suppressed,
                    suppression_reason=r.suppression_reason,
                )
                for r in chunk
            ],
        )


def regroup_closing_survey(
    session: Session,
    *,
    original: SurveyAggregateSnapshot,
    participant_indices: Sequence[int],
    memberships: tuple[SurveyAggregateGroupMembership[int], ...] = (),
    replacement_snapshot_id: int,
) -> int:
    snapshot = SurveyAggregateSnapshot
    if original.survey_choice_capture_id is None:
        raise ValueError("Missing retained survey choices")
    question = SurveyAggregateQuestion
    option = SurveyAggregateOption
    catalogue = session.execute(
        select(question.id, option.id)
        .select_from(question)
        .join(option, option.survey_aggregate_question_id == question.id)
        .where(question.capture_id == original.survey_choice_capture_id)
        .order_by(question.id, option.option_order, option.id)
    ).tuples()
    question_ids: dict[str, int] = {}
    option_slugs_by_question: dict[str, list[str]] = {}
    option_ids: dict[tuple[str, str], int] = {}
    for question_id, option_id in catalogue:
        question_slug, option_slug = str(question_id), str(option_id)
        question_ids[question_slug] = question_id
        option_slugs_by_question.setdefault(question_slug, []).append(option_slug)
        option_ids[question_slug, option_slug] = option_id

    selection = SurveyChoiceSelection
    effective_index_by_source = {
        source_index: index for index, source_index in enumerate(participant_indices)
    }
    grouped: dict[tuple[int, int], list[str]] = {}
    for index, qid, oid in session.execute(
        select(selection.participant_index, selection.question_id, selection.option_id).where(
            selection.capture_id == original.survey_choice_capture_id
        )
    ).tuples():
        effective_index = effective_index_by_source.get(index)
        if effective_index is not None:
            grouped.setdefault((effective_index, qid), []).append(str(oid))
    answers = [
        SurveyChoiceAnswer(index, str(qid), tuple(values))
        for (index, qid), values in grouped.items()
    ]
    target = (
        {"analysis_snapshot_id": replacement_snapshot_id}
        if original.analysis_snapshot_id is not None
        else {"ranking_stats_snapshot_id": replacement_snapshot_id}
    )
    regrouped_id = session.execute(
        insert(snapshot)
        .values(
            conversation_id=original.conversation_id,
            **target,
            survey_config_id=original.survey_config_id,
            survey_config_revision=original.survey_config_revision,
            survey_choice_capture_id=original.survey_choice_capture_id,
            suppression_threshold=original.suppression_threshold,
            source_survey_aggregate_snapshot_id=original.id,
        )
        .returning(snapshot.id)
    ).scalar_one()

    _persist_choice_results(
        session,
        aggregate_id=regrouped_id,
        ids=CatalogueIds(question_ids, option_ids),
        option_keys=option_slugs_by_question,
        answers=answers,
        memberships=memberships,
        suppression_threshold=original.suppression_threshold,
    )
    return regrouped_id
