from __future__ import annotations

from itertools import batched
from typing import TYPE_CHECKING

from sqlalchemy import Nullable, insert, literal, select

from agora_analysis_worker_shared.generated_models import (
    AnalysisInputBaseline,
    AnalysisSnapshot,
    AnalysisSurveyChoiceCapture,
    ProjectSurveyAnswer,
    SurveyAggregateResult,
    SurveyAggregateSnapshot,
    SurveyChoiceCapture,
    SurveyExportAnswer,
)
from agora_analysis_worker_shared.survey_aggregates import (
    PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
    SurveyChoiceAnswer,
    build_suppressed_survey_choice_results,
    prepare_survey_choice_answers,
)
from agora_analysis_worker_shared.survey_choice_capture import (
    CatalogueQuestion,
    activity_catalogue,
    completed_project_answers,
    mapping_project_surveys,
    persist_selections,
    persist_source,
    project_catalogue,
)

if TYPE_CHECKING:
    from uuid import UUID

    from sqlalchemy.orm import Session

    from agora_analysis_worker_shared.survey_aggregates import (
        SurveyAggregatePopulation,
        SurveyConfigSnapshot,
        SurveyResponseSnapshot,
    )


def persist_mapping_surveys(
    session: Session,
    *,
    configs: dict[int, SurveyConfigSnapshot],
    responses: dict[int, list[SurveyResponseSnapshot]],
    snapshots: dict[int, int],
    populations: dict[int, SurveyAggregatePopulation],
    closing: frozenset[int],
) -> dict[int, int]:
    projects = mapping_project_surveys(session, populations.keys())
    captures = {cid: snapshots[cid] for cid in populations if cid in projects or cid in configs}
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
                survey_config_id=configs[cid].id if cid in configs else None,
                survey_config_revision=configs[cid].current_revision if cid in configs else None,
                suppression_threshold=PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
                export_answers_captured=True,
            )
            .returning(SurveyAggregateSnapshot.id)
        ).scalar_one()
        aggregate_ids[cid] = aggregate_id
        if cid in closing:
            # Retain the publication guard's certificate, but no legacy selection rows.
            session.execute(
                insert(AnalysisSurveyChoiceCapture).values(
                    survey_aggregate_snapshot_id=aggregate_id,
                    baseline_input_snapshot_id=complete,
                )
            )
        population = populations[cid]
        sources: list[
            tuple[bool, int, int, list[CatalogueQuestion], list[SurveyChoiceAnswer[UUID]]]
        ] = []
        if project := projects.get(cid):
            completed = completed_project_answers(
                session, project, population.local_index_by_user_id.keys()
            )
            write_in_questions = [
                q.id for q in project.questions.values() if any(o.allows_text for o in q.options)
            ]
            if write_in_questions:
                # Only pin the opaque version for completed, counted project respondents.
                # Neither text nor participant IDs enter the numerical capture.
                answer = ProjectSurveyAnswer
                for users in batched(completed, 2000, strict=False):
                    session.execute(
                        insert(SurveyExportAnswer).from_select(
                            ["snapshot_id", "completed", "write_in_version"],
                            select(
                                literal(aggregate_id), literal(True), answer.write_in_version
                            ).where(
                                answer.project_id == project.project_id,
                                answer.user_id.in_(users),
                                answer.question_id.in_(write_in_questions),
                                answer.deleted_at.is_(None),
                                answer.write_in_version.is_not(None),
                            ),
                        )
                    )
            sources.append(
                (
                    True,
                    project.project_id,
                    project.revision,
                    project_catalogue(project),
                    [
                        SurveyChoiceAnswer(user, str(question), tuple(options))
                        for user, answers in completed.items()
                        for question, options in answers.items()
                        if options
                    ],
                )
            )
        if config := configs.get(cid):
            activity_choices = prepare_survey_choice_answers(
                config=config,
                responses=(
                    response
                    for response in responses.get(cid, [])
                    if response.participant_id in population.local_index_by_user_id
                ),
                participant_key_for=lambda user: user,
            )
            sources.append(
                (
                    False,
                    config.id,
                    config.current_revision,
                    activity_catalogue(config.questions),
                    activity_choices,
                )
            )
        for project_source, owner, revision, catalogue, answers in sources:
            ids = persist_source(
                session,
                capture_id=capture_id,
                project=project_source,
                owner_id=owner,
                revision=revision,
                catalogue=catalogue,
            )
            results = build_suppressed_survey_choice_results(
                option_slugs_by_question=option_keys(catalogue),
                answers=answers,
                group_memberships=population.group_memberships,
                suppression_threshold=PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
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
            if cid in closing and indices is not None:
                persist_selections(
                    session,
                    capture_id=capture_id,
                    ids=ids,
                    choices=(
                        SurveyChoiceAnswer(
                            indices[population.local_index_by_user_id[a.participant_key]],
                            a.question_slug_id,
                            a.option_slug_ids,
                        )
                        for a in answers
                    ),
                )
    return aggregate_ids


def option_keys(catalogue: list[CatalogueQuestion]) -> dict[str, list[str]]:
    return {q.key: [o.key for o in q.options] for q in catalogue}
