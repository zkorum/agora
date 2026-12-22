"""Private, transient group resolution within a caller-owned repeatable read."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal, TypedDict
from uuid import UUID

from agora_analysis_worker_shared.candidate_eligibility import displayable_candidate_condition
from agora_analysis_worker_shared.generated_models import (
    AnalysisResultOutcomeEnum,
    AnalysisSnapshotResult,
    ConversationViewSnapshot,
    OpinionGroup,
    OpinionGroupCandidate,
    OpinionGroupCandidateAssessment,
    OpinionGroupUser,
    OpinionGroupVariant,
    PolisAnalysisCloseGeneration,
    PolisConversationConfig,
)
from agora_analysis_worker_shared.survey_choice_capture import load_project_surveys
from sqlalchemy import case, func, or_, select, tuple_

from credit_voting_worker.generated_models import (
    Conversation,
    ConversationType,
    QvInputBallotEligibility,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyQuestion,
    SurveyQuestionOption,
    SurveyResponse,
    User,
)
from credit_voting_worker.plural_activity_survey import (
    SelectedActivityQuestion,
    resolve_activity_survey_matches,
)

if TYPE_CHECKING:
    from collections.abc import Mapping

    from sqlalchemy.orm import Session


@dataclass(frozen=True)
class ProjectQuestion:
    project_id: int
    question_id: UUID
    semantic_version: int


@dataclass(frozen=True)
class MappingSource:
    project_id: int
    conversation_id: int


type RankingSource = ProjectQuestion | MappingSource | SelectedActivityQuestion


@dataclass(frozen=True)
class MappingSelection:
    view_id: int
    candidate_id: int


class ActivityQuestionProvenance(TypedDict):
    kind: Literal["activity_question"]
    conversationId: int
    questionId: int
    semanticVersion: int
    contentId: str
    revision: int
    protected: bool


class ProjectQuestionProvenance(TypedDict):
    kind: Literal["project_question"]
    questionId: str
    semanticVersion: int
    sourceVersion: str
    optionContentIds: list[int]
    revision: int
    protected: bool


class MappingProvenance(TypedDict):
    kind: Literal["mapping"]
    conversationId: int
    viewId: int
    candidateId: int


type SourceProvenance = ActivityQuestionProvenance | ProjectQuestionProvenance | MappingProvenance


class OmittedSource(TypedDict):
    kind: Literal["omitted"]
    # Position in the option's immutable sources. An omission records no
    # participant data and makes no claim about why a source was unavailable.
    position: int


@dataclass(frozen=True)
class SourceMatches:
    version: SourceProvenance
    by_ballot: dict[int, int] = field(repr=False)


@dataclass(frozen=True)
class ProjectQuestionVersion:
    source_version: UUID
    option_content_ids: list[int]
    revision: int
    protected: bool
    option_ids: frozenset[str]


def project_question_versions(
    *, session: Session, project_id: int, selected: set[ProjectQuestion]
) -> dict[ProjectQuestion, ProjectQuestionVersion]:
    if not selected:
        return {}
    survey = load_project_surveys(session, [project_id]).get(project_id)
    if survey is None:
        return {}
    versions: dict[ProjectQuestion, ProjectQuestionVersion] = {}
    for question in survey.config.questions:
        source = ProjectQuestion(
            project_id, UUID(question.slug_id), question.current_semantic_version
        )
        rules = question.rules
        if (
            source in selected
            and rules
            and rules.minimum == 1
            and rules.maximum == 1
            and question.constraints.get("multiple") is not True
            and "geography" not in question.constraints
            and question.content_public_id
        ):
            versions[source] = ProjectQuestionVersion(
                question.content_public_id,
                [o.content_id for o in question.options if o.content_id is not None],
                survey.revision,
                question.is_public_aggregate_suppression_enabled,
                rules.option_ids,
            )
    return versions


def _usable_mapping_candidates(project_id: int):
    """Keep request-time pinning and calculation-time acceptance on the same rules."""
    view, result, candidate = (
        ConversationViewSnapshot,
        AnalysisSnapshotResult,
        OpinionGroupCandidate,
    )
    assessment = OpinionGroupCandidateAssessment
    published_replacement = (
        select(PolisAnalysisCloseGeneration.close_id)
        .where(
            PolisAnalysisCloseGeneration.conversation_id == view.conversation_id,
            PolisAnalysisCloseGeneration.data_generation == view.close_replacement_generation,
            PolisAnalysisCloseGeneration.published_at.is_not(None),
        )
        .exists()
    )
    return (
        select(Conversation.id, view.id, candidate.id)
        .select_from(Conversation)
        .join(view, view.conversation_id == Conversation.id)
        .join(
            result,
            (result.analysis_snapshot_id == view.analysis_snapshot_id)
            & (result.opinion_group_spec_id == view.opinion_group_spec_id)
            & (result.conversation_id == Conversation.id),
        )
        .join(candidate, candidate.snapshot_result_id == result.id)
        .join(assessment, assessment.candidate_id == candidate.id)
        .join(OpinionGroupVariant, OpinionGroupVariant.id == candidate.opinion_group_variant_id)
        .where(
            Conversation.project_id == project_id,
            Conversation.conversation_type == ConversationType.polis,
            Conversation.deleted_at.is_(None),
            Conversation.is_importing.is_(False),
            Conversation.current_content_id.is_not(None),
            or_(
                view.activated_at.is_not(None) & view.close_replacement_generation.is_(None),
                published_replacement,
            ),
            result.outcome == AnalysisResultOutcomeEnum.success,
            displayable_candidate_condition(),
        )
    )


def preferred_mapping_candidates(
    *, session: Session, project_id: int, views: Mapping[int, int]
) -> dict[int, int]:
    """Choose one candidate per authorized view: preferred displayable count, then Auto."""
    if not views:
        return {}
    variant = OpinionGroupVariant
    candidate = OpinionGroupCandidate
    preferred = variant.group_count == PolisConversationConfig.preferred_opinion_group_count
    rows = session.execute(
        _usable_mapping_candidates(project_id)
        .with_only_columns(Conversation.id, candidate.id)
        .distinct(Conversation.id)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .where(tuple_(Conversation.id, ConversationViewSnapshot.id).in_(list(views.items())))
        .order_by(
            Conversation.id,
            case((preferred, 1), else_=0).desc(),
            OpinionGroupCandidateAssessment.selection_score.desc(),
            variant.group_count.desc(),
            candidate.id,
        )
    ).tuples()
    return dict(rows.all())


def _linked_ballots(snapshot_id: UUID):
    # Account IDs stay inside the join, never in the worker's result or logs.
    return (
        select(QvInputBallotEligibility.ballot_index)
        .join(User, User.id == QvInputBallotEligibility.user_id)
        .where(
            QvInputBallotEligibility.snapshot_id == snapshot_id,
            QvInputBallotEligibility.is_account_hidden.is_(False),
            User.is_deleted.is_(False),
        )
    )


def resolve_sources(
    *,
    session: Session,
    snapshot_id: UUID,
    project_id: int,
    selected: set[RankingSource],
    pins: dict[int, MappingSelection],
) -> dict[RankingSource, SourceMatches]:
    resolved: dict[RankingSource, SourceMatches] = {}
    activity_questions = resolve_activity_survey_matches(
        session=session,
        snapshot_id=snapshot_id,
        questions={s for s in selected if isinstance(s, SelectedActivityQuestion)},
    )
    for question, activity in activity_questions.items():
        resolved[question] = SourceMatches(
            {
                "kind": "activity_question",
                "conversationId": activity.conversation_id,
                "questionId": question.question_id,
                "semanticVersion": question.semantic_version,
                "contentId": str(activity.content_public_id),
                "revision": activity.survey_revision,
                "protected": activity.public_suppression_enabled,
            },
            activity.by_ballot,
        )
    project_versions = project_question_versions(
        session=session,
        project_id=project_id,
        selected={s for s in selected if isinstance(s, ProjectQuestion)},
    )
    for source, version in project_versions.items():
        resolved[source] = SourceMatches(
            {
                "kind": "project_question",
                "questionId": str(source.question_id),
                "semanticVersion": source.semantic_version,
                "sourceVersion": str(version.source_version),
                "optionContentIds": version.option_content_ids,
                "revision": version.revision,
                "protected": version.protected,
            },
            {},
        )
    if project_versions:
        rows = session.execute(
            _linked_ballots(snapshot_id)
            .add_columns(
                SurveyQuestion.project_question_id,
                SurveyAnswer.answered_question_semantic_version,
                SurveyQuestionOption.project_option_id,
            )
            .join(SurveyResponse, SurveyResponse.participant_id == User.id)
            .join(SurveyAnswer, SurveyAnswer.survey_response_id == SurveyResponse.id)
            .join(SurveyQuestion, SurveyQuestion.id == SurveyAnswer.survey_question_id)
            .join(SurveyAnswerOption, SurveyAnswerOption.survey_answer_id == SurveyAnswer.id)
            .join(
                SurveyQuestionOption,
                SurveyQuestionOption.id == SurveyAnswerOption.survey_question_option_id,
            )
            .where(
                SurveyResponse.project_id == project_id,
                SurveyResponse.withdrawn_at.is_(None),
                tuple_(
                    SurveyQuestion.project_question_id,
                    SurveyAnswer.answered_question_semantic_version,
                ).in_([(q.question_id, q.semantic_version) for q in project_versions]),
                SurveyAnswer.deleted_at.is_(None),
                SurveyAnswerOption.deleted_at.is_(None),
                SurveyAnswer.id.in_(
                    select(SurveyAnswerOption.survey_answer_id)
                    .where(SurveyAnswerOption.deleted_at.is_(None))
                    .group_by(SurveyAnswerOption.survey_answer_id)
                    .having(func.count() == 1)
                ),
            )
            .execution_options(yield_per=1000)
        ).tuples()
        for index, question_id, semantic_version, option_id in rows:
            if question_id is None or option_id is None:
                continue
            source = ProjectQuestion(project_id, question_id, semantic_version)
            if str(option_id) in project_versions[source].option_ids:
                resolved[source].by_ballot[index] = option_id.int
    resolved.update(
        _resolve_mappings(
            session=session,
            snapshot_id=snapshot_id,
            project_id=project_id,
            pins={
                cid: pin for cid, pin in pins.items() if MappingSource(project_id, cid) in selected
            },
        ).items()
    )
    return resolved


def _resolve_mappings(
    *, session: Session, snapshot_id: UUID, project_id: int, pins: Mapping[int, MappingSelection]
) -> dict[MappingSource, SourceMatches]:
    if not pins:
        return {}
    accepted = session.execute(
        _usable_mapping_candidates(project_id).where(
            tuple_(Conversation.id, ConversationViewSnapshot.id, OpinionGroupCandidate.id).in_(
                [(cid, pin.view_id, pin.candidate_id) for cid, pin in pins.items()]
            ),
        )
    ).tuples()
    results: dict[MappingSource, SourceMatches] = {}
    by_candidate: dict[int, SourceMatches] = {}
    for cid, view_id, candidate_id in accepted:
        matches = SourceMatches(
            {
                "kind": "mapping",
                "conversationId": cid,
                "viewId": view_id,
                "candidateId": candidate_id,
            },
            {},
        )
        results[MappingSource(project_id, cid)] = by_candidate[candidate_id] = matches
    if not results:
        return results
    rows = session.execute(
        _linked_ballots(snapshot_id)
        .add_columns(OpinionGroupUser.candidate_id, OpinionGroupUser.group_id)
        .join(OpinionGroupUser, OpinionGroupUser.user_id == User.id)
        .join(OpinionGroup, OpinionGroup.id == OpinionGroupUser.group_id)
        .where(
            OpinionGroupUser.candidate_id.in_(by_candidate.keys()),
            OpinionGroup.candidate_id == OpinionGroupUser.candidate_id,
        )
        .execution_options(yield_per=1000)
    ).tuples()
    for ballot, candidate_id, group_id in rows:
        by_candidate[candidate_id].by_ballot[ballot] = group_id
    return results
