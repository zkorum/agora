from sqlalchemy import ColumnElement, and_, func, select

from agora_analysis_worker_shared.generated_models import (
    AnalysisResultOutcomeEnum,
    OpinionGroup,
    OpinionGroupCandidate,
    OpinionGroupCandidateAssessment,
    OpinionGroupVariant,
)


def displayable_candidate_condition(
    *,
    candidate: type[OpinionGroupCandidate] = OpinionGroupCandidate,
    assessment: type[OpinionGroupCandidateAssessment] = OpinionGroupCandidateAssessment,
    variant: type[OpinionGroupVariant] = OpinionGroupVariant,
) -> ColumnElement[bool]:
    stored_groups = (
        select(func.count(OpinionGroup.id))
        .where(OpinionGroup.candidate_id == candidate.id)
        .correlate(candidate)
        .scalar_subquery()
    )
    return and_(
        candidate.outcome == AnalysisResultOutcomeEnum.success,
        assessment.hidden_reason.is_(None),
        assessment.selection_score.is_not(None),
        variant.group_count == stored_groups,
    )
