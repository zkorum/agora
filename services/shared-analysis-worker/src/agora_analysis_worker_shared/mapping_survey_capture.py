from __future__ import annotations

from dataclasses import dataclass
from itertools import batched
from typing import TYPE_CHECKING

from sqlalchemy import Nullable, column, func, insert, literal, select
from sqlalchemy.dialects.postgresql import ARRAY

from agora_analysis_worker_shared.generated_models import (
    AnalysisInputBaseline,
    AnalysisSnapshot,
    AnalysisSurveyChoiceCapture,
    SurveyAggregateSnapshot,
    SurveyChoiceCapture,
    SurveyExportAnswer,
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
from agora_analysis_worker_shared.survey_responses import population_responses

if TYPE_CHECKING:
    from collections.abc import Iterator

    from sqlalchemy.orm import Session

    from agora_analysis_worker_shared.survey_aggregates import (
        SurveyAggregatePopulation,
        SurveyConfigSnapshot,
        SurveyResponseSnapshot,
    )


@dataclass(frozen=True)
class MappingSurvey:
    activity: SurveyConfigSnapshot | None
    sources: list[SurveySource]
    exports: list[dict[str, object]]


def prepare_mapping_surveys(
    session: Session,
    *,
    configs: dict[int, SurveyConfigSnapshot],
    responses: dict[int, list[SurveyResponseSnapshot]],
    populations: dict[int, SurveyAggregatePopulation],
) -> dict[int, MappingSurvey]:
    projects = project_surveys_by_conversation(session, populations.keys())
    prepared: dict[int, MappingSurvey] = {}
    for cid, population in populations.items():
        scopes: list[tuple[int | None, SurveyConfigSnapshot, list[SurveyResponseSnapshot]]] = []
        if project := projects.get(cid):
            scopes.append(
                (
                    project.project_id,
                    project.config,
                    population_responses(
                        session,
                        owner_id=project.project_id,
                        project=True,
                        users=population.local_index_by_user_id.keys(),
                    ),
                )
            )
        if activity := configs.get(cid):
            scopes.append((None, activity, responses.get(cid, [])))
        if not scopes:
            continue
        survey = MappingSurvey(configs.get(cid), [], [])
        for project_id, config, answers in scopes:
            survey.sources.append(survey_source(config, answers, project_id=project_id))
            survey.exports.extend(
                _export_answers(
                    config=config,
                    responses=answers,
                    population=population,
                    project=project_id is not None,
                )
            )
        prepared[cid] = survey
    return prepared


def _insert_exports(session: Session, aggregate_id: int, rows: list[dict[str, object]]) -> None:
    for chunk in batched(rows, 10000, strict=False):
        if session.get_bind().dialect.name != "postgresql":
            session.execute(
                insert(SurveyExportAnswer).values(
                    [{"snapshot_id": aggregate_id, **row} for row in chunk]
                )
            )
            continue
        names = list(chunk[0])
        columns = [column(name, SurveyExportAnswer.__table__.c[name].type) for name in names]
        records = (
            func.unnest(
                *(literal([row[c.name] for row in chunk], type_=ARRAY(c.type)) for c in columns)
            )
            .table_valued(*columns)
            .render_derived()
        )
        session.execute(
            insert(SurveyExportAnswer).from_select(
                ["snapshot_id", *names], select(literal(aggregate_id), records)
            )
        )


def persist_mapping_surveys(
    session: Session,
    *,
    surveys: dict[int, MappingSurvey],
    snapshots: dict[int, int],
    populations: dict[int, SurveyAggregatePopulation],
    closing: frozenset[int],
) -> dict[int, int]:
    captures = {cid: snapshots[cid] for cid in populations if cid in surveys}
    if not captures:
        return {}
    baseline = AnalysisInputBaseline
    inputs = {
        cid: (actual, complete, indices)
        for cid, actual, complete, indices in session.execute(
            select(
                AnalysisSnapshot.conversation_id,
                AnalysisSnapshot.input_snapshot_id,
                Nullable(baseline.baseline_input_snapshot_id),
                Nullable(baseline.participant_indices),
            )
            .outerjoin(baseline, baseline.input_snapshot_id == AnalysisSnapshot.input_snapshot_id)
            .where(AnalysisSnapshot.id.in_(captures.values()))
        ).tuples()
    }
    aggregate_ids: dict[int, int] = {}
    for cid, snapshot_id in captures.items():
        survey = surveys[cid]
        activity = survey.activity
        actual, complete, indices = inputs[cid]
        if cid in closing and (complete is None or indices is None):
            raise ValueError("Closing survey is missing its numerical baseline")
        capture_id = session.execute(
            insert(SurveyChoiceCapture)
            .values(
                conversation_id=cid,
                mapping_input_snapshot_id=complete if cid in closing else actual,
            )
            .returning(SurveyChoiceCapture.id)
        ).scalar_one()
        aggregate_id = session.execute(
            insert(SurveyAggregateSnapshot)
            .values(
                conversation_id=cid,
                analysis_snapshot_id=snapshot_id,
                survey_choice_capture_id=capture_id,
                survey_config_id=activity.id if activity else None,
                survey_config_revision=activity.current_revision if activity else None,
                suppression_threshold=PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
                export_answers_captured=True,
            )
            .returning(SurveyAggregateSnapshot.id)
        ).scalar_one()
        aggregate_ids[cid] = aggregate_id
        if cid in closing:
            session.execute(
                insert(AnalysisSurveyChoiceCapture).values(
                    survey_aggregate_snapshot_id=aggregate_id,
                    baseline_input_snapshot_id=complete,
                )
            )
        population = populations[cid]
        _insert_exports(session, aggregate_id, survey.exports)
        for source in survey.sources:
            publish_survey_source(
                session,
                source=source,
                capture_id=capture_id,
                aggregate_id=aggregate_id,
                participants=population.local_index_by_user_id,
                closing_indices=indices if cid in closing else None,
                memberships=population.group_memberships,
            )
    return aggregate_ids


def _export_answers(
    *,
    config: SurveyConfigSnapshot,
    responses: list[SurveyResponseSnapshot],
    population: SurveyAggregatePopulation,
    project: bool,
) -> Iterator[dict[str, object]]:
    for response in responses:
        if (
            response.participant_id not in population.local_index_by_user_id
            or response.withdrawn
            or (project and not response.completed)
        ):
            continue
        base: dict[str, object] = {
            "response_id": response.response_id,
            "completed": response.completed,
            "answer_id": None,
            "question_content_id": None,
            "option_content_id": None,
            "option_selection_id": None,
            "write_in_version": None,
        }
        for question in config.questions:
            answer = response.answers_by_question_id.get(question.id)
            if answer is None or question.evaluate(answer) not in {"answered", "skipped"}:
                continue
            fields = {
                **base,
                "answer_id": answer.answer_id,
                "question_content_id": question.content_id,
            }
            if answer.option_slug_ids:
                for option in question.options:
                    selection = answer.selections.get(option.slug_id)
                    if selection is not None:
                        yield (
                            {
                                **fields,
                                "option_content_id": option.content_id,
                                "option_selection_id": selection,
                                "write_in_version": answer.write_in_versions.get(option.slug_id),
                            }
                        )
            elif not question.is_required:
                yield fields
        if response.completed:
            yield base
