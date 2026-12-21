"""Freeze only configured survey ranking sources as part of the original QV capture."""

from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from agora_analysis_worker_shared.activity_survey_catalogue import fetch_active_survey_configs
from agora_analysis_worker_shared.survey_aggregates import SurveyChoiceAnswer
from agora_analysis_worker_shared.survey_choice_capture import (
    load_project_surveys,
    persist_selections,
    persist_source,
    survey_catalogue,
)
from sqlalchemy import Nullable, insert, select

from credit_voting_worker.generated_models import (
    Conversation,
    PrioritizationRankingChoice,
    PrioritizationRankingSource,
    SurveyAggregateOption,
    SurveyAggregateQuestion,
    SurveyChoiceCapture,
    SurveyChoiceCaptureSource,
    SurveyChoiceSelection,
    SurveyConfig,
    SurveyQuestion,
)
from credit_voting_worker.plural_activity_survey import (
    SelectedActivityQuestion,
    selected_activity_questions,
)
from credit_voting_worker.plural_config import current_configuration
from credit_voting_worker.plural_sources import (
    ActivityQuestionProvenance,
    ProjectQuestion,
    ProjectQuestionProvenance,
    RankingSource,
    SourceMatches,
    project_question_versions,
    resolve_sources,
)

if TYPE_CHECKING:
    from agora_analysis_worker_shared.survey_choice_capture import CatalogueQuestion
    from sqlalchemy.orm import Session


def capture_closing_questions(
    session: Session, *, conversation_id: int, snapshot_id: UUID, project_id: int
) -> None:
    config = current_configuration(session, conversation_id)
    if config is None or not config.enabled:
        return
    choice, source = PrioritizationRankingChoice, PrioritizationRankingSource
    selected: set[RankingSource] = set()
    for row in session.scalars(
        select(source)
        .join(choice, choice.option_id == source.option_id)
        .where(
            choice.conversation_id == conversation_id,
            choice.revision == config.revision,
            source.semantic_version.is_not(None),
        )
    ):
        if row.semantic_version is None:
            continue
        if row.activity_question_id is not None:
            selected.add(SelectedActivityQuestion(row.activity_question_id, row.semantic_version))
        elif row.project_question_id is not None and row.project_id == project_id:
            selected.add(ProjectQuestion(project_id, row.project_question_id, row.semantic_version))
    if not selected:
        return
    matches = resolve_sources(
        session=session, snapshot_id=snapshot_id, project_id=project_id, selected=selected, pins={}
    )
    capture = session.execute(
        insert(SurveyChoiceCapture)
        .values(conversation_id=conversation_id, qv_input_snapshot_id=snapshot_id)
        .returning(SurveyChoiceCapture.id)
    ).scalar_one()
    catalogues: list[tuple[bool, int, int, list[CatalogueQuestion]]] = []
    if any(isinstance(key, ProjectQuestion) for key in matches):
        project = load_project_surveys(session, [project_id])[project_id]
        catalogues.append(
            (
                True,
                project_id,
                project.revision,
                survey_catalogue(project.config.questions, project=True),
            )
        )
    owners = {
        v.version["conversationId"]
        for v in matches.values()
        if v.version["kind"] == "activity_question"
    }
    for cfg in fetch_active_survey_configs(session, owner_ids=sorted(owners)).values():
        catalogues.append((False, cfg.id, cfg.current_revision, survey_catalogue(cfg.questions)))
    for is_project, owner_id, revision, questions in catalogues:
        source_by_key = {
            q.key: (
                ProjectQuestion(project_id, q.identity, q.version)
                if isinstance(q.identity, UUID)
                else SelectedActivityQuestion(q.identity, q.version)
            )
            for q in questions
        }
        questions = [q for q in questions if source_by_key[q.key] in matches]
        ids = persist_source(
            session,
            capture_id=capture,
            project=is_project,
            owner_id=owner_id,
            revision=revision,
            catalogue=questions,
        )
        for q in questions:
            options = {
                (o.identity.int if isinstance(o.identity, UUID) else o.identity): o.key
                for o in q.options
            }
            persist_selections(
                session,
                capture_id=capture,
                ids=ids,
                choices=(
                    SurveyChoiceAnswer(index, q.key, (options[option],))
                    for index, option in matches[source_by_key[q.key]].by_ballot.items()
                ),
            )


def frozen_survey_matches(
    session: Session,
    *,
    snapshot_id: UUID,
    conversation_id: int,
    project_id: int,
    selected: set[RankingSource],
) -> dict[RankingSource, SourceMatches]:
    if not any(isinstance(s, (SelectedActivityQuestion, ProjectQuestion)) for s in selected):
        return {}
    capture, source, q = SurveyChoiceCapture, SurveyChoiceCaptureSource, SurveyAggregateQuestion
    # Recheck source authorization. Never use a current answer or eligibility link here.
    activity = {s for s in selected if isinstance(s, SelectedActivityQuestion)}
    allowed: dict[int, bool] = (
        dict(
            session.execute(
                selected_activity_questions(activity)
                .with_only_columns(
                    SurveyQuestion.id, SurveyQuestion.is_public_aggregate_suppression_enabled
                )
                .where(Conversation.id == conversation_id)
            )
            .tuples()
            .all()
        )
        if activity
        else {}
    )
    project_versions = project_question_versions(
        session=session,
        project_id=project_id,
        selected={s for s in selected if isinstance(s, ProjectQuestion)},
    )
    headers = (
        session.execute(
            select(
                q,
                source.project_id,
                q.activity_content_public_id,
                source.project_survey_revision,
                source.survey_config_revision,
                Nullable(SurveyConfig.conversation_id),
            )
            .select_from(capture)
            .join(source, source.capture_id == capture.id)
            .join(q, q.source_id == source.id)
            .outerjoin(SurveyConfig, SurveyConfig.id == source.survey_config_id)
            .where(
                capture.qv_input_snapshot_id == snapshot_id,
                capture.conversation_id == conversation_id,
            )
        )
        .tuples()
        .all()
    )
    option = SurveyAggregateOption
    labels: dict[int, list[int]] = {}
    project_questions = [q.id for q, *_ in headers if q.project_question_id is not None]
    if project_questions:
        for qid, content_id in session.execute(
            select(option.survey_aggregate_question_id, option.option_content_id)
            .where(option.survey_aggregate_question_id.in_(project_questions))
            .order_by(option.option_order)
        ).tuples():
            if content_id is not None:
                labels.setdefault(qid, []).append(content_id)
    by_id: dict[int, SourceMatches] = {}
    resolved: dict[RankingSource, SourceMatches] = {}
    for question, pid, version, revision, config_revision, owner in headers:
        key: RankingSource
        if question.project_question_id is not None and pid == project_id and revision is not None:
            key = ProjectQuestion(
                project_id, question.project_question_id, question.question_semantic_version
            )
            if key not in project_versions or version is None:
                continue
            match = SourceMatches(
                ProjectQuestionProvenance(
                    kind="project_question",
                    questionId=str(question.project_question_id),
                    semanticVersion=key.semantic_version,
                    sourceVersion=str(version),
                    optionContentIds=labels.get(question.id, []),
                    revision=revision,
                    protected=question.is_public_aggregate_suppression_enabled
                    or project_versions[key].protected,
                ),
                {},
            )
        elif (
            question.survey_question_id is not None
            and question.survey_question_id in allowed
            and owner is not None
            and config_revision is not None
        ):
            key = SelectedActivityQuestion(
                question.survey_question_id, question.question_semantic_version
            )
            match = SourceMatches(
                ActivityQuestionProvenance(
                    kind="activity_question",
                    conversationId=owner,
                    questionId=key.question_id,
                    semanticVersion=key.semantic_version,
                    contentId=str(question.activity_content_public_id),
                    revision=config_revision,
                    protected=question.is_public_aggregate_suppression_enabled
                    or allowed[key.question_id],
                ),
                {},
            )
        else:
            continue
        if key in selected:
            by_id[question.id] = resolved[key] = match
    if by_id:
        s = SurveyChoiceSelection
        for question_id, index, option_id in session.execute(
            select(s.question_id, s.participant_index, s.option_id).where(s.question_id.in_(by_id))
        ).tuples():
            by_id[question_id].by_ballot[index] = option_id
    return resolved
