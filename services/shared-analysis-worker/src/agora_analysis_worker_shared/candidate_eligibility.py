from sqlalchemy import ColumnElement, and_, func, select

from agora_analysis_worker_shared.generated_models import (
    AnalysisResultOutcomeEnum,
    OpinionGroup,
    OpinionGroupCandidate,
    OpinionGroupCandidateAssessment,
    OpinionGroupVariant,
)


def displayable_candidate_condition() -> ColumnElement[bool]:
    """Match Fastify's fetchSnapshotCandidateOptions for joined candidates and variants."""
    # Older runs could score k-means results with empty clusters.
    stored_groups = (
        select(func.count(OpinionGroup.id))
        .where(OpinionGroup.candidate_id == OpinionGroupCandidate.id)
        .correlate(OpinionGroupCandidate)
        .scalar_subquery()
    )
    return and_(
        OpinionGroupCandidate.outcome == AnalysisResultOutcomeEnum.success,
        OpinionGroupCandidateAssessment.hidden_reason.is_(None),
        OpinionGroupCandidateAssessment.selection_score.is_not(None),
        OpinionGroupVariant.group_count == stored_groups,
    )
