from __future__ import annotations

import logging
import time
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import batched
from typing import TYPE_CHECKING, Literal, TypedDict

from psycopg.errors import SerializationFailure
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import and_, case, func, or_, select, tuple_, update
from sqlalchemy import insert as sqlalchemy_insert
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased

from agora_analysis_worker_shared.analysis_lifecycle import (
    admit_analysis_publication,
    closing_retry_ready_condition,
    current_polis_close_condition,
    current_polis_work_revision,
    finalize_closed_analysis,
    lock_current_polis_close_generation,
    vote_buffer_ready_for_analysis,
)
from agora_analysis_worker_shared.generated_models import (
    AnalysisCompressionEnum,
    AnalysisExportVoteSource,
    AnalysisFamilyEnum,
    AnalysisInputBaseline,
    AnalysisInputMode,
    AnalysisInputParticipantEligibility,
    AnalysisInputSnapshot,
    AnalysisInsufficientDataReasonEnum,
    AnalysisResultOutcomeEnum,
    AnalysisSnapshot,
    AnalysisSnapshotOpinion,
    AnalysisSnapshotResult,
    AnalysisSpec,
    AnalysisSurveyChoice,
    AnalysisSurveyChoiceCapture,
    AnalysisWorkState,
    Conversation,
    ConversationAnalysisClose,
    ConversationExportDisclosure,
    ConversationParticipant,
    ConversationType,
    ConversationViewSnapshot,
    ConversationViewSnapshotCheckpointReason,
    ConversationViewSnapshotCheckpointReasonEnum,
    ConversationViewSnapshotReasonEnum,
    Opinion,
    OpinionGroup,
    OpinionGroupCandidate,
    OpinionGroupCandidateAssessment,
    OpinionGroupCandidateOpinionMetrics,
    OpinionGroupLineage,
    OpinionGroupLineageDescriptionWork,
    OpinionGroupLineageScope,
    OpinionGroupOpinionStats,
    OpinionGroupSpec,
    OpinionGroupUser,
    OpinionGroupVariant,
    OpinionModeration,
    OpinionModerationAction,
    PolisAnalysisClose,
    PolisConversationConfig,
    PremiumFeatureEntitlement,
    ProjectOrganizationOwnership,
    RealtimeEventOutbox,
    SurveyAggregateOption,
    SurveyAggregateQuestion,
    SurveyAggregateResult,
    SurveyAggregateSnapshot,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyConfig,
    SurveyExportAnswer,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyQuestionOptionContent,
    SurveyResponse,
    User,
    Vote,
    VoteContent,
    VoteEnumSimple,
)
from agora_analysis_worker_shared.generated_models import (
    PremiumFeature as PremiumFeatureEnum,
)
from agora_analysis_worker_shared.input_snapshot import (
    OpinionInputRow,
    PreparedInputSnapshot,
    VoteInputRow,
    encode_numerical_analysis_input,
)
from agora_analysis_worker_shared.lineage_matching import (
    NewLineageGroup,
    PreviousLineageGroup,
    RepresentativeOpinionKey,
    exact_matching_lineage_ids,
    match_lineages_by_representative_opinions,
)
from agora_analysis_worker_shared.opinion_eligibility import current_opinion_source_condition
from agora_analysis_worker_shared.retained_inputs import (
    AnalysisResultInput,
    AnalysisSourceCounts,
    AnalysisViewCounters,
    ClosingAnalysisResultInput,
    LiveAnalysisResultInput,
    PreparedAnalysisBaseline,
    RetainedAnalysisInput,
    parse_retained_analysis_input,
    prepare_analysis_baseline,
    prepare_closing_analysis_input,
    prepare_closing_analysis_result_input,
)
from agora_analysis_worker_shared.survey_aggregates import (
    PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
    SurveyAggregateBuildResult,
    SurveyAggregateGroupMembership,
    SurveyAggregatePopulation,
    SurveyAnswerSnapshot,
    SurveyChoiceAnswer,
    SurveyConfigSnapshot,
    SurveyOptionSnapshot,
    SurveyQuestionSnapshot,
    SurveyResponseSnapshot,
    build_suppressed_survey_choice_aggregates,
    build_suppressed_survey_choice_results,
    is_survey_response_complete_valid,
    prepare_survey_choice_answers,
)

STRING_OBJECT_DICT_ADAPTER = TypeAdapter(dict[str, object])
PARTICIPANT_MILESTONE_SEEDS = (2,)
PREMIUM_ANALYSIS_FEATURE = PremiumFeatureEnum.analysis_variants
VOTE_MILESTONE_SEEDS: tuple[int, ...] = ()
MILESTONE_MULTIPLIERS = ((1, 1), (25, 10), (5, 1))
POSTGRES_INSERT_BIND_PARAM_LIMIT = 60_000
log = logging.getLogger(__name__)
type _LineageDecisionAction = Literal["reuse", "create"]
type _LineageDecisionReason = Literal[
    "exact_representative_opinion_match",
    "no_previous_lineage_groups",
    "no_exact_representative_opinion_match",
]

if TYPE_CHECKING:
    from collections.abc import Iterator, Mapping

    from sqlalchemy import Engine
    from sqlalchemy.sql.elements import ColumnElement

    from agora_analysis_worker_shared.analysis_compute import (
        ComputedAnalysisBundle,
        ComputedGroupOpinionStats,
        ComputedOpinionGroup,
        ComputedOpinionGroupCandidate,
        JsonObject,
    )


@dataclass(frozen=True)
class ClaimedWorkItem:
    id: int
    conversation_id: int
    conversation_slug_id: str
    opinion_group_spec_id: int
    data_generation: int
    attempt_count: int
    lease_token: str
    persisted_analysis_snapshot_id: int | None
    uses_closing_inputs: bool = False


@dataclass(frozen=True)
class ClaimedInputBatch:
    claims: list[ClaimedWorkItem]
    inputs_by_conversation_id: dict[int, AnalysisInputSources]


@dataclass(frozen=True)
class AnalysisInputRows:
    opinions: list[OpinionInputRow]
    votes: list[VoteInputRow]


@dataclass(frozen=True)
class AnalysisInputSources:
    effective: AnalysisInputRows
    complete: AnalysisInputRows
    source_counts: AnalysisSourceCounts


@dataclass(frozen=True)
class StoredInputSnapshot:
    id: int
    conversation_id: int
    data_generation: int
    input_hash: str


@dataclass(frozen=True)
class LeaseExtensionResult:
    extended_work_state_ids: list[int]

    @property
    def extended_count(self) -> int:
        return len(self.extended_work_state_ids)


@dataclass(frozen=True)
class PersistComputedAnalysisResult:
    ai_description_work_conversation_ids: list[int]
    ai_description_work_view_snapshot_ids: list[int]
    checkpoint_activation_context: CheckpointActivationContext | None
    pending_close_conversation_ids: tuple[int, ...] = ()


class AnalysisWorkStatePersistenceError(RuntimeError):
    pass


class LineageAssignmentInvariantError(AnalysisWorkStatePersistenceError):
    pass


class _GroupOpinionStatsInsertBase(TypedDict):
    group_id: int
    analysis_snapshot_opinion_id: int
    num_agrees: int
    num_disagrees: int
    num_passes: int


class _GroupOpinionStatsInsertWithoutRepresentative(_GroupOpinionStatsInsertBase):
    representative_agreement_type: None
    representative_probability_agreement: None
    representative_number_agreement: None
    raw_repness: None


class _GroupOpinionStatsInsertWithRepresentative(_GroupOpinionStatsInsertBase):
    representative_agreement_type: VoteEnumSimple
    representative_probability_agreement: float
    representative_number_agreement: int
    raw_repness: JsonObject


_GroupOpinionStatsInsertValue = (
    _GroupOpinionStatsInsertWithoutRepresentative | _GroupOpinionStatsInsertWithRepresentative
)


class _CheckpointReasonInsertValue(TypedDict):
    conversation_view_snapshot_id: int
    conversation_id: int
    opinion_group_spec_id: int
    reason: ConversationViewSnapshotCheckpointReasonEnum
    group_count: int | None
    previous_group_count: int | None
    participant_count: int | None
    participant_milestone: int | None
    vote_count: int | None
    vote_milestone: int | None
    created_at: datetime


class _LineageDescriptionWorkInsertValue(TypedDict):
    lineage_id: int
    conversation_id: int
    source_candidate_id: int


def _max_rows_per_insert(*, column_count: int) -> int:
    return max(1, POSTGRES_INSERT_BIND_PARAM_LIMIT // column_count)


def _iter_chunks[T](values: list[T], *, chunk_size: int) -> Iterator[list[T]]:
    for start in range(0, len(values), chunk_size):
        yield values[start : start + chunk_size]


def _checkpoint_reason_insert_value(
    *,
    conversation_view_snapshot_id: int,
    conversation_id: int,
    opinion_group_spec_id: int,
    reason: ConversationViewSnapshotCheckpointReasonEnum,
    group_count: int | None = None,
    previous_group_count: int | None = None,
    participant_count: int | None = None,
    participant_milestone: int | None = None,
    vote_count: int | None = None,
    vote_milestone: int | None = None,
) -> _CheckpointReasonInsertValue:
    return {
        "conversation_view_snapshot_id": conversation_view_snapshot_id,
        "conversation_id": conversation_id,
        "opinion_group_spec_id": opinion_group_spec_id,
        "reason": reason,
        "group_count": group_count,
        "previous_group_count": previous_group_count,
        "participant_count": participant_count,
        "participant_milestone": participant_milestone,
        "vote_count": vote_count,
        "vote_milestone": vote_milestone,
        "created_at": datetime.now(UTC),
    }


def _format_claims_for_log(claims: list[ClaimedWorkItem]) -> str:
    return ", ".join(
        f"{claim.conversation_slug_id}(id={claim.conversation_id},spec={claim.opinion_group_spec_id},gen={claim.data_generation})"
        for claim in claims
    )


def _work_state_ids_for_claims(*, claims: list[ClaimedWorkItem]) -> list[int]:
    return sorted({claim.id for claim in claims})


def _work_state_claim_pairs(*, claims: list[ClaimedWorkItem]) -> list[tuple[int, str]]:
    return sorted({(claim.id, claim.lease_token) for claim in claims})


def _work_state_generation_case(*, claims: list[ClaimedWorkItem]) -> object:
    return case(
        {claim.id: claim.data_generation for claim in claims},
        value=AnalysisWorkState.id,
    )


def _lock_owned_work_states(*, session: Session, claims: list[ClaimedWorkItem]) -> set[int]:
    if not claims:
        return set()

    generation = _work_state_generation_case(claims=claims)
    rows = session.execute(
        select(AnalysisWorkState.id)
        .where(
            and_(
                AnalysisWorkState.id.in_(_work_state_ids_for_claims(claims=claims)),
                tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
                    _work_state_claim_pairs(claims=claims)
                ),
                AnalysisWorkState.running_data_generation == generation,
            )
        )
        .order_by(AnalysisWorkState.id)
        .with_for_update(of=AnalysisWorkState)
    ).all()
    return {row.id for row in rows}


def _ensure_owned_work_states_locked(*, session: Session, claims: list[ClaimedWorkItem]) -> None:
    try:
        locked_ids = _lock_owned_work_states(session=session, claims=claims)
    except OperationalError as error:
        if not isinstance(error.orig, SerializationFailure):
            raise
        # A concurrent lease change invalidates this publication's read snapshot.
        raise AnalysisWorkStatePersistenceError(
            "Analysis work state is no longer active in this publication snapshot"
        ) from error
    # Lock waits can outlive the lease. PostgreSQL now() would still report the
    # transaction's start time, so check its wall clock in a subsequent statement.
    clock = (
        func.clock_timestamp()
        if session.get_bind().dialect.name == "postgresql"
        else func.current_timestamp()
    )
    active_ids = set(
        session.scalars(
            select(AnalysisWorkState.id).where(
                AnalysisWorkState.id.in_(locked_ids),
                AnalysisWorkState.lease_expires_at > clock,
            )
        )
    )
    expected_ids = set(_work_state_ids_for_claims(claims=claims))
    if active_ids == expected_ids:
        return

    missing_ids = sorted(expected_ids - active_ids)
    msg = f"analysis work claim no longer active before persistence ids={missing_ids}"
    raise AnalysisWorkStatePersistenceError(msg)


def _format_representative_opinions_for_log(
    representative_opinions: frozenset[RepresentativeOpinionKey],
) -> str:
    limit = 12
    values = sorted(representative_opinions)
    head = values[:limit]
    suffix = "" if len(values) <= limit else f", ... +{len(values) - limit}"
    return (
        ",".join(f"{opinion_id}:{agreement_type}" for opinion_id, agreement_type in head) + suffix
    )


def _format_lineage_ids_for_log(lineage_ids: tuple[int, ...]) -> str:
    if not lineage_ids:
        return "none"
    return ",".join(str(lineage_id) for lineage_id in lineage_ids)


def _format_previous_candidate_ids_for_log(previous_groups: list[PreviousLineageGroup]) -> str:
    candidate_ids = sorted(
        {
            previous_group.candidate_id
            for previous_group in previous_groups
            if previous_group.candidate_id is not None
        }
    )
    if not candidate_ids:
        return "none"
    return ",".join(str(candidate_id) for candidate_id in candidate_ids)


def _duplicate_group_opinion_stat_keys(
    values: list[_GroupOpinionStatsInsertValue],
) -> list[tuple[int, int, int]]:
    counts: Counter[tuple[int, int]] = Counter()
    for value in values:
        counts[(value["group_id"], value["analysis_snapshot_opinion_id"])] += 1

    return [
        (group_id, snapshot_opinion_id, count)
        for (group_id, snapshot_opinion_id), count in counts.items()
        if count > 1
    ]


def _invalid_representative_group_opinion_stat_count(
    values: list[_GroupOpinionStatsInsertValue],
) -> int:
    representative_fields = (
        "representative_agreement_type",
        "representative_probability_agreement",
        "representative_number_agreement",
        "raw_repness",
    )
    invalid_count = 0
    for value in values:
        populated_count = sum(value.get(field) is not None for field in representative_fields)
        if populated_count not in (0, len(representative_fields)):
            invalid_count += 1
    return invalid_count


def _group_opinion_stats_insert_value(
    *,
    group_id: int,
    analysis_snapshot_opinion_id: int,
    opinion_stats: ComputedGroupOpinionStats,
) -> _GroupOpinionStatsInsertValue:
    representative = opinion_stats.representative_opinion
    if representative is None:
        without_representative_value: _GroupOpinionStatsInsertWithoutRepresentative = {
            "group_id": group_id,
            "analysis_snapshot_opinion_id": analysis_snapshot_opinion_id,
            "num_agrees": opinion_stats.num_agrees,
            "num_disagrees": opinion_stats.num_disagrees,
            "num_passes": opinion_stats.num_passes,
            "representative_agreement_type": None,
            "representative_probability_agreement": None,
            "representative_number_agreement": None,
            "raw_repness": None,
        }
        return without_representative_value

    with_representative_value: _GroupOpinionStatsInsertWithRepresentative = {
        "group_id": group_id,
        "analysis_snapshot_opinion_id": analysis_snapshot_opinion_id,
        "num_agrees": opinion_stats.num_agrees,
        "num_disagrees": opinion_stats.num_disagrees,
        "num_passes": opinion_stats.num_passes,
        "representative_agreement_type": representative.agreement_type,
        "representative_probability_agreement": representative.probability_agreement,
        "representative_number_agreement": representative.num_agreement,
        "raw_repness": representative.raw_repness,
    }
    return with_representative_value


@dataclass(frozen=True)
class OpinionGroupVariantRecord:
    id: int
    opinion_group_spec_id: int
    group_count: int


@dataclass(frozen=True)
class _CheckpointCandidateOption:
    conversation_id: int
    opinion_group_spec_id: int
    snapshot_id: int
    candidate_id: int
    group_count: int
    selection_score: float | None
    data_generation: int
    created_at: datetime


@dataclass(frozen=True)
class _ArtifactCandidateOption:
    candidate_id: int
    group_count: int
    selection_score: float | None


@dataclass(frozen=True)
class _ConversationViewSnapshotState:
    conversation_content_id: int | None
    ai_labeling_enabled: bool
    is_closed: bool
    preferred_opinion_group_count: int | None
    is_finalized: bool = False


@dataclass(frozen=True)
class _PreviousSelectedViewSnapshot:
    is_closed: bool
    group_count: int


@dataclass(frozen=True)
class _PersistedConversationViewSnapshot:
    view_snapshot_id: int
    selected_candidate: _CheckpointCandidateOption | None
    conversation_state: _ConversationViewSnapshotState
    opinion_count: int
    vote_count: int
    participant_count: int


@dataclass(frozen=True)
class _ExistingCheckpointReason:
    conversation_view_snapshot_id: int
    conversation_id: int
    opinion_group_spec_id: int
    reason: ConversationViewSnapshotCheckpointReasonEnum
    group_count: int | None
    participant_milestone: int | None
    vote_milestone: int | None


@dataclass(frozen=True)
class CheckpointActivationContext:
    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot]
    current_options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]]


@dataclass(frozen=True)
class OpinionGroupSpecRecord:
    id: int
    min_clusterable_participants: int
    min_votes_per_participant: int
    max_group_count: int


@dataclass(frozen=True)
class OpinionGroupConfigRecord:
    spec: OpinionGroupSpecRecord
    variants: list[OpinionGroupVariantRecord]


@dataclass(frozen=True)
class _NewGroupForLineage:
    conversation_id: int
    conversation_slug_id: str
    candidate_id: int
    opinion_group_variant_id: int
    scope_id: int
    key: str
    representative_opinions: frozenset[RepresentativeOpinionKey]


def _current_analysis_generation_subquery() -> ColumnElement[int]:
    return (
        select(current_polis_work_revision())
        .select_from(Conversation)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .where(Conversation.id == AnalysisWorkState.conversation_id)
        .correlate(AnalysisWorkState)
        .scalar_subquery()
    )


def claim_work_items_batch(
    engine: Engine,
    *,
    worker_id: str,
    conversation_ids: list[int],
    lease_ttl_seconds: int,
    limit: int,
    analysis_engine_epoch: int,
) -> list[ClaimedWorkItem]:
    with Session(engine) as session:
        claims = _claim_work_items_batch(
            session,
            worker_id=worker_id,
            conversation_ids=conversation_ids,
            lease_ttl_seconds=lease_ttl_seconds,
            limit=limit,
            analysis_engine_epoch=analysis_engine_epoch,
        )
        session.commit()
    return claims


def claim_work_items_and_fetch_inputs_batch(
    engine: Engine,
    *,
    worker_id: str,
    conversation_ids: list[int],
    lease_ttl_seconds: int,
    limit: int,
    analysis_engine_epoch: int,
) -> ClaimedInputBatch:
    started_at = time.perf_counter()
    log.info(
        "[MathUpdaterDB] Claiming analysis work conversation_ids=%s",
        conversation_ids,
    )
    with Session(engine) as session:
        session.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        claims = _claim_work_items_batch(
            session,
            worker_id=worker_id,
            conversation_ids=conversation_ids,
            lease_ttl_seconds=lease_ttl_seconds,
            limit=limit,
            analysis_engine_epoch=analysis_engine_epoch,
        )
        log.info(
            "[MathUpdaterDB] Loading vote inputs claimed=%d claim_ms=%.1f",
            len(claims),
            (time.perf_counter() - started_at) * 1000,
        )
        input_started_at = time.perf_counter()
        inputs = fetch_analysis_input_sources_batch(
            session,
            conversation_ids=[
                claim.conversation_id
                for claim in claims
                if not claim.uses_closing_inputs and claim.persisted_analysis_snapshot_id is None
            ],
        )
        log.info(
            "[MathUpdaterDB] Committing analysis claims conversations=%d rows=%d input_ms=%.1f",
            len(inputs),
            sum(len(source.complete.votes) for source in inputs.values()),
            (time.perf_counter() - input_started_at) * 1000,
        )
        session.commit()

    return ClaimedInputBatch(
        claims=claims,
        inputs_by_conversation_id=inputs,
    )


def _claim_work_items_batch(
    session: Session,
    *,
    worker_id: str,
    conversation_ids: list[int],
    lease_ttl_seconds: int,
    limit: int,
    analysis_engine_epoch: int,
) -> list[ClaimedWorkItem]:
    if not conversation_ids or limit <= 0:
        return []

    conversation_ids_to_claim = list(dict.fromkeys(conversation_ids))[:limit]
    lease_expires_at = datetime.now(UTC) + timedelta(seconds=lease_ttl_seconds)
    running_work_state = aliased(AnalysisWorkState)

    claims: list[ClaimedWorkItem] = []
    for conversation_id in conversation_ids_to_claim:
        current_generation = current_polis_work_revision()
        active_running_work_exists = (
            select(running_work_state.id)
            .where(
                and_(
                    running_work_state.conversation_id == AnalysisWorkState.conversation_id,
                    running_work_state.running_data_generation.is_not(None),
                    running_work_state.lease_expires_at >= func.now(),
                )
            )
            .exists()
        )
        resume_condition = and_(
            AnalysisWorkState.uses_closing_inputs.is_(False),
            AnalysisWorkState.running_data_generation.is_not(None),
            AnalysisWorkState.persisted_analysis_snapshot_id.is_not(None),
            or_(
                AnalysisWorkState.lease_token.is_(None),
                AnalysisWorkState.lease_expires_at < func.now(),
            ),
        )
        expired_unpersisted_condition = and_(
            AnalysisWorkState.running_data_generation.is_not(None),
            AnalysisWorkState.persisted_analysis_snapshot_id.is_(None),
            AnalysisWorkState.lease_expires_at < func.now(),
        )
        fresh_condition = and_(
            or_(
                AnalysisWorkState.running_data_generation.is_(None),
                expired_unpersisted_condition,
            ),
            AnalysisWorkState.persisted_analysis_snapshot_id.is_(None),
            current_generation > AnalysisWorkState.last_completed_data_generation,
            ~active_running_work_exists,
            or_(
                Conversation.is_closed.is_(False),
                closing_retry_ready_condition(data_generation=current_generation),
            ),
            or_(
                and_(Conversation.is_closed.is_(True), Conversation.closed_finalized_at.is_(None)),
                AnalysisWorkState.non_retryable_generation.is_(None),
                current_generation > AnalysisWorkState.non_retryable_generation,
                analysis_engine_epoch
                > func.coalesce(
                    AnalysisWorkState.non_retryable_analysis_engine_epoch,
                    0,
                ),
            ),
        )
        claimable_query = (
            select(
                AnalysisWorkState,
                Conversation,
                current_generation.label("data_generation"),
            )
            .join(Conversation, Conversation.id == AnalysisWorkState.conversation_id)
            .join(
                PolisConversationConfig,
                PolisConversationConfig.id == Conversation.polis_config_id,
            )
            .where(
                and_(
                    AnalysisWorkState.conversation_id == conversation_id,
                    Conversation.current_content_id.is_not(None),
                    Conversation.is_importing.is_(False),
                    Conversation.conversation_type == ConversationType.polis,
                    Conversation.deleted_at.is_(None),
                    vote_buffer_ready_for_analysis(),
                    or_(resume_condition, fresh_condition),
                )
            )
            .order_by(
                case((resume_condition, 0), else_=1),
                AnalysisWorkState.updated_at.asc(),
                AnalysisWorkState.id,
            )
            .limit(1)
            .with_for_update(of=AnalysisWorkState, skip_locked=True)
        )
        claimable_row = session.execute(claimable_query).first()
        if claimable_row is None:
            continue

        work_state, conversation, analysis_data_generation = claimable_row
        is_resume_claim = (
            work_state.running_data_generation is not None
            and work_state.persisted_analysis_snapshot_id is not None
        )

        if is_resume_claim:
            data_generation = work_state.running_data_generation
            persisted_analysis_snapshot_id = work_state.persisted_analysis_snapshot_id
            if data_generation is None or persisted_analysis_snapshot_id is None:
                log.warning(
                    "[MathUpdaterDB] Skipping inconsistent persisted resume claim "
                    "work_state_id=%d conversation_id=%d",
                    work_state.id,
                    work_state.conversation_id,
                )
                continue

            lease_token = f"{worker_id}:{uuid.uuid4()}"
            work_state.lease_owner = worker_id
            work_state.lease_token = lease_token
            work_state.lease_expires_at = lease_expires_at
            work_state.updated_at = datetime.now(UTC)
            session.flush()

            claims.append(
                ClaimedWorkItem(
                    id=work_state.id,
                    conversation_id=work_state.conversation_id,
                    conversation_slug_id=conversation.slug_id,
                    opinion_group_spec_id=work_state.opinion_group_spec_id,
                    data_generation=data_generation,
                    attempt_count=work_state.attempt_count,
                    lease_token=lease_token,
                    persisted_analysis_snapshot_id=persisted_analysis_snapshot_id,
                )
            )
            continue

        data_generation = analysis_data_generation
        lease_token = f"{worker_id}:{uuid.uuid4()}"
        attempt_count = (
            work_state.attempt_count + 1 if work_state.attempt_generation == data_generation else 1
        )
        work_state.running_data_generation = data_generation
        work_state.persisted_analysis_snapshot_id = None
        work_state.dirty_since = None
        work_state.attempt_generation = data_generation
        work_state.attempt_count = attempt_count
        work_state.lease_owner = worker_id
        work_state.lease_token = lease_token
        work_state.lease_expires_at = lease_expires_at
        work_state.updated_at = datetime.now(UTC)
        session.flush()

        claims.append(
            ClaimedWorkItem(
                id=work_state.id,
                conversation_id=work_state.conversation_id,
                conversation_slug_id=conversation.slug_id,
                opinion_group_spec_id=work_state.opinion_group_spec_id,
                data_generation=data_generation,
                attempt_count=attempt_count,
                lease_token=lease_token,
                persisted_analysis_snapshot_id=None,
                uses_closing_inputs=work_state.uses_closing_inputs,
            )
        )

    return claims


def complete_non_processable_work_items_batch(
    engine: Engine,
    *,
    conversation_ids: list[int],
) -> list[int]:
    if not conversation_ids:
        return []

    unique_conversation_ids = sorted(set(conversation_ids))
    current_generation = _current_analysis_generation_subquery()
    conversation_current_content_id = (
        select(Conversation.current_content_id)
        .where(Conversation.id == AnalysisWorkState.conversation_id)
        .scalar_subquery()
    )
    conversation_type = (
        select(Conversation.conversation_type)
        .where(Conversation.id == AnalysisWorkState.conversation_id)
        .scalar_subquery()
    )
    query = (
        update(AnalysisWorkState)
        .where(
            and_(
                AnalysisWorkState.conversation_id.in_(unique_conversation_ids),
                AnalysisWorkState.lease_token.is_(None),
                or_(
                    AnalysisWorkState.running_data_generation.is_(None),
                    AnalysisWorkState.persisted_analysis_snapshot_id.is_not(None),
                ),
                or_(
                    conversation_current_content_id.is_(None),
                    conversation_type != ConversationType.polis,
                ),
                or_(
                    current_generation > AnalysisWorkState.last_completed_data_generation,
                    AnalysisWorkState.dirty_since.is_not(None),
                ),
            )
        )
        .values(
            last_completed_data_generation=func.greatest(
                AnalysisWorkState.last_completed_data_generation,
                func.coalesce(
                    current_generation,
                    AnalysisWorkState.running_data_generation,
                    AnalysisWorkState.last_completed_data_generation,
                ),
            ),
            running_data_generation=None,
            persisted_analysis_snapshot_id=None,
            dirty_since=None,
            non_retryable_generation=None,
            non_retryable_analysis_engine_epoch=None,
            lease_owner=None,
            lease_token=None,
            lease_expires_at=None,
            last_error_code=None,
            last_error_message=None,
            updated_at=func.now(),
        )
        .returning(AnalysisWorkState.conversation_id)
    )

    with Session(engine) as session:
        rows = session.execute(query).all()
        session.commit()

    return sorted({row.conversation_id for row in rows})


def extend_postgres_leases(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    lease_ttl_seconds: int,
) -> LeaseExtensionResult:
    if not claims:
        return LeaseExtensionResult(extended_work_state_ids=[])

    lease_expires_at = datetime.now(UTC) + timedelta(seconds=lease_ttl_seconds)
    locked_work_states = (
        select(AnalysisWorkState.id)
        .where(
            and_(
                AnalysisWorkState.id.in_(_work_state_ids_for_claims(claims=claims)),
                tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
                    _work_state_claim_pairs(claims=claims)
                ),
                AnalysisWorkState.running_data_generation
                == _work_state_generation_case(claims=claims),
            )
        )
        .order_by(AnalysisWorkState.id)
        .with_for_update(skip_locked=True, of=AnalysisWorkState)
        .cte("locked_work_states")
    )

    with Session(engine) as session:
        rows = session.execute(
            update(AnalysisWorkState)
            .where(AnalysisWorkState.id.in_(select(locked_work_states.c.id)))
            .values(lease_expires_at=lease_expires_at, updated_at=func.now())
            .returning(AnalysisWorkState.id)
        ).all()
        session.commit()
    return LeaseExtensionResult(extended_work_state_ids=sorted(row.id for row in rows))


def recover_expired_running_work(engine: Engine) -> list[int]:
    persisted_query = select(AnalysisWorkState.conversation_id).where(
        and_(
            AnalysisWorkState.running_data_generation.is_not(None),
            AnalysisWorkState.persisted_analysis_snapshot_id.is_not(None),
            AnalysisWorkState.lease_expires_at < func.now(),
        )
    )
    non_persisted_query = (
        update(AnalysisWorkState)
        .where(
            and_(
                AnalysisWorkState.running_data_generation.is_not(None),
                AnalysisWorkState.persisted_analysis_snapshot_id.is_(None),
                AnalysisWorkState.lease_expires_at < func.now(),
            )
        )
        .values(
            running_data_generation=None,
            persisted_analysis_snapshot_id=None,
            lease_owner=None,
            lease_token=None,
            lease_expires_at=None,
            updated_at=func.now(),
        )
        .returning(AnalysisWorkState.conversation_id)
    )

    with Session(engine) as session:
        persisted_rows = session.execute(persisted_query).all()
        rows = session.execute(non_persisted_query).all()
        session.commit()
    return sorted(
        {row.conversation_id for row in rows} | {row.conversation_id for row in persisted_rows}
    )


def fetch_claimable_work_conversation_ids(
    engine: Engine,
    *,
    limit: int,
    analysis_engine_epoch: int,
) -> list[int]:
    current_generation = current_polis_work_revision()
    query = (
        select(AnalysisWorkState.conversation_id)
        .join(Conversation, Conversation.id == AnalysisWorkState.conversation_id)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .where(
            and_(
                Conversation.current_content_id.is_not(None),
                Conversation.is_importing.is_(False),
                Conversation.deleted_at.is_(None),
                vote_buffer_ready_for_analysis(),
                or_(
                    Conversation.is_closed.is_(False),
                    closing_retry_ready_condition(data_generation=current_generation),
                ),
                current_generation > AnalysisWorkState.last_completed_data_generation,
                or_(
                    AnalysisWorkState.running_data_generation.is_(None),
                    AnalysisWorkState.lease_expires_at < func.now(),
                ),
                or_(
                    and_(
                        Conversation.is_closed.is_(True), Conversation.closed_finalized_at.is_(None)
                    ),
                    AnalysisWorkState.non_retryable_generation.is_(None),
                    current_generation > AnalysisWorkState.non_retryable_generation,
                    analysis_engine_epoch
                    > func.coalesce(
                        AnalysisWorkState.non_retryable_analysis_engine_epoch,
                        0,
                    ),
                ),
            )
        )
        .order_by(AnalysisWorkState.updated_at.asc(), AnalysisWorkState.id)
        .limit(limit)
    )

    with Session(engine) as session:
        rows = session.execute(query).all()
    return [row.conversation_id for row in rows]


def fetch_analysis_input_sources_batch(
    session: Session,
    *,
    conversation_ids: list[int],
) -> dict[int, AnalysisInputSources]:
    """Read both projections together; the caller owns transaction/isolation."""
    if not conversation_ids:
        return {}

    inputs = {
        conversation_id: AnalysisInputSources(
            effective=AnalysisInputRows(opinions=[], votes=[]),
            complete=AnalysisInputRows(opinions=[], votes=[]),
            source_counts=AnalysisSourceCounts(vote_count=0, participant_count=0),
        )
        for conversation_id in conversation_ids
    }
    catalogue = session.execute(
        select(
            Opinion.conversation_id,
            PolisConversationConfig.analysis_data_generation,
            Opinion.id,
            Opinion.current_content_id,
            OpinionModeration.id.label("moderation_id"),
        )
        .join(Conversation, Conversation.id == Opinion.conversation_id)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .outerjoin(User, User.id == Opinion.author_id)
        .outerjoin(
            OpinionModeration,
            and_(
                OpinionModeration.opinion_id == Opinion.id,
                OpinionModeration.deleted_at.is_(None),
            ),
        )
        .where(
            Opinion.conversation_id.in_(conversation_ids),
            current_opinion_source_condition(),
        )
        .order_by(Opinion.conversation_id, Opinion.id)
    )
    for row in catalogue:
        opinion = OpinionInputRow(
            conversation_id=row.conversation_id,
            data_generation=row.analysis_data_generation,
            opinion_id=row.id,
            opinion_content_id=row.current_content_id,
        )
        inputs[row.conversation_id].complete.opinions.append(opinion)
        if row.moderation_id is None:
            inputs[row.conversation_id].effective.opinions.append(opinion)

    voter = aliased(User)
    query = (
        select(
            Opinion.conversation_id,
            PolisConversationConfig.analysis_data_generation,
            Vote.author_id,
            Vote.participant_id,
            Opinion.id.label("opinion_id"),
            Opinion.current_content_id.label("opinion_content_id"),
            VoteContent.id.label("vote_revision_id"),
            VoteContent.vote,
            OpinionModeration.id.label("moderation_id"),
        )
        .select_from(Vote)
        .join(VoteContent, VoteContent.id == Vote.current_content_id)
        .join(Opinion, Opinion.id == Vote.opinion_id)
        .join(Conversation, Conversation.id == Opinion.conversation_id)
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .outerjoin(User, User.id == Opinion.author_id)
        .join(voter, and_(voter.id == Vote.author_id, voter.is_deleted.is_(False)))
        .join(
            ConversationParticipant,
            and_(
                ConversationParticipant.id == Vote.participant_id,
                ConversationParticipant.conversation_id == Opinion.conversation_id,
                ConversationParticipant.user_id == Vote.author_id,
            ),
        )
        .outerjoin(
            OpinionModeration,
            and_(
                OpinionModeration.opinion_id == Vote.opinion_id,
                OpinionModeration.deleted_at.is_(None),
            ),
        )
        .where(
            and_(
                Opinion.conversation_id.in_(conversation_ids),
                current_opinion_source_condition(),
                Vote.current_content_id.is_not(None),
            )
        )
        .order_by(Opinion.conversation_id, Vote.author_id, Opinion.id)
    )

    rows = session.execute(query).all()
    if not rows:
        return inputs
    configs_by_conversation_id = _fetch_active_survey_configs(
        session, conversation_ids=conversation_ids, required_for_analysis_only=True
    )
    gated_conversation_ids = list(configs_by_conversation_id)
    responses_by_conversation_id = _fetch_survey_responses(
        session,
        conversation_ids=gated_conversation_ids,
        analysis_voters_only=True,
    )
    eligible_participant_ids_by_conversation_id = {
        conversation_id: {
            response.participant_id
            for response in responses_by_conversation_id.get(conversation_id, [])
            if is_survey_response_complete_valid(
                config=configs_by_conversation_id[conversation_id], response=response
            )
        }
        for conversation_id in gated_conversation_ids
    }

    vote_counts: Counter[int] = Counter()
    participants_by_conversation_id: dict[int, set[uuid.UUID]] = {}
    for row in rows:
        vote_counts[row.conversation_id] += 1
        participants_by_conversation_id.setdefault(row.conversation_id, set()).add(row.author_id)
        eligible_participant_ids = eligible_participant_ids_by_conversation_id.get(
            row.conversation_id
        )
        if eligible_participant_ids is not None and row.author_id not in eligible_participant_ids:
            continue
        vote = VoteInputRow(
            conversation_id=row.conversation_id,
            data_generation=row.analysis_data_generation,
            user_id=row.author_id,
            participant_id=row.participant_id,
            opinion_id=row.opinion_id,
            opinion_content_id=row.opinion_content_id,
            vote=row.vote.value,
            vote_revision_id=row.vote_revision_id,
        )
        inputs[row.conversation_id].complete.votes.append(vote)
        if row.moderation_id is None:
            inputs[row.conversation_id].effective.votes.append(vote)

    return {
        conversation_id: AnalysisInputSources(
            effective=source.effective,
            complete=source.complete,
            source_counts=AnalysisSourceCounts(
                vote_count=vote_counts[conversation_id],
                participant_count=len(participants_by_conversation_id.get(conversation_id, set())),
            ),
        )
        for conversation_id, source in inputs.items()
    }


class InputParticipantEligibilityInsert(TypedDict):
    input_snapshot_id: int
    participant_index: int
    user_id: uuid.UUID
    is_account_hidden: bool


def upsert_input_snapshots_batch(
    engine: Engine,
    *,
    snapshots: list[PreparedInputSnapshot],
) -> dict[int, StoredInputSnapshot]:
    if not snapshots:
        return {}

    snapshot_keys = [
        (snapshot.conversation_id, snapshot.data_generation, snapshot.input_hash)
        for snapshot in snapshots
    ]
    existing_query = select(
        AnalysisInputSnapshot.id,
        AnalysisInputSnapshot.conversation_id,
        AnalysisInputSnapshot.data_generation,
        AnalysisInputSnapshot.input_hash,
    ).where(
        tuple_(
            AnalysisInputSnapshot.conversation_id,
            AnalysisInputSnapshot.data_generation,
            AnalysisInputSnapshot.input_hash,
        ).in_(snapshot_keys)
    )

    with Session(engine) as session:
        existing_rows = session.execute(existing_query).all()
        existing_by_key = {
            (row.conversation_id, row.data_generation, row.input_hash): StoredInputSnapshot(
                id=row.id,
                conversation_id=row.conversation_id,
                data_generation=row.data_generation,
                input_hash=row.input_hash,
            )
            for row in existing_rows
        }

        snapshots_to_insert = [
            snapshot
            for snapshot in snapshots
            if (snapshot.conversation_id, snapshot.data_generation, snapshot.input_hash)
            not in existing_by_key
        ]

        inserted_by_key: dict[tuple[int, int, str], StoredInputSnapshot] = {}
        if snapshots_to_insert:
            insert_query = (
                sqlalchemy_insert(AnalysisInputSnapshot)
                .values(
                    [
                        {
                            "conversation_id": snapshot.conversation_id,
                            "data_generation": snapshot.data_generation,
                            "input_hash": snapshot.input_hash,
                            "payload_version": 2,
                            "vote_revision_digest": snapshot.vote_revision_digest,
                            "opinion_count": len(snapshot.opinions),
                            "participant_count": len(snapshot.participants),
                            "vote_count": len(snapshot.votes),
                            "compression": AnalysisCompressionEnum.zstd,
                            "payload": snapshot.payload,
                        }
                        for snapshot in snapshots_to_insert
                    ]
                )
                .returning(
                    AnalysisInputSnapshot.id,
                    AnalysisInputSnapshot.conversation_id,
                    AnalysisInputSnapshot.data_generation,
                    AnalysisInputSnapshot.input_hash,
                )
            )
            inserted_rows = session.execute(insert_query).all()
            inserted_by_key = {
                (row.conversation_id, row.data_generation, row.input_hash): StoredInputSnapshot(
                    id=row.id,
                    conversation_id=row.conversation_id,
                    data_generation=row.data_generation,
                    input_hash=row.input_hash,
                )
                for row in inserted_rows
            }

        # Account SHARE locks serialize capture with deletion/recovery. Keep
        # identity outside canonical numerical bytes; never infer legacy mappings.
        account_ids = sorted(
            {
                participant.user_id
                for snapshot in snapshots_to_insert
                for participant in snapshot.participants
            }
        )
        account_deleted: dict[uuid.UUID, bool] = {}
        for account_batch in batched(account_ids, 1000, strict=False):
            account_deleted.update(
                session.execute(
                    select(User.id, User.is_deleted)
                    .where(User.id.in_(account_batch))
                    .order_by(User.id)
                    .with_for_update(read=True, of=User)
                )
                .tuples()
                .all()
            )
        for snapshot in snapshots_to_insert:
            stored = inserted_by_key[
                (snapshot.conversation_id, snapshot.data_generation, snapshot.input_hash)
            ]
            eligibility: list[InputParticipantEligibilityInsert] = []
            for participant in snapshot.participants:
                if participant.user_id not in account_deleted:
                    raise ValueError("Account disappeared before numerical input capture")
                eligibility.append(
                    {
                        "input_snapshot_id": stored.id,
                        "participant_index": participant.local_participant_index,
                        "user_id": participant.user_id,
                        "is_account_hidden": account_deleted[participant.user_id],
                    }
                )
            for offset in range(0, len(eligibility), 1000):
                session.execute(
                    sqlalchemy_insert(AnalysisInputParticipantEligibility),
                    eligibility[offset : offset + 1000],
                )
        session.commit()

    stored_by_conversation_id: dict[int, StoredInputSnapshot] = {}
    for snapshot in snapshots:
        key = (snapshot.conversation_id, snapshot.data_generation, snapshot.input_hash)
        stored = existing_by_key.get(key) or inserted_by_key[key]
        stored_by_conversation_id[snapshot.conversation_id] = stored

    return stored_by_conversation_id


def _persist_export_vote_sources(
    session: Session, *, input_id: int, snapshot: PreparedInputSnapshot
) -> None:
    # Create personal links only when the corresponding analysis result commits.
    # The numerical input can outlive a failed or superseded computation.
    for chunk in _iter_chunks(snapshot.votes, chunk_size=_max_rows_per_insert(column_count=4)):
        revisions = [vote.revision_id for vote in chunk if vote.revision_id is not None]
        if not revisions:
            continue
        retained = dict(
            session.execute(
                select(VoteContent.id, ConversationParticipant.user_id)
                .join(Vote, Vote.id == VoteContent.vote_id)
                .outerjoin(
                    ConversationParticipant,
                    and_(
                        ConversationParticipant.id == Vote.participant_id,
                        ConversationParticipant.user_id == Vote.author_id,
                    ),
                )
                .where(VoteContent.id.in_(revisions), Vote.current_content_id.is_not(None))
                .order_by(VoteContent.id)
                .with_for_update(of=VoteContent, read=True, key_share=True)
            )
            .tuples()
            .all()
        )
        if len(retained) != len(revisions):
            session.execute(
                update(AnalysisInputSnapshot)
                .where(
                    AnalysisInputSnapshot.id == input_id,
                    AnalysisInputSnapshot.export_votes_revoked_at.is_(None),
                )
                .values(export_votes_revoked_at=func.now())
            )
        values = [
            {
                "input_snapshot_id": input_id,
                "participant_index": vote.local_participant_index,
                "opinion_index": vote.local_opinion_index,
                "revision_id": vote.revision_id,
            }
            for vote in chunk
            if vote.revision_id is not None
            and retained.get(vote.revision_id)
            == snapshot.participants[vote.local_participant_index].user_id
        ]
        if values:
            statement = pg_insert(AnalysisExportVoteSource).values(values)
            session.execute(
                statement.on_conflict_do_update(
                    index_elements=[
                        AnalysisExportVoteSource.input_snapshot_id,
                        AnalysisExportVoteSource.participant_index,
                        AnalysisExportVoteSource.opinion_index,
                    ],
                    set_={"revision_id": statement.excluded.revision_id},
                    where=AnalysisExportVoteSource.revision_id.is_(None),
                )
            )


def persist_analysis_baselines_batch(
    engine: Engine,
    *,
    baselines: list[PreparedAnalysisBaseline],
) -> dict[int, StoredInputSnapshot]:
    """Seal evidence before computation. Crashes may leave only unbound captures.

    Certification never fills missing private links on retries or legacy captures.
    The compressed numerical projection is verified here; PostgreSQL enforces scope,
    index bounds, source correspondence, direct references and retention.
    """
    if not baselines:
        return {}
    for baseline in baselines:
        if (
            prepare_analysis_baseline(
                effective=baseline.effective,
                complete=baseline.complete,
                source_counts=baseline.source_counts,
            )
            != baseline
        ):
            raise AnalysisWorkStatePersistenceError("Analysis baseline projection differs")
    complete = upsert_input_snapshots_batch(
        engine, snapshots=[baseline.complete for baseline in baselines]
    )
    distinct_effective = upsert_input_snapshots_batch(
        engine,
        snapshots=[
            baseline.effective
            for baseline in baselines
            if baseline.effective.input_hash != baseline.complete.input_hash
        ],
    )
    effective = {
        baseline.effective.conversation_id: distinct_effective.get(
            baseline.effective.conversation_id, complete[baseline.effective.conversation_id]
        )
        for baseline in baselines
    }
    with Session(engine) as session, session.begin():
        # Lock in one order even if the effective and complete evidence are shared.
        input_ids = sorted({row.id for row in [*complete.values(), *effective.values()]})
        stored_inputs = {
            row.id: row
            for row in session.scalars(
                select(AnalysisInputSnapshot)
                .where(AnalysisInputSnapshot.id.in_(input_ids))
                .order_by(AnalysisInputSnapshot.id)
                .with_for_update()
            )
        }
        # Complete/effective inputs often share an ID. Decode each immutable
        # payload once and load private correspondence in bounded batches.
        numerical_by_input_id = {
            retained.id: parse_retained_analysis_input(retained)
            for retained in stored_inputs.values()
        }
        mappings_by_input_id: dict[int, dict[int, uuid.UUID | None]] = {}
        for input_batch in batched(input_ids, 1000, strict=False):
            for input_id, participant_index, user_id in session.execute(
                select(
                    AnalysisInputParticipantEligibility.input_snapshot_id,
                    AnalysisInputParticipantEligibility.participant_index,
                    AnalysisInputParticipantEligibility.user_id,
                ).where(AnalysisInputParticipantEligibility.input_snapshot_id.in_(input_batch))
            ).tuples():
                mappings_by_input_id.setdefault(input_id, {})[participant_index] = user_id
        persisted_sources: set[int] = set()
        for baseline in baselines:
            conversation_id = baseline.effective.conversation_id
            pairs = [
                (baseline.complete, complete[conversation_id]),
                (baseline.effective, effective[conversation_id]),
            ]
            for prepared, stored in pairs:
                if stored.id not in persisted_sources:
                    _persist_export_vote_sources(session, input_id=stored.id, snapshot=prepared)
                    persisted_sources.add(stored.id)
                if numerical_by_input_id[stored.id] != RetainedAnalysisInput(
                    conversation_id=prepared.conversation_id,
                    data_generation=prepared.data_generation,
                    participant_count=prepared.participant_count,
                    opinions=tuple(prepared.opinions),
                    votes=tuple(prepared.votes),
                ):
                    raise AnalysisWorkStatePersistenceError(
                        "Retained analysis input differs from its prepared numerical evidence"
                    )
                if mappings_by_input_id.get(stored.id, {}) != {
                    participant.local_participant_index: participant.user_id
                    for participant in prepared.participants
                }:
                    raise AnalysisWorkStatePersistenceError(
                        "Retained analysis input has unavailable or different private sources"
                    )
            certificates = [
                (
                    complete[conversation_id].id,
                    tuple(range(len(baseline.complete.participants))),
                    tuple(range(len(baseline.complete.opinions))),
                ),
                (
                    effective[conversation_id].id,
                    baseline.participant_indices,
                    baseline.opinion_indices,
                ),
            ]
            for input_id, participants, opinions in certificates:
                existing = session.get(AnalysisInputBaseline, input_id)
                if existing is not None:
                    if (
                        existing.baseline_input_snapshot_id != complete[conversation_id].id
                        or existing.conversation_id != conversation_id
                        or existing.participant_indices != list(participants)
                        or existing.opinion_indices != list(opinions)
                        or existing.source_vote_count != baseline.source_counts.vote_count
                        or existing.source_participant_count
                        != baseline.source_counts.participant_count
                    ):
                        raise AnalysisWorkStatePersistenceError("Analysis baseline differs")
                    continue
                session.add(
                    AnalysisInputBaseline(
                        input_snapshot_id=input_id,
                        baseline_input_snapshot_id=complete[conversation_id].id,
                        conversation_id=conversation_id,
                        participant_indices=list(participants),
                        opinion_indices=list(opinions),
                        source_vote_count=baseline.source_counts.vote_count,
                        source_participant_count=baseline.source_counts.participant_count,
                    )
                )
                session.flush()
    return effective


def capture_closing_analysis_input(
    *, session: Session, claim: ClaimedWorkItem
) -> tuple[ClosingAnalysisResultInput, StoredInputSnapshot]:
    """Seal the claim's identity-free source in the caller's transaction."""
    binding = lock_current_polis_close_generation(session=session, claim=claim)
    if binding is None or not claim.uses_closing_inputs:
        raise AnalysisWorkStatePersistenceError("Closing claim no longer matches its bound source")
    original_view_id = session.scalar(
        select(PolisAnalysisClose.original_view_snapshot_id).where(
            PolisAnalysisClose.close_id == binding.close_id,
            PolisAnalysisClose.opinion_group_spec_id == claim.opinion_group_spec_id,
        )
    )
    if original_view_id is None:
        raise AnalysisWorkStatePersistenceError("Closing claim no longer matches its bound source")
    _ensure_owned_work_states_locked(session=session, claims=[claim])
    prepared = prepare_closing_analysis_input(
        session=session,
        conversation_id=claim.conversation_id,
        opinion_group_spec_id=claim.opinion_group_spec_id,
        source_view_snapshot_id=original_view_id,
        data_generation=claim.data_generation,
    )
    numerical = prepared.projection.inputs
    snapshot = session.scalars(
        select(AnalysisInputSnapshot).where(
            AnalysisInputSnapshot.conversation_id == numerical.conversation_id,
            AnalysisInputSnapshot.data_generation == numerical.data_generation,
        )
    ).one_or_none()
    if snapshot is None:
        input_hash, payload = encode_numerical_analysis_input(
            conversation_id=numerical.conversation_id,
            data_generation=numerical.data_generation,
            participant_count=numerical.participant_count,
            opinions=numerical.opinions,
            votes=numerical.votes,
        )
        snapshot = session.scalars(
            sqlalchemy_insert(AnalysisInputSnapshot)
            .values(
                conversation_id=numerical.conversation_id,
                data_generation=numerical.data_generation,
                input_hash=input_hash,
                payload_version=2,
                opinion_count=len(numerical.opinions),
                participant_count=numerical.participant_count,
                vote_count=len(numerical.votes),
                compression=AnalysisCompressionEnum.zstd,
                payload=payload,
            )
            .returning(AnalysisInputSnapshot)
        ).one()
    if parse_retained_analysis_input(snapshot) != numerical:
        raise AnalysisWorkStatePersistenceError("Closing capture differs from its certified source")

    certificate = AnalysisInputBaseline(
        input_snapshot_id=snapshot.id,
        baseline_input_snapshot_id=prepared.baseline_input_snapshot_id,
        conversation_id=numerical.conversation_id,
        participant_indices=list(prepared.projection.participant_indices),
        opinion_indices=list(prepared.projection.opinion_indices),
        source_vote_count=prepared.counters.total_vote_count,
        source_participant_count=prepared.counters.total_participant_count,
    )
    existing = session.get(AnalysisInputBaseline, snapshot.id)
    if existing is None:
        session.add(certificate)
        session.flush()
        source = AnalysisExportVoteSource
        participant_indices = {
            index: position for position, index in enumerate(certificate.participant_indices)
        }
        opinion_indices = {
            index: position for position, index in enumerate(certificate.opinion_indices)
        }
        statement = select(
            source.participant_index, source.opinion_index, source.revision_id
        ).where(
            source.input_snapshot_id == certificate.baseline_input_snapshot_id,
            source.revision_id.is_not(None),
        )
        for rows in (
            session.execute(statement.execution_options(yield_per=1000)).tuples().partitions()
        ):
            links = [
                {
                    "input_snapshot_id": snapshot.id,
                    "participant_index": participant_indices[participant],
                    "opinion_index": opinion_indices[opinion],
                    "revision_id": revision,
                }
                for participant, opinion, revision in rows
                if participant in participant_indices and opinion in opinion_indices
            ]
            if links:
                session.execute(sqlalchemy_insert(source), links)
        baseline = session.get(AnalysisInputSnapshot, certificate.baseline_input_snapshot_id)
        if baseline is not None and baseline.export_votes_revoked_at is not None:
            snapshot.export_votes_revoked_at = baseline.export_votes_revoked_at
    elif (
        existing.baseline_input_snapshot_id != certificate.baseline_input_snapshot_id
        or existing.conversation_id != certificate.conversation_id
        or existing.participant_indices != certificate.participant_indices
        or existing.opinion_indices != certificate.opinion_indices
        or existing.source_vote_count != certificate.source_vote_count
        or existing.source_participant_count != certificate.source_participant_count
    ):
        raise AnalysisWorkStatePersistenceError("Closing capture certificate differs")
    return prepared.result_input, StoredInputSnapshot(
        id=snapshot.id,
        conversation_id=snapshot.conversation_id,
        data_generation=snapshot.data_generation,
        input_hash=snapshot.input_hash,
    )


def _publish_staged_polis_close_generation(*, session: Session, claim: ClaimedWorkItem) -> bool:
    """Publish all staged Closing results together without changing the Live feed."""
    binding = lock_current_polis_close_generation(session=session, claim=claim)
    if binding is None:
        raise AnalysisWorkStatePersistenceError("Publication no longer matches the bound close")
    if binding.published_at is not None:
        return True
    missing_spec = (
        select(PolisAnalysisClose.opinion_group_spec_id)
        .outerjoin(
            ConversationViewSnapshot,
            and_(
                ConversationViewSnapshot.conversation_id == PolisAnalysisClose.conversation_id,
                ConversationViewSnapshot.opinion_group_spec_id
                == PolisAnalysisClose.opinion_group_spec_id,
                ConversationViewSnapshot.close_replacement_generation == claim.data_generation,
            ),
        )
        .outerjoin(
            AnalysisWorkState,
            and_(
                AnalysisWorkState.conversation_id == PolisAnalysisClose.conversation_id,
                AnalysisWorkState.opinion_group_spec_id == PolisAnalysisClose.opinion_group_spec_id,
                AnalysisWorkState.uses_closing_inputs.is_(True),
            ),
        )
        .where(
            PolisAnalysisClose.close_id == binding.close_id,
            or_(
                ConversationViewSnapshot.id.is_(None),
                and_(
                    PolisAnalysisClose.opinion_group_spec_id != claim.opinion_group_spec_id,
                    AnalysisWorkState.last_completed_data_generation.is_distinct_from(
                        claim.data_generation
                    ),
                ),
            ),
        )
        .limit(1)
    )
    if session.scalar(missing_spec) is not None:
        return False
    _ensure_owned_work_states_locked(session=session, claims=[claim])
    binding.published_at = datetime.now(UTC)
    session.flush()
    served = session.scalar(
        update(ConversationAnalysisClose)
        .where(
            ConversationAnalysisClose.id == binding.close_id,
            ConversationAnalysisClose.selected_input_mode == AnalysisInputMode.closing,
            ConversationAnalysisClose.requested_result_revision == binding.data_generation,
        )
        .values(
            served_input_mode=AnalysisInputMode.closing,
            served_result_revision=binding.data_generation,
            selection_revision=ConversationAnalysisClose.selection_revision + 1,
        )
        .returning(ConversationAnalysisClose.id)
    )
    closing_checkpoint_ids = tuple(
        session.scalars(
            select(PolisAnalysisClose.original_view_snapshot_id).where(
                PolisAnalysisClose.close_id == binding.close_id
            )
        )
    )
    view_id = session.scalar(
        select(ConversationViewSnapshot.id)
        .join(
            OpinionGroupSpec, OpinionGroupSpec.id == ConversationViewSnapshot.opinion_group_spec_id
        )
        .join(AnalysisSpec, AnalysisSpec.id == OpinionGroupSpec.analysis_spec_id)
        .where(
            ConversationViewSnapshot.conversation_id == binding.conversation_id,
            ConversationViewSnapshot.close_replacement_generation == binding.data_generation,
            AnalysisSpec.analysis_family == AnalysisFamilyEnum.opinion_groups,
        )
        .order_by(ConversationViewSnapshot.created_at.desc(), ConversationViewSnapshot.id.desc())
        .limit(1)
    )
    if view_id is not None:
        _queue_conversation_analysis_updated_events_for_view_snapshots(
            session,
            conversation_view_snapshot_ids=[view_id],
            published_close_replacement=True,
            closed_selection_changed=served is not None,
            closing_checkpoint_ids=closing_checkpoint_ids,
        )
    return True


def _complete_staged_polis_close_work(
    *,
    session: Session,
    claims: list[ClaimedWorkItem],
) -> list[int]:
    pending: list[int] = []
    for claim in claims:
        if not claim.uses_closing_inputs:
            continue
        work = session.get_one(AnalysisWorkState, claim.id)
        if not _publish_staged_polis_close_generation(session=session, claim=claim):
            pending.append(claim.conversation_id)
        work.last_completed_data_generation = claim.data_generation
        work.running_data_generation = None
        work.persisted_analysis_snapshot_id = None
        work.dirty_since = None
        work.lease_owner = None
        work.lease_token = None
        work.lease_expires_at = None
        work.last_error_code = None
        work.last_error_message = None
        work.non_retryable_generation = None
        work.non_retryable_analysis_engine_epoch = None
        work.updated_at = datetime.now(UTC)
    session.flush()
    return pending


def fetch_variants_by_spec_ids(
    session: Session,
    *,
    opinion_group_spec_ids: list[int],
) -> dict[int, list[OpinionGroupVariantRecord]]:
    if not opinion_group_spec_ids:
        return {}

    query = (
        select(
            OpinionGroupVariant.id,
            OpinionGroupVariant.opinion_group_spec_id,
            OpinionGroupVariant.group_count,
        )
        .where(OpinionGroupVariant.opinion_group_spec_id.in_(opinion_group_spec_ids))
        .order_by(OpinionGroupVariant.opinion_group_spec_id, OpinionGroupVariant.group_count)
    )
    rows = session.execute(query).all()
    variants_by_spec_id: dict[int, list[OpinionGroupVariantRecord]] = {
        spec_id: [] for spec_id in opinion_group_spec_ids
    }
    for row in rows:
        variants_by_spec_id[row.opinion_group_spec_id].append(
            OpinionGroupVariantRecord(
                id=row.id,
                opinion_group_spec_id=row.opinion_group_spec_id,
                group_count=row.group_count,
            )
        )
    return variants_by_spec_id


def fetch_opinion_group_configs(
    engine: Engine,
    *,
    opinion_group_spec_ids: list[int],
) -> dict[int, OpinionGroupConfigRecord]:
    if not opinion_group_spec_ids:
        return {}

    unique_spec_ids = sorted(set(opinion_group_spec_ids))
    spec_query = select(
        OpinionGroupSpec.id,
        OpinionGroupSpec.min_clusterable_participants,
        OpinionGroupSpec.min_votes_per_participant,
        OpinionGroupSpec.max_group_count,
    ).where(OpinionGroupSpec.id.in_(unique_spec_ids))

    with Session(engine) as session:
        spec_rows = session.execute(spec_query).all()
        specs_by_id = {
            row.id: OpinionGroupSpecRecord(
                id=row.id,
                min_clusterable_participants=row.min_clusterable_participants,
                min_votes_per_participant=row.min_votes_per_participant,
                max_group_count=row.max_group_count,
            )
            for row in spec_rows
        }
        variants_by_spec_id = fetch_variants_by_spec_ids(
            session,
            opinion_group_spec_ids=unique_spec_ids,
        )

    missing_spec_ids = [spec_id for spec_id in unique_spec_ids if spec_id not in specs_by_id]
    if missing_spec_ids:
        msg = f"missing opinion-group specs {missing_spec_ids}"
        raise ValueError(msg)

    return {
        spec_id: OpinionGroupConfigRecord(
            spec=specs_by_id[spec_id],
            variants=variants_by_spec_id.get(spec_id, []),
        )
        for spec_id in unique_spec_ids
    }


def _get_or_create_lineage_scopes(
    session: Session,
    *,
    conversation_variant_pairs: list[tuple[int, int]],
) -> dict[tuple[int, int], int]:
    if not conversation_variant_pairs:
        return {}

    unique_pairs = sorted(set(conversation_variant_pairs))
    existing_query = select(
        OpinionGroupLineageScope.id,
        OpinionGroupLineageScope.conversation_id,
        OpinionGroupLineageScope.opinion_group_variant_id,
    ).where(
        tuple_(
            OpinionGroupLineageScope.conversation_id,
            OpinionGroupLineageScope.opinion_group_variant_id,
        ).in_(unique_pairs)
    )
    existing_rows = session.execute(existing_query).all()
    scope_id_by_pair = {
        (row.conversation_id, row.opinion_group_variant_id): row.id for row in existing_rows
    }

    missing_pairs = [pair for pair in unique_pairs if pair not in scope_id_by_pair]
    if missing_pairs:
        insert_query = (
            sqlalchemy_insert(OpinionGroupLineageScope)
            .values(
                [
                    {
                        "conversation_id": conversation_id,
                        "opinion_group_variant_id": variant_id,
                    }
                    for conversation_id, variant_id in missing_pairs
                ]
            )
            .returning(
                OpinionGroupLineageScope.id,
                OpinionGroupLineageScope.conversation_id,
                OpinionGroupLineageScope.opinion_group_variant_id,
            )
        )
        inserted_rows = session.execute(insert_query).all()
        for row in inserted_rows:
            scope_id_by_pair[(row.conversation_id, row.opinion_group_variant_id)] = row.id

    return scope_id_by_pair


def _assign_lineages_for_groups(
    session: Session,
    *,
    claims: list[ClaimedWorkItem],
    bundles_by_conversation_id: dict[int, ComputedAnalysisBundle],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    scope_id_by_pair: dict[tuple[int, int], int],
) -> dict[tuple[int, str], int]:
    new_groups_by_scope: dict[int, list[_NewGroupForLineage]] = {}
    for claim in claims:
        snapshot = inputs_by_conversation_id[claim.conversation_id].numerical
        opinion_id_by_local_index = {
            opinion.local_opinion_index: opinion.opinion_id for opinion in snapshot.opinions
        }
        bundle = bundles_by_conversation_id[claim.conversation_id]
        for candidate in bundle.candidates:
            candidate_id = candidate_id_by_conversation_variant[
                (claim.conversation_id, candidate.opinion_group_variant_id)
            ]
            if candidate.outcome != AnalysisResultOutcomeEnum.success:
                log.info(
                    "[MathUpdaterDB] Skipping lineage assignment reason=non_success_candidate "
                    "conversationId=%d conversationSlugId=%s candidateId=%d variantId=%d "
                    "outcome=%s outcomeReason=%s",
                    claim.conversation_id,
                    claim.conversation_slug_id,
                    candidate_id,
                    candidate.opinion_group_variant_id,
                    candidate.outcome,
                    candidate.outcome_reason,
                )
                continue
            if candidate.assessment is not None and candidate.assessment.hidden_reason is not None:
                log.info(
                    "[MathUpdaterDB] Skipping lineage assignment reason=hidden_candidate "
                    "conversationId=%d conversationSlugId=%s candidateId=%d variantId=%d "
                    "hiddenReason=%s groupCount=%d",
                    claim.conversation_id,
                    claim.conversation_slug_id,
                    candidate_id,
                    candidate.opinion_group_variant_id,
                    candidate.assessment.hidden_reason,
                    len(candidate.groups),
                )
                continue
            scope_id = scope_id_by_pair[(claim.conversation_id, candidate.opinion_group_variant_id)]
            for group in candidate.groups:
                new_groups_by_scope.setdefault(scope_id, []).append(
                    _NewGroupForLineage(
                        conversation_id=claim.conversation_id,
                        conversation_slug_id=claim.conversation_slug_id,
                        candidate_id=candidate_id,
                        opinion_group_variant_id=candidate.opinion_group_variant_id,
                        scope_id=scope_id,
                        key=group.key,
                        representative_opinions=_representative_opinion_keys(
                            group=group,
                            opinion_id_by_local_index=opinion_id_by_local_index,
                        ),
                    )
                )

    previous_groups_by_scope = fetch_latest_lineage_groups_by_scope(
        session,
        scope_ids=list(new_groups_by_scope),
    )
    lineage_id_by_candidate_group_key: dict[tuple[int, str], int] = {}
    for scope_id, new_groups in new_groups_by_scope.items():
        previous_groups = previous_groups_by_scope.get(scope_id, [])
        lineage_match_groups = [
            NewLineageGroup(
                key=_lineage_match_key(group),
                representative_opinions=group.representative_opinions,
            )
            for group in new_groups
        ]
        lineage_id_by_match_key = match_lineages_by_representative_opinions(
            new_groups=lineage_match_groups,
            previous_groups=previous_groups,
        )
        exact_match_lineage_ids_by_key = {
            group.key: tuple(
                sorted(
                    exact_matching_lineage_ids(
                        new_group=group,
                        previous_groups=previous_groups,
                    )
                )
            )
            for group in lineage_match_groups
        }
        unmatched_groups = [
            group
            for group in new_groups
            if _lineage_match_key(group) not in lineage_id_by_match_key
        ]
        log.info(
            "[MathUpdaterDB] Lineage scope decision summary scopeId=%d newGroups=%d "
            "previousGroups=%d previousCandidateIds=%s reused=%d created=%d",
            scope_id,
            len(new_groups),
            len(previous_groups),
            _format_previous_candidate_ids_for_log(previous_groups),
            len(lineage_id_by_match_key),
            len(unmatched_groups),
        )
        new_lineage_ids = _create_lineages(
            session,
            scope_id=scope_id,
            count=len(unmatched_groups),
        )
        lineage_id_by_unmatched_key = {
            _lineage_match_key(group): lineage_id
            for group, lineage_id in zip(unmatched_groups, new_lineage_ids, strict=True)
        }
        for group in new_groups:
            match_key = _lineage_match_key(group)
            exact_match_lineage_ids = exact_match_lineage_ids_by_key[match_key]
            _raise_for_invalid_lineage_match_state(
                group=group,
                exact_match_lineage_ids=exact_match_lineage_ids,
            )
            reused_lineage_id = lineage_id_by_match_key.get(match_key)
            if reused_lineage_id is not None:
                action: _LineageDecisionAction = "reuse"
                lineage_id = reused_lineage_id
            elif match_key in lineage_id_by_unmatched_key:
                if exact_match_lineage_ids:
                    msg = (
                        "lineage exact representative-opinion match was not reused; "
                        "another current group likely claimed the same prior lineage "
                        f"conversationSlugId={group.conversation_slug_id} "
                        f"scopeId={group.scope_id} candidateId={group.candidate_id} "
                        f"variantId={group.opinion_group_variant_id} groupKey={group.key} "
                        "exactMatchLineageIds="
                        f"{_format_lineage_ids_for_log(exact_match_lineage_ids)} "
                        "representativeOpinions="
                        f"{_format_representative_opinions_for_log(group.representative_opinions)}"
                    )
                    raise LineageAssignmentInvariantError(msg)
                action = "create"
                lineage_id = lineage_id_by_unmatched_key[match_key]
            else:
                msg = f"missing lineage assignment for candidate group {match_key}"
                raise RuntimeError(msg)
            lineage_id_by_candidate_group_key[(group.candidate_id, group.key)] = lineage_id
            _log_lineage_assignment_decision(
                group=group,
                action=action,
                reason=_lineage_decision_reason(
                    action=action,
                    group=group,
                    previous_groups=previous_groups,
                    exact_match_lineage_ids=exact_match_lineage_ids,
                ),
                lineage_id=lineage_id,
                previous_groups=previous_groups,
                exact_match_lineage_ids=exact_match_lineage_ids,
            )

    return lineage_id_by_candidate_group_key


def _raise_for_invalid_lineage_match_state(
    *,
    group: _NewGroupForLineage,
    exact_match_lineage_ids: tuple[int, ...],
) -> None:
    if not group.representative_opinions:
        msg = (
            "lineage assignment received a visible successful group without representative "
            f"opinions conversationSlugId={group.conversation_slug_id} "
            f"scopeId={group.scope_id} candidateId={group.candidate_id} "
            f"variantId={group.opinion_group_variant_id} groupKey={group.key}"
        )
        raise LineageAssignmentInvariantError(msg)
    if len(exact_match_lineage_ids) <= 1:
        return
    msg = (
        "lineage assignment found multiple previous lineages with the same exact "
        "representative-opinion set "
        f"conversationSlugId={group.conversation_slug_id} scopeId={group.scope_id} "
        f"candidateId={group.candidate_id} variantId={group.opinion_group_variant_id} "
        f"groupKey={group.key} "
        f"exactMatchLineageIds={_format_lineage_ids_for_log(exact_match_lineage_ids)} "
        f"representativeOpinions={_format_representative_opinions_for_log(group.representative_opinions)}"
    )
    raise LineageAssignmentInvariantError(msg)


def _log_lineage_assignment_decision(
    *,
    group: _NewGroupForLineage,
    action: _LineageDecisionAction,
    reason: _LineageDecisionReason,
    lineage_id: int,
    previous_groups: list[PreviousLineageGroup],
    exact_match_lineage_ids: tuple[int, ...],
) -> None:
    log.info(
        "[MathUpdaterDB] Lineage decision action=%s reason=%s conversationId=%d "
        "conversationSlugId=%s scopeId=%d candidateId=%d variantId=%d groupKey=%s "
        "lineageId=%d representativeOpinionCount=%d representativeOpinions=%s "
        "previousGroupCount=%d previousCandidateIds=%s exactMatchLineageIds=%s",
        action,
        reason,
        group.conversation_id,
        group.conversation_slug_id,
        group.scope_id,
        group.candidate_id,
        group.opinion_group_variant_id,
        group.key,
        lineage_id,
        len(group.representative_opinions),
        _format_representative_opinions_for_log(group.representative_opinions),
        len(previous_groups),
        _format_previous_candidate_ids_for_log(previous_groups),
        _format_lineage_ids_for_log(exact_match_lineage_ids),
    )


def _lineage_decision_reason(
    *,
    action: _LineageDecisionAction,
    group: _NewGroupForLineage,
    previous_groups: list[PreviousLineageGroup],
    exact_match_lineage_ids: tuple[int, ...],
) -> _LineageDecisionReason:
    if action == "reuse":
        return "exact_representative_opinion_match"
    if not previous_groups:
        return "no_previous_lineage_groups"
    if exact_match_lineage_ids:
        msg = (
            "lineage create decision received an exact representative-opinion match "
            f"conversationSlugId={group.conversation_slug_id} scopeId={group.scope_id} "
            f"candidateId={group.candidate_id} variantId={group.opinion_group_variant_id} "
            f"groupKey={group.key} "
            f"exactMatchLineageIds={_format_lineage_ids_for_log(exact_match_lineage_ids)}"
        )
        raise LineageAssignmentInvariantError(msg)
    return "no_exact_representative_opinion_match"


def _representative_opinion_keys(
    *,
    group: ComputedOpinionGroup,
    opinion_id_by_local_index: dict[int, int],
) -> frozenset[RepresentativeOpinionKey]:
    return frozenset(
        (
            opinion_id_by_local_index[representative.local_opinion_index],
            representative.agreement_type.value,
        )
        for representative in group.representative_opinions
        if representative.local_opinion_index in opinion_id_by_local_index
    )


def _lineage_match_key(group: _NewGroupForLineage) -> str:
    return f"{group.candidate_id}:{group.key}"


def _create_lineages(
    session: Session,
    *,
    scope_id: int,
    count: int,
) -> list[int]:
    if count == 0:
        return []
    insert_query = (
        sqlalchemy_insert(OpinionGroupLineage)
        .values([{"scope_id": scope_id} for _index in range(count)])
        .returning(OpinionGroupLineage.id)
    )
    return [row.id for row in session.execute(insert_query).all()]


def fetch_latest_lineage_groups_by_scope(
    session: Session,
    *,
    scope_ids: list[int],
) -> dict[int, list[PreviousLineageGroup]]:
    if not scope_ids:
        return {}

    # Drizzle's descending index uses NULLS LAST, even for this non-null key.
    # Match it explicitly so PostgreSQL can stop at the first row of each scope.
    latest_candidate_id = (
        select(OpinionGroup.candidate_id)
        .where(
            OpinionGroup.scope_id == OpinionGroupLineageScope.id,
            OpinionGroup.lineage_id.is_not(None),
        )
        .order_by(OpinionGroup.candidate_id.desc().nulls_last())
        .limit(1)
        .correlate(OpinionGroupLineageScope)
        .scalar_subquery()
    )
    # Materialize one indexed lookup per requested scope before joining groups.
    # Inlining this lookup can otherwise evaluate it for historical group rows.
    latest_candidate = (
        select(
            OpinionGroupLineageScope.id.label("scope_id"),
            latest_candidate_id.label("candidate_id"),
        )
        .where(OpinionGroupLineageScope.id.in_(sorted(set(scope_ids))))
        .cte("latest_lineage_candidates")
        .prefix_with("MATERIALIZED", dialect="postgresql")
    )
    lineage_rows = session.execute(
        select(
            OpinionGroup.scope_id,
            OpinionGroup.candidate_id,
            OpinionGroup.lineage_id,
            AnalysisSnapshotOpinion.opinion_id,
            OpinionGroupOpinionStats.representative_agreement_type,
        )
        .join(
            latest_candidate,
            and_(
                OpinionGroup.scope_id == latest_candidate.c.scope_id,
                OpinionGroup.candidate_id == latest_candidate.c.candidate_id,
            ),
        )
        .join(
            OpinionGroupOpinionStats,
            OpinionGroupOpinionStats.group_id == OpinionGroup.id,
        )
        .join(
            AnalysisSnapshotOpinion,
            AnalysisSnapshotOpinion.id == OpinionGroupOpinionStats.analysis_snapshot_opinion_id,
        )
        .where(
            and_(
                OpinionGroup.lineage_id.is_not(None),
                OpinionGroupOpinionStats.representative_agreement_type.is_not(None),
                OpinionGroupOpinionStats.representative_probability_agreement.is_not(None),
            )
        )
    ).all()

    keys_by_scope_lineage: dict[tuple[int, int], set[RepresentativeOpinionKey]] = {}
    candidate_id_by_scope_lineage: dict[tuple[int, int], int] = {}
    for row in lineage_rows:
        if row.lineage_id is None or row.representative_agreement_type is None:
            continue
        scope_lineage_key = (row.scope_id, row.lineage_id)
        keys_by_scope_lineage.setdefault(scope_lineage_key, set()).add(
            (row.opinion_id, row.representative_agreement_type.value)
        )
        candidate_id_by_scope_lineage[scope_lineage_key] = row.candidate_id

    previous_groups_by_scope: dict[int, list[PreviousLineageGroup]] = {}
    for (scope_id, lineage_id), representative_opinions in keys_by_scope_lineage.items():
        previous_groups_by_scope.setdefault(scope_id, []).append(
            PreviousLineageGroup(
                lineage_id=lineage_id,
                representative_opinions=frozenset(representative_opinions),
                candidate_id=candidate_id_by_scope_lineage[(scope_id, lineage_id)],
            )
        )
    return previous_groups_by_scope


def _is_visible_success_candidate(candidate: ComputedOpinionGroupCandidate) -> bool:
    if candidate.outcome != AnalysisResultOutcomeEnum.success:
        return False
    return candidate.assessment is None or candidate.assessment.hidden_reason is None


def _checkpoint_milestones_at_or_below(*, count: int, seeds: tuple[int, ...]) -> list[int]:
    milestones = {seed for seed in seeds if seed <= count}
    base = 10
    while base <= count:
        for numerator, denominator in MILESTONE_MULTIPLIERS:
            milestone = (base * numerator) // denominator
            if milestone <= count:
                milestones.add(milestone)
        base *= 10

    return sorted(milestones)


def _select_checkpoint_candidate(
    candidates: list[_CheckpointCandidateOption],
) -> _CheckpointCandidateOption | None:
    if not candidates:
        return None

    return max(
        candidates,
        key=lambda candidate: (
            candidate.selection_score if candidate.selection_score is not None else float("-inf"),
            candidate.group_count,
        ),
    )


def _select_artifact_candidate(
    candidates: list[_ArtifactCandidateOption],
) -> _ArtifactCandidateOption | None:
    if not candidates:
        return None

    return max(
        candidates,
        key=lambda candidate: (
            candidate.selection_score if candidate.selection_score is not None else float("-inf"),
            candidate.group_count,
        ),
    )


def _select_eager_ai_candidate_ids(
    *,
    options: list[_CheckpointCandidateOption],
    preferred_group_count: int | None,
) -> set[int]:
    auto_candidate = _select_checkpoint_candidate(options)
    if auto_candidate is None:
        return set()

    candidate_ids = {auto_candidate.candidate_id}
    if preferred_group_count is None:
        return candidate_ids

    facilitator_candidate = next(
        (
            option
            for option in options
            if option.group_count == preferred_group_count and option.selection_score is not None
        ),
        None,
    )
    if facilitator_candidate is not None:
        candidate_ids.add(facilitator_candidate.candidate_id)
    return candidate_ids


def _eager_ai_candidate_ids_by_pair(
    *,
    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot],
    current_options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]],
) -> dict[tuple[int, int], set[int]]:
    return {
        pair: _select_eager_ai_candidate_ids(
            options=current_options_by_pair.get(pair, []),
            preferred_group_count=persisted.conversation_state.preferred_opinion_group_count,
        )
        for pair, persisted in persisted_view_snapshots_by_pair.items()
    }


def _fetch_premium_analysis_conversation_ids(
    session: Session,
    *,
    conversation_ids: list[int],
    now: datetime,
) -> set[int]:
    if not conversation_ids:
        return set()

    rows = session.execute(
        select(Conversation.id)
        .join(
            ProjectOrganizationOwnership,
            Conversation.project_id == ProjectOrganizationOwnership.project_id,
        )
        .join(
            PremiumFeatureEntitlement,
            and_(
                PremiumFeatureEntitlement.organization_id
                == ProjectOrganizationOwnership.organization_id,
                PremiumFeatureEntitlement.feature == PREMIUM_ANALYSIS_FEATURE,
                PremiumFeatureEntitlement.starts_at <= now,
                PremiumFeatureEntitlement.revoked_at.is_(None),
                or_(
                    PremiumFeatureEntitlement.expires_at.is_(None),
                    PremiumFeatureEntitlement.expires_at > now,
                ),
            ),
        )
        .where(Conversation.id.in_(sorted(set(conversation_ids))))
        .distinct()
    ).all()

    return {row.id for row in rows}


def artifact_candidate_ids_by_pair(
    *,
    claims: list[ClaimedWorkItem],
    bundles_by_conversation_id: dict[int, ComputedAnalysisBundle],
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    premium_analysis_conversation_ids: set[int],
) -> dict[tuple[int, int], set[int]]:
    candidate_ids_by_pair: dict[tuple[int, int], set[int]] = {}

    for claim in claims:
        pair = (claim.conversation_id, claim.opinion_group_spec_id)
        bundle = bundles_by_conversation_id[claim.conversation_id]
        visible_candidates: list[_ArtifactCandidateOption] = []
        for candidate in bundle.candidates:
            if not _is_visible_success_candidate(candidate):
                continue
            visible_candidates.append(
                _ArtifactCandidateOption(
                    candidate_id=candidate_id_by_conversation_variant[
                        (claim.conversation_id, candidate.opinion_group_variant_id)
                    ],
                    group_count=candidate.group_count,
                    selection_score=None
                    if candidate.assessment is None
                    else candidate.assessment.selection_score,
                )
            )

        if claim.conversation_id in premium_analysis_conversation_ids:
            candidate_ids_by_pair[pair] = {
                candidate.candidate_id for candidate in visible_candidates
            }
            continue

        selected_candidate = _select_artifact_candidate(visible_candidates)
        if selected_candidate is None:
            candidate_ids_by_pair[pair] = set()
            continue

        candidate_ids_by_pair[pair] = {selected_candidate.candidate_id}

    return candidate_ids_by_pair


def _current_checkpoint_candidate_options_by_pair(
    *,
    claims: list[ClaimedWorkItem],
    snapshot_id_by_conversation_id: dict[int, int],
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    bundles_by_conversation_id: dict[int, ComputedAnalysisBundle],
    computed_at: datetime,
) -> dict[tuple[int, int], list[_CheckpointCandidateOption]]:
    options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]] = {}
    for claim in claims:
        snapshot_id = snapshot_id_by_conversation_id[claim.conversation_id]
        bundle = bundles_by_conversation_id[claim.conversation_id]
        for candidate in bundle.candidates:
            if not _is_visible_success_candidate(candidate):
                continue
            candidate_id = candidate_id_by_conversation_variant[
                (claim.conversation_id, candidate.opinion_group_variant_id)
            ]
            pair = (claim.conversation_id, claim.opinion_group_spec_id)
            options_by_pair.setdefault(pair, []).append(
                _CheckpointCandidateOption(
                    conversation_id=claim.conversation_id,
                    opinion_group_spec_id=claim.opinion_group_spec_id,
                    snapshot_id=snapshot_id,
                    candidate_id=candidate_id,
                    group_count=candidate.group_count,
                    selection_score=None
                    if candidate.assessment is None
                    else candidate.assessment.selection_score,
                    data_generation=claim.data_generation,
                    created_at=computed_at,
                )
            )

    return options_by_pair


def _fetch_conversation_view_snapshot_state_by_id(
    session: Session,
    *,
    conversation_ids: list[int],
) -> dict[int, _ConversationViewSnapshotState]:
    if not conversation_ids:
        return {}

    rows = session.execute(
        select(
            Conversation.id,
            Conversation.current_content_id,
            PolisConversationConfig.ai_labeling_enabled,
            Conversation.is_closed,
            PolisConversationConfig.preferred_opinion_group_count,
            Conversation.closed_finalized_at,
        )
        .join(PolisConversationConfig, PolisConversationConfig.id == Conversation.polis_config_id)
        .where(Conversation.id.in_(sorted(set(conversation_ids))))
    ).all()
    return {
        row.id: _ConversationViewSnapshotState(
            conversation_content_id=row.current_content_id,
            ai_labeling_enabled=row.ai_labeling_enabled,
            is_closed=row.is_closed,
            preferred_opinion_group_count=row.preferred_opinion_group_count,
            is_finalized=row.closed_finalized_at is not None,
        )
        for row in rows
    }


def _fetch_conversation_view_snapshot_counters_by_id(
    session: Session,
    *,
    conversation_ids: list[int],
) -> dict[int, AnalysisViewCounters]:
    if not conversation_ids:
        return {}

    unique_conversation_ids = sorted(set(conversation_ids))
    counter_values_by_conversation_id: dict[int, dict[str, int]] = {
        conversation_id: {
            "opinion_count": 0,
            "total_opinion_count": 0,
            "total_vote_count": 0,
            "total_participant_count": 0,
            "moderated_opinion_count": 0,
            "hidden_opinion_count": 0,
        }
        for conversation_id in unique_conversation_ids
    }

    opinion_rows = session.execute(
        select(
            Opinion.conversation_id,
            func.count().filter(OpinionModeration.id.is_(None)).label("opinion_count"),
            func.count().label("total_opinion_count"),
            func.count()
            .filter(OpinionModeration.moderation_action == OpinionModerationAction.move)
            .label("moderated_opinion_count"),
            func.count()
            .filter(OpinionModeration.moderation_action == OpinionModerationAction.hide)
            .label("hidden_opinion_count"),
        )
        .select_from(Opinion)
        .outerjoin(User, User.id == Opinion.author_id)
        .outerjoin(
            OpinionModeration,
            and_(
                OpinionModeration.opinion_id == Opinion.id, OpinionModeration.deleted_at.is_(None)
            ),
        )
        .where(
            and_(
                Opinion.conversation_id.in_(unique_conversation_ids),
                current_opinion_source_condition(),
            )
        )
        .group_by(Opinion.conversation_id)
    ).all()
    for row in opinion_rows:
        values = counter_values_by_conversation_id[row.conversation_id]
        values["opinion_count"] = int(row.opinion_count)
        values["total_opinion_count"] = int(row.total_opinion_count)
        values["moderated_opinion_count"] = int(row.moderated_opinion_count)
        values["hidden_opinion_count"] = int(row.hidden_opinion_count)

    voter = aliased(User)
    vote_rows = session.execute(
        select(
            Opinion.conversation_id,
            func.count().label("total_vote_count"),
            func.count(func.distinct(Vote.author_id)).label("total_participant_count"),
        )
        .select_from(Vote)
        .join(Opinion, Opinion.id == Vote.opinion_id)
        .outerjoin(User, User.id == Opinion.author_id)
        .join(voter, and_(voter.id == Vote.author_id, voter.is_deleted.is_(False)))
        .where(
            and_(
                Opinion.conversation_id.in_(unique_conversation_ids),
                current_opinion_source_condition(),
                Vote.current_content_id.is_not(None),
            )
        )
        .group_by(Opinion.conversation_id)
    ).all()
    for row in vote_rows:
        values = counter_values_by_conversation_id[row.conversation_id]
        values["total_vote_count"] = int(row.total_vote_count)
        values["total_participant_count"] = int(row.total_participant_count)

    return {
        conversation_id: AnalysisViewCounters(
            opinion_count=values["opinion_count"],
            total_opinion_count=values["total_opinion_count"],
            total_vote_count=values["total_vote_count"],
            total_participant_count=values["total_participant_count"],
            moderated_opinion_count=values["moderated_opinion_count"],
            hidden_opinion_count=values["hidden_opinion_count"],
        )
        for conversation_id, values in counter_values_by_conversation_id.items()
    }


def fetch_previous_selected_view_snapshots_by_pair(
    session: Session,
    *,
    pairs: list[tuple[int, int]],
    current_view_snapshot_ids: list[int],
    checkpoint_only: bool = False,
) -> dict[tuple[int, int], _PreviousSelectedViewSnapshot]:
    if not pairs:
        return {}

    candidate_conditions = [
        AnalysisSnapshotResult.outcome == AnalysisResultOutcomeEnum.success,
        OpinionGroupCandidate.outcome == AnalysisResultOutcomeEnum.success,
        OpinionGroupCandidateAssessment.hidden_reason.is_(None),
    ]
    has_visible_candidate = (
        select(OpinionGroupCandidate.id)
        .join(
            AnalysisSnapshotResult,
            AnalysisSnapshotResult.id == OpinionGroupCandidate.snapshot_result_id,
        )
        .outerjoin(
            OpinionGroupCandidateAssessment,
            OpinionGroupCandidateAssessment.candidate_id == OpinionGroupCandidate.id,
        )
        .where(
            AnalysisSnapshotResult.analysis_snapshot_id
            == ConversationViewSnapshot.analysis_snapshot_id,
            AnalysisSnapshotResult.opinion_group_spec_id
            == ConversationViewSnapshot.opinion_group_spec_id,
            *candidate_conditions,
        )
        .correlate(ConversationViewSnapshot)
        .exists()
    )
    conditions = [
        ConversationViewSnapshot.id.not_in(current_view_snapshot_ids),
        ConversationViewSnapshot.activated_at.is_not(None),
        has_visible_candidate,
    ]
    if checkpoint_only:
        conditions.append(
            select(ConversationViewSnapshotCheckpointReason.id)
            .where(
                ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id
                == ConversationViewSnapshot.id
            )
            .exists()
        )

    # Use the latest-active-spec index to select one frame per pair before
    # expanding candidates. Historical candidate graphs need no window sort.
    latest_snapshot_ids = [
        select(ConversationViewSnapshot.id)
        .where(
            *conditions,
            ConversationViewSnapshot.conversation_id == conversation_id,
            ConversationViewSnapshot.opinion_group_spec_id == spec_id,
        )
        .order_by(ConversationViewSnapshot.created_at.desc(), ConversationViewSnapshot.id.desc())
        .limit(1)
        .correlate(None)
        .scalar_subquery()
        for conversation_id, spec_id in sorted(set(pairs))
    ]
    rows = session.execute(
        select(
            ConversationViewSnapshot.conversation_id,
            ConversationViewSnapshot.opinion_group_spec_id,
            AnalysisSnapshotResult.analysis_snapshot_id,
            ConversationViewSnapshot.is_closed,
            ConversationViewSnapshot.created_at,
            OpinionGroupCandidate.id.label("candidate_id"),
            OpinionGroupVariant.group_count,
            OpinionGroupCandidateAssessment.selection_score,
        )
        .select_from(ConversationViewSnapshot)
        .join(
            AnalysisSnapshotResult,
            and_(
                AnalysisSnapshotResult.analysis_snapshot_id
                == ConversationViewSnapshot.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id
                == ConversationViewSnapshot.opinion_group_spec_id,
            ),
        )
        .join(
            OpinionGroupCandidate,
            OpinionGroupCandidate.snapshot_result_id == AnalysisSnapshotResult.id,
        )
        .join(
            OpinionGroupVariant,
            OpinionGroupVariant.id == OpinionGroupCandidate.opinion_group_variant_id,
        )
        .outerjoin(
            OpinionGroupCandidateAssessment,
            OpinionGroupCandidateAssessment.candidate_id == OpinionGroupCandidate.id,
        )
        .where(ConversationViewSnapshot.id.in_(latest_snapshot_ids), *candidate_conditions)
    ).all()

    options_by_pair: dict[tuple[int, int], tuple[bool, list[_CheckpointCandidateOption]]] = {}
    for row in rows:
        pair = (row.conversation_id, row.opinion_group_spec_id)
        _is_closed, options = options_by_pair.setdefault(pair, (row.is_closed, []))
        options.append(
            _CheckpointCandidateOption(
                conversation_id=row.conversation_id,
                opinion_group_spec_id=row.opinion_group_spec_id,
                snapshot_id=row.analysis_snapshot_id,
                candidate_id=row.candidate_id,
                group_count=row.group_count,
                selection_score=row.selection_score,
                data_generation=0,
                created_at=row.created_at,
            )
        )

    previous_by_pair: dict[tuple[int, int], _PreviousSelectedViewSnapshot] = {}
    for pair, (is_closed, options) in options_by_pair.items():
        selected = _select_checkpoint_candidate(options)
        if selected is None:
            continue
        previous_by_pair[pair] = _PreviousSelectedViewSnapshot(
            is_closed=is_closed,
            group_count=selected.group_count,
        )

    return previous_by_pair


def _prepare_analysis_view_counters(
    session: Session,
    *,
    claims: list[ClaimedWorkItem],
    stored_input_snapshots_by_conversation_id: Mapping[int, StoredInputSnapshot],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
) -> dict[int, AnalysisViewCounters]:
    """Check source provenance under publication locks before writing any result."""
    counters_by_conversation_id = _fetch_conversation_view_snapshot_counters_by_id(
        session,
        conversation_ids=[
            claim.conversation_id
            for claim in claims
            if inputs_by_conversation_id[claim.conversation_id].kind == "live"
        ],
    )
    for claim in claims:
        source = inputs_by_conversation_id[claim.conversation_id]
        stored = stored_input_snapshots_by_conversation_id[claim.conversation_id]
        native: PolisAnalysisClose | None = None
        if claim.uses_closing_inputs:
            binding = lock_current_polis_close_generation(session=session, claim=claim)
            if binding is None or source.kind != "closing":
                raise AnalysisWorkStatePersistenceError(
                    "Analysis input does not match the bound mode"
                )
            if binding.input_snapshot_id is None:
                binding.input_snapshot_id = stored.id
                session.flush()
            elif binding.input_snapshot_id != stored.id:
                raise AnalysisWorkStatePersistenceError(
                    "Analysis input differs from the pinned capture"
                )
            native = session.get(
                PolisAnalysisClose, (binding.close_id, claim.opinion_group_spec_id)
            )
        if isinstance(source, ClosingAnalysisResultInput):
            if claim.uses_closing_inputs and (
                native is None or native.original_view_snapshot_id != source.source_view_snapshot_id
            ):
                raise AnalysisWorkStatePersistenceError(
                    "Closing source is not the bound checkpoint"
                )
            prepared, counters = prepare_closing_analysis_result_input(
                session=session,
                conversation_id=claim.conversation_id,
                opinion_group_spec_id=claim.opinion_group_spec_id,
                source_view_snapshot_id=source.source_view_snapshot_id,
                data_generation=claim.data_generation,
            )
            captured = session.get_one(
                AnalysisInputSnapshot,
                stored.id,
            )
            if (
                prepared.numerical != source.numerical
                or parse_retained_analysis_input(captured) != prepared.numerical
            ):
                raise ValueError("Closing result does not match its current certified projection")
            counters_by_conversation_id[claim.conversation_id] = counters
    return counters_by_conversation_id


def _persist_conversation_view_snapshot_rows(
    session: Session,
    *,
    pairs: list[tuple[int, int]],
    snapshot_id_by_conversation_id: dict[int, int],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
    counters_by_conversation_id: Mapping[int, AnalysisViewCounters],
    selected_by_pair: dict[tuple[int, int], _CheckpointCandidateOption | None],
    survey_aggregate_snapshot_id_by_conversation_id: dict[int, int],
    premium_analysis_conversation_ids: set[int],
    ai_generation_expected: bool,
    close_replacement_generations: Mapping[int, int],
) -> dict[tuple[int, int], _PersistedConversationViewSnapshot]:
    unique_pairs = sorted(set(pairs))
    if not unique_pairs:
        return {}

    state_by_conversation_id = _fetch_conversation_view_snapshot_state_by_id(
        session,
        conversation_ids=sorted({conversation_id for conversation_id, _spec_id in unique_pairs}),
    )

    view_snapshot_values: list[dict[str, object]] = []
    for pair in unique_pairs:
        conversation_id, opinion_group_spec_id = pair
        selected = selected_by_pair[pair]
        state = state_by_conversation_id[conversation_id]
        counters = counters_by_conversation_id[conversation_id]
        numerical = inputs_by_conversation_id[conversation_id].numerical
        view_snapshot_values.append(
            {
                "conversation_id": conversation_id,
                "opinion_group_spec_id": opinion_group_spec_id,
                "analysis_snapshot_id": snapshot_id_by_conversation_id[conversation_id],
                "close_replacement_generation": close_replacement_generations.get(conversation_id),
                "survey_aggregate_snapshot_id": (
                    survey_aggregate_snapshot_id_by_conversation_id.get(conversation_id)
                ),
                "conversation_content_id": state.conversation_content_id,
                "view_reason": ConversationViewSnapshotReasonEnum.analysis_completed,
                "preferred_opinion_group_count": state.preferred_opinion_group_count
                if conversation_id in premium_analysis_conversation_ids
                else None,
                "is_closed": state.is_closed,
                "opinion_count": counters.opinion_count,
                "vote_count": len(numerical.votes),
                "participant_count": numerical.participant_count,
                "total_opinion_count": counters.total_opinion_count,
                "total_vote_count": counters.total_vote_count,
                "total_participant_count": counters.total_participant_count,
                "moderated_opinion_count": counters.moderated_opinion_count,
                "hidden_opinion_count": counters.hidden_opinion_count,
                "activated_at": None
                if conversation_id in close_replacement_generations
                or (
                    not state.is_closed
                    and state.ai_labeling_enabled
                    and ai_generation_expected
                    and selected is not None
                )
                else func.now(),
            }
        )

    view_rows = session.execute(
        sqlalchemy_insert(ConversationViewSnapshot)
        .values(view_snapshot_values)
        .returning(
            ConversationViewSnapshot.id,
            ConversationViewSnapshot.conversation_id,
            ConversationViewSnapshot.opinion_group_spec_id,
        )
    ).all()
    view_snapshot_id_by_pair = {
        (row.conversation_id, row.opinion_group_spec_id): row.id for row in view_rows
    }

    return {
        pair: _PersistedConversationViewSnapshot(
            view_snapshot_id=view_snapshot_id_by_pair[pair],
            selected_candidate=selected_by_pair[pair],
            conversation_state=state_by_conversation_id[pair[0]],
            opinion_count=counters_by_conversation_id[pair[0]].opinion_count,
            vote_count=len(inputs_by_conversation_id[pair[0]].numerical.votes),
            participant_count=inputs_by_conversation_id[pair[0]].numerical.participant_count,
        )
        for pair in unique_pairs
    }


def _persist_conversation_view_snapshots(
    session: Session,
    *,
    claims: list[ClaimedWorkItem],
    snapshot_id_by_conversation_id: dict[int, int],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
    counters_by_conversation_id: Mapping[int, AnalysisViewCounters],
    bundles_by_conversation_id: dict[int, ComputedAnalysisBundle],
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    survey_aggregate_snapshot_id_by_conversation_id: dict[int, int],
    premium_analysis_conversation_ids: set[int],
    ai_generation_expected: bool,
) -> tuple[
    dict[tuple[int, int], _PersistedConversationViewSnapshot],
    dict[tuple[int, int], list[_CheckpointCandidateOption]],
]:
    displayable_options_by_pair = _current_checkpoint_candidate_options_by_pair(
        claims=claims,
        snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
        candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
        bundles_by_conversation_id=bundles_by_conversation_id,
        computed_at=datetime.now(UTC),
    )
    pairs = [
        (claim.conversation_id, claim.opinion_group_spec_id)
        for claim in claims
        if claim.conversation_id in snapshot_id_by_conversation_id
    ]
    if not pairs:
        return {}, {}

    # The view snapshot is the consistency boundary for counts and analysis.
    # A selected candidate only controls display/checkpoint/AI-label side effects.
    selected_by_pair: dict[tuple[int, int], _CheckpointCandidateOption | None] = {}
    for pair in pairs:
        options = displayable_options_by_pair.get(pair, [])
        selected = _select_checkpoint_candidate(options)
        selected_by_pair[pair] = selected

    persisted_view_snapshots_by_pair = _persist_conversation_view_snapshot_rows(
        session,
        pairs=pairs,
        snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
        inputs_by_conversation_id=inputs_by_conversation_id,
        counters_by_conversation_id=counters_by_conversation_id,
        selected_by_pair=selected_by_pair,
        survey_aggregate_snapshot_id_by_conversation_id=(
            survey_aggregate_snapshot_id_by_conversation_id
        ),
        premium_analysis_conversation_ids=premium_analysis_conversation_ids,
        ai_generation_expected=ai_generation_expected,
        close_replacement_generations={
            claim.conversation_id: claim.data_generation
            for claim in claims
            if claim.uses_closing_inputs
        },
    )
    return persisted_view_snapshots_by_pair, displayable_options_by_pair


def _advance_selected_live_results(session: Session, *, view_ids: list[int]) -> set[int]:
    close = ConversationAnalysisClose
    published = (
        select(ConversationViewSnapshot.id)
        .join(
            AnalysisSnapshot, AnalysisSnapshot.id == ConversationViewSnapshot.analysis_snapshot_id
        )
        .join(
            OpinionGroupSpec, OpinionGroupSpec.id == ConversationViewSnapshot.opinion_group_spec_id
        )
        .join(AnalysisSpec, AnalysisSpec.id == OpinionGroupSpec.analysis_spec_id)
        .where(
            ConversationViewSnapshot.id.in_(view_ids),
            ConversationViewSnapshot.conversation_id == close.conversation_id,
            ConversationViewSnapshot.close_replacement_generation.is_(None),
            ConversationViewSnapshot.activated_at.is_not(None),
            AnalysisSnapshot.data_generation == close.requested_result_revision,
            AnalysisSpec.analysis_family == AnalysisFamilyEnum.opinion_groups,
        )
        .exists()
    )
    return set(
        session.scalars(
            update(close)
            .where(
                close.conversation_id.in_(
                    select(ConversationViewSnapshot.conversation_id).where(
                        ConversationViewSnapshot.id.in_(view_ids)
                    )
                ),
                select(Conversation.id).where(current_polis_close_condition()).exists(),
                close.selected_input_mode == AnalysisInputMode.live,
                or_(
                    close.served_input_mode != AnalysisInputMode.live,
                    close.served_result_revision.is_distinct_from(close.requested_result_revision),
                ),
                published,
            )
            .values(
                served_input_mode=AnalysisInputMode.live,
                served_result_revision=close.requested_result_revision,
                selection_revision=close.selection_revision + 1,
            )
            .returning(close.conversation_id)
        )
    )


def _queue_conversation_analysis_updated_events_for_view_snapshots(
    session: Session,
    *,
    conversation_view_snapshot_ids: list[int],
    published_close_replacement: bool = False,
    closed_selection_changed: bool = False,
    closing_checkpoint_ids: tuple[int, ...] = (),
) -> None:
    if not conversation_view_snapshot_ids:
        return
    displayable_group_counts_by_view_snapshot_id = (
        _fetch_displayable_group_counts_by_view_snapshot_id(
            session,
            conversation_view_snapshot_ids=conversation_view_snapshot_ids,
        )
    )

    checkpoint_rows = session.execute(
        select(ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id).where(
            ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id.in_(
                sorted(set(conversation_view_snapshot_ids))
            )
        )
    ).all()
    checkpoint_view_snapshot_ids = {row.conversation_view_snapshot_id for row in checkpoint_rows}

    rows = session.execute(
        select(
            Conversation.slug_id,
            Conversation.id.label("conversation_id"),
            ConversationViewSnapshot.id,
            ConversationViewSnapshot.analysis_snapshot_id,
            ConversationViewSnapshot.opinion_count,
            ConversationViewSnapshot.vote_count,
            ConversationViewSnapshot.participant_count,
            ConversationViewSnapshot.total_opinion_count,
            ConversationViewSnapshot.total_vote_count,
            ConversationViewSnapshot.total_participant_count,
            ConversationViewSnapshot.moderated_opinion_count,
            ConversationViewSnapshot.hidden_opinion_count,
            ConversationViewSnapshot.is_closed,
            Conversation.closed_finalized_at,
        )
        .join(Conversation, Conversation.id == ConversationViewSnapshot.conversation_id)
        .where(
            and_(
                ConversationViewSnapshot.id.in_(sorted(set(conversation_view_snapshot_ids))),
                ConversationViewSnapshot.close_replacement_generation.is_not(None)
                if published_close_replacement
                else ConversationViewSnapshot.activated_at.is_not(None),
                ConversationViewSnapshot.analysis_snapshot_id.is_not(None),
            )
        )
    ).all()
    finalized_view_ids = [row.id for row in rows if row.closed_finalized_at is not None]
    selected_live_conversations: set[int] = (
        _advance_selected_live_results(session, view_ids=finalized_view_ids)
        if finalized_view_ids and not published_close_replacement
        else set()
    )
    created_at = datetime.now(UTC)
    timestamp = int(created_at.timestamp() * 1000)
    values = [
        {
            "event_type": "conversation_analysis_updated",
            "created_at": created_at,
            "payload": {
                "conversationSlugId": row.slug_id,
                "conversationViewSnapshotId": row.id,
                "analysisSnapshotId": row.analysis_snapshot_id,
                "changeKind": "snapshot",
                **(
                    {"closedSelectionChanged": True}
                    if closed_selection_changed
                    or row.conversation_id in selected_live_conversations
                    else {}
                ),
                **(
                    {"closingCheckpointIds": list(closing_checkpoint_ids)}
                    if closing_checkpoint_ids
                    else {}
                ),
                "checkpointChanged": row.id in checkpoint_view_snapshot_ids,
                "displayableGroupCounts": displayable_group_counts_by_view_snapshot_id.get(
                    row.id,
                    [],
                ),
                "opinionCount": row.opinion_count,
                "voteCount": row.vote_count,
                "participantCount": row.participant_count,
                "totalOpinionCount": row.total_opinion_count,
                "totalVoteCount": row.total_vote_count,
                "totalParticipantCount": row.total_participant_count,
                "moderatedOpinionCount": row.moderated_opinion_count,
                "hiddenOpinionCount": row.hidden_opinion_count,
                "isClosed": row.is_closed,
                "timestamp": timestamp,
            },
        }
        for row in rows
        if row.analysis_snapshot_id is not None
    ]
    if not values:
        return

    session.execute(sqlalchemy_insert(RealtimeEventOutbox).values(values))


def _fetch_displayable_group_counts_by_view_snapshot_id(
    session: Session,
    *,
    conversation_view_snapshot_ids: list[int],
) -> dict[int, list[int]]:
    if not conversation_view_snapshot_ids:
        return {}

    rows = session.execute(
        select(
            ConversationViewSnapshot.id.label("conversation_view_snapshot_id"),
            OpinionGroupVariant.group_count,
        )
        .join(
            AnalysisSnapshotResult,
            and_(
                AnalysisSnapshotResult.analysis_snapshot_id
                == ConversationViewSnapshot.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id
                == ConversationViewSnapshot.opinion_group_spec_id,
            ),
        )
        .join(
            OpinionGroupCandidate,
            OpinionGroupCandidate.snapshot_result_id == AnalysisSnapshotResult.id,
        )
        .join(
            OpinionGroupVariant,
            OpinionGroupVariant.id == OpinionGroupCandidate.opinion_group_variant_id,
        )
        .join(
            OpinionGroupCandidateAssessment,
            OpinionGroupCandidateAssessment.candidate_id == OpinionGroupCandidate.id,
        )
        .where(
            and_(
                ConversationViewSnapshot.id.in_(sorted(set(conversation_view_snapshot_ids))),
                AnalysisSnapshotResult.outcome == AnalysisResultOutcomeEnum.success,
                OpinionGroupCandidate.outcome == AnalysisResultOutcomeEnum.success,
                OpinionGroupCandidateAssessment.hidden_reason.is_(None),
                OpinionGroupCandidateAssessment.selection_score.is_not(None),
            )
        )
        .order_by(ConversationViewSnapshot.id, OpinionGroupVariant.group_count)
    ).all()

    group_counts_by_view_snapshot_id: dict[int, list[int]] = {}
    for row in rows:
        group_counts_by_view_snapshot_id.setdefault(
            row.conversation_view_snapshot_id,
            [],
        ).append(row.group_count)
    return group_counts_by_view_snapshot_id


def _create_lineage_description_work_rows(
    session: Session,
    *,
    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot],
    eager_ai_candidate_ids_by_pair: dict[tuple[int, int], set[int]],
    ai_generation_expected: bool,
) -> list[int]:
    if not ai_generation_expected or not persisted_view_snapshots_by_pair:
        return []

    work_values_by_lineage_id: dict[int, _LineageDescriptionWorkInsertValue] = {}
    for pair, persisted in persisted_view_snapshots_by_pair.items():
        if persisted.selected_candidate is None:
            continue

        if not persisted.conversation_state.ai_labeling_enabled:
            continue
        conversation_id, _opinion_group_spec_id = pair
        candidate_ids = eager_ai_candidate_ids_by_pair.get(pair, set())
        if not candidate_ids:
            continue

        lineage_rows = session.execute(
            select(
                OpinionGroup.lineage_id,
                OpinionGroup.candidate_id,
            )
            .join(OpinionGroupLineage, OpinionGroupLineage.id == OpinionGroup.lineage_id)
            .where(
                and_(
                    OpinionGroup.candidate_id.in_(sorted(candidate_ids)),
                    OpinionGroup.lineage_id.is_not(None),
                    OpinionGroupLineage.system_description_id.is_(None),
                )
            )
            .order_by(OpinionGroup.candidate_id, OpinionGroup.id)
        ).all()
        for row in lineage_rows:
            if row.lineage_id is None or row.lineage_id in work_values_by_lineage_id:
                continue
            work_values_by_lineage_id[row.lineage_id] = {
                "lineage_id": row.lineage_id,
                "conversation_id": conversation_id,
                "source_candidate_id": row.candidate_id,
            }

    if not work_values_by_lineage_id:
        return []

    insert_query = pg_insert(OpinionGroupLineageDescriptionWork).values(
        list(work_values_by_lineage_id.values())
    )
    session.execute(
        insert_query.on_conflict_do_update(
            index_elements=[OpinionGroupLineageDescriptionWork.lineage_id],
            set_={
                "conversation_id": insert_query.excluded.conversation_id,
                "source_candidate_id": insert_query.excluded.source_candidate_id,
                "updated_at": func.now(),
            },
            where=OpinionGroupLineageDescriptionWork.lease_token.is_(None),
        )
    )
    return sorted({value["conversation_id"] for value in work_values_by_lineage_id.values()})


def _fetch_existing_checkpoint_reason_rows(
    session: Session,
    *,
    pairs: list[tuple[int, int]],
) -> list[_ExistingCheckpointReason]:
    if not pairs:
        return []

    rows = session.execute(
        select(
            ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id,
            ConversationViewSnapshotCheckpointReason.conversation_id,
            ConversationViewSnapshotCheckpointReason.opinion_group_spec_id,
            ConversationViewSnapshotCheckpointReason.reason,
            ConversationViewSnapshotCheckpointReason.group_count,
            ConversationViewSnapshotCheckpointReason.participant_milestone,
            ConversationViewSnapshotCheckpointReason.vote_milestone,
        )
        .join(
            ConversationViewSnapshot,
            ConversationViewSnapshot.id
            == ConversationViewSnapshotCheckpointReason.conversation_view_snapshot_id,
        )
        .where(
            and_(
                tuple_(
                    ConversationViewSnapshotCheckpointReason.conversation_id,
                    ConversationViewSnapshotCheckpointReason.opinion_group_spec_id,
                ).in_(pairs),
                ConversationViewSnapshot.activated_at.is_not(None),
            )
        )
    ).all()
    return [
        _ExistingCheckpointReason(
            conversation_view_snapshot_id=row.conversation_view_snapshot_id,
            conversation_id=row.conversation_id,
            opinion_group_spec_id=row.opinion_group_spec_id,
            reason=row.reason,
            group_count=row.group_count,
            participant_milestone=row.participant_milestone,
            vote_milestone=row.vote_milestone,
        )
        for row in rows
    ]


def _checkpoint_reason_values(
    session: Session,
    *,
    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot],
    current_options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]],
) -> list[_CheckpointReasonInsertValue]:
    persisted_view_snapshots_by_pair = {
        pair: persisted
        for pair, persisted in persisted_view_snapshots_by_pair.items()
        if not persisted.conversation_state.is_finalized
    }
    if not persisted_view_snapshots_by_pair:
        return []

    pairs = sorted(persisted_view_snapshots_by_pair)
    existing_rows = _fetch_existing_checkpoint_reason_rows(session, pairs=pairs)
    existing_first_displayable_pairs = {
        (row.conversation_id, row.opinion_group_spec_id)
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.first_displayable_analysis
    }
    existing_group_count_pairs = {
        (row.conversation_id, row.opinion_group_spec_id, row.group_count)
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.first_group_count_available
        and row.group_count is not None
    }
    existing_participant_milestone_pairs = {
        (row.conversation_id, row.opinion_group_spec_id, row.participant_milestone)
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.major_participation_milestone
    }
    existing_vote_milestone_pairs = {
        (row.conversation_id, row.opinion_group_spec_id, row.vote_milestone)
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.major_vote_milestone
    }
    existing_default_change_view_snapshot_ids = {
        row.conversation_view_snapshot_id
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.default_group_count_changed
    }
    current_view_snapshot_ids = [
        view_snapshot.view_snapshot_id
        for view_snapshot in persisted_view_snapshots_by_pair.values()
    ]
    previous_selected_by_pair = fetch_previous_selected_view_snapshots_by_pair(
        session,
        pairs=pairs,
        current_view_snapshot_ids=current_view_snapshot_ids,
    )
    previous_checkpoint_selected_by_pair = fetch_previous_selected_view_snapshots_by_pair(
        session,
        pairs=pairs,
        current_view_snapshot_ids=current_view_snapshot_ids,
        checkpoint_only=True,
    )
    previous_group_count_pairs = {
        (row.conversation_id, row.opinion_group_spec_id, row.group_count)
        for row in existing_rows
        if row.reason == ConversationViewSnapshotCheckpointReasonEnum.first_group_count_available
        and row.group_count is not None
    }

    reason_values: list[_CheckpointReasonInsertValue] = []
    for pair, persisted in persisted_view_snapshots_by_pair.items():
        conversation_id, opinion_group_spec_id = pair
        selected = persisted.selected_candidate
        if selected is None:
            continue

        if pair not in existing_first_displayable_pairs and pair not in previous_selected_by_pair:
            reason_values.append(
                _checkpoint_reason_insert_value(
                    conversation_view_snapshot_id=persisted.view_snapshot_id,
                    conversation_id=conversation_id,
                    opinion_group_spec_id=opinion_group_spec_id,
                    reason=ConversationViewSnapshotCheckpointReasonEnum.first_displayable_analysis,
                )
            )

        for option in current_options_by_pair.get(pair, []):
            group_count_key = (conversation_id, opinion_group_spec_id, option.group_count)
            if (
                group_count_key not in existing_group_count_pairs
                and group_count_key not in previous_group_count_pairs
            ):
                reason_values.append(
                    _checkpoint_reason_insert_value(
                        conversation_view_snapshot_id=persisted.view_snapshot_id,
                        conversation_id=conversation_id,
                        opinion_group_spec_id=opinion_group_spec_id,
                        reason=ConversationViewSnapshotCheckpointReasonEnum.first_group_count_available,
                        group_count=option.group_count,
                    )
                )

        previous_checkpoint_selected = previous_checkpoint_selected_by_pair.get(pair)
        if (
            previous_checkpoint_selected is not None
            and previous_checkpoint_selected.group_count != selected.group_count
            and persisted.view_snapshot_id not in existing_default_change_view_snapshot_ids
        ):
            reason_values.append(
                _checkpoint_reason_insert_value(
                    conversation_view_snapshot_id=persisted.view_snapshot_id,
                    conversation_id=conversation_id,
                    opinion_group_spec_id=opinion_group_spec_id,
                    reason=ConversationViewSnapshotCheckpointReasonEnum.default_group_count_changed,
                    group_count=selected.group_count,
                    previous_group_count=previous_checkpoint_selected.group_count,
                )
            )

        for participant_milestone in _checkpoint_milestones_at_or_below(
            count=persisted.participant_count,
            seeds=PARTICIPANT_MILESTONE_SEEDS,
        ):
            milestone_key = (conversation_id, opinion_group_spec_id, participant_milestone)
            if milestone_key in existing_participant_milestone_pairs:
                continue
            reason_values.append(
                _checkpoint_reason_insert_value(
                    conversation_view_snapshot_id=persisted.view_snapshot_id,
                    conversation_id=conversation_id,
                    opinion_group_spec_id=opinion_group_spec_id,
                    reason=ConversationViewSnapshotCheckpointReasonEnum.major_participation_milestone,
                    participant_count=persisted.participant_count,
                    participant_milestone=participant_milestone,
                )
            )

        for vote_milestone in _checkpoint_milestones_at_or_below(
            count=persisted.vote_count,
            seeds=VOTE_MILESTONE_SEEDS,
        ):
            milestone_key = (conversation_id, opinion_group_spec_id, vote_milestone)
            if milestone_key in existing_vote_milestone_pairs:
                continue
            reason_values.append(
                _checkpoint_reason_insert_value(
                    conversation_view_snapshot_id=persisted.view_snapshot_id,
                    conversation_id=conversation_id,
                    opinion_group_spec_id=opinion_group_spec_id,
                    reason=ConversationViewSnapshotCheckpointReasonEnum.major_vote_milestone,
                    vote_count=persisted.vote_count,
                    vote_milestone=vote_milestone,
                )
            )

    return reason_values


def _persist_checkpoint_reasons(
    session: Session,
    *,
    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot],
    current_options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]],
) -> None:
    reason_values = _checkpoint_reason_values(
        session,
        persisted_view_snapshots_by_pair=persisted_view_snapshots_by_pair,
        current_options_by_pair=current_options_by_pair,
    )
    if not reason_values:
        return

    dialect_name = session.get_bind().dialect.name
    if dialect_name == "sqlite":
        statement = (
            sqlite_insert(ConversationViewSnapshotCheckpointReason)
            .values(reason_values)
            .on_conflict_do_nothing()
        )
    else:
        statement = (
            pg_insert(ConversationViewSnapshotCheckpointReason)
            .values(reason_values)
            .on_conflict_do_nothing()
        )
    session.execute(statement)


def _checkpoint_context_for_activated_view_snapshots(
    session: Session,
    *,
    conversation_view_snapshot_ids: list[int],
) -> tuple[
    dict[tuple[int, int], _PersistedConversationViewSnapshot],
    dict[tuple[int, int], list[_CheckpointCandidateOption]],
]:
    if not conversation_view_snapshot_ids:
        return {}, {}

    unique_view_snapshot_ids = sorted(set(conversation_view_snapshot_ids))
    rows = session.execute(
        select(
            ConversationViewSnapshot.id.label("view_snapshot_id"),
            ConversationViewSnapshot.conversation_id,
            ConversationViewSnapshot.opinion_group_spec_id,
            ConversationViewSnapshot.analysis_snapshot_id,
            ConversationViewSnapshot.conversation_content_id,
            ConversationViewSnapshot.is_closed,
            ConversationViewSnapshot.opinion_count,
            ConversationViewSnapshot.vote_count,
            ConversationViewSnapshot.participant_count,
            ConversationViewSnapshot.created_at,
            OpinionGroupCandidate.id.label("candidate_id"),
            OpinionGroupVariant.group_count,
            OpinionGroupCandidateAssessment.selection_score,
        )
        .select_from(ConversationViewSnapshot)
        .join(
            AnalysisSnapshotResult,
            and_(
                AnalysisSnapshotResult.analysis_snapshot_id
                == ConversationViewSnapshot.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id
                == ConversationViewSnapshot.opinion_group_spec_id,
            ),
        )
        .join(
            OpinionGroupCandidate,
            OpinionGroupCandidate.snapshot_result_id == AnalysisSnapshotResult.id,
        )
        .join(
            OpinionGroupVariant,
            OpinionGroupVariant.id == OpinionGroupCandidate.opinion_group_variant_id,
        )
        .outerjoin(
            OpinionGroupCandidateAssessment,
            OpinionGroupCandidateAssessment.candidate_id == OpinionGroupCandidate.id,
        )
        .where(
            and_(
                ConversationViewSnapshot.id.in_(unique_view_snapshot_ids),
                ConversationViewSnapshot.activated_at.is_not(None),
                ConversationViewSnapshot.analysis_snapshot_id.is_not(None),
                AnalysisSnapshotResult.outcome == AnalysisResultOutcomeEnum.success,
                OpinionGroupCandidate.outcome == AnalysisResultOutcomeEnum.success,
                OpinionGroupCandidateAssessment.hidden_reason.is_(None),
            )
        )
    ).all()

    metadata_by_pair: dict[
        tuple[int, int],
        tuple[int, _ConversationViewSnapshotState, int, int, int],
    ] = {}
    current_options_by_pair: dict[tuple[int, int], list[_CheckpointCandidateOption]] = {}
    for row in rows:
        if row.analysis_snapshot_id is None:
            continue
        pair = (row.conversation_id, row.opinion_group_spec_id)
        metadata_by_pair[pair] = (
            row.view_snapshot_id,
            _ConversationViewSnapshotState(
                conversation_content_id=row.conversation_content_id,
                ai_labeling_enabled=True,
                is_closed=row.is_closed,
                preferred_opinion_group_count=None,
            ),
            row.opinion_count,
            row.vote_count,
            row.participant_count,
        )
        current_options_by_pair.setdefault(pair, []).append(
            _CheckpointCandidateOption(
                conversation_id=row.conversation_id,
                opinion_group_spec_id=row.opinion_group_spec_id,
                snapshot_id=row.analysis_snapshot_id,
                candidate_id=row.candidate_id,
                group_count=row.group_count,
                selection_score=row.selection_score,
                data_generation=0,
                created_at=row.created_at,
            )
        )

    persisted_view_snapshots_by_pair: dict[tuple[int, int], _PersistedConversationViewSnapshot] = {}
    for pair, options in current_options_by_pair.items():
        metadata = metadata_by_pair.get(pair)
        if metadata is None:
            continue
        view_snapshot_id, state, opinion_count, vote_count, participant_count = metadata
        persisted_view_snapshots_by_pair[pair] = _PersistedConversationViewSnapshot(
            view_snapshot_id=view_snapshot_id,
            selected_candidate=_select_checkpoint_candidate(options),
            conversation_state=state,
            opinion_count=opinion_count,
            vote_count=vote_count,
            participant_count=participant_count,
        )

    return persisted_view_snapshots_by_pair, current_options_by_pair


def materialize_checkpoint_reasons_for_activated_view_snapshots(
    session: Session,
    *,
    conversation_view_snapshot_ids: list[int],
    checkpoint_activation_context: CheckpointActivationContext | None = None,
) -> None:
    if checkpoint_activation_context is None:
        persisted_view_snapshots_by_pair, current_options_by_pair = (
            _checkpoint_context_for_activated_view_snapshots(
                session,
                conversation_view_snapshot_ids=conversation_view_snapshot_ids,
            )
        )
    else:
        activated_view_snapshot_ids = set(conversation_view_snapshot_ids)
        persisted_view_snapshots_by_pair = {
            pair: persisted
            for pair, persisted in (
                checkpoint_activation_context.persisted_view_snapshots_by_pair.items()
            )
            if persisted.view_snapshot_id in activated_view_snapshot_ids
        }
        current_options_by_pair = {
            pair: checkpoint_activation_context.current_options_by_pair.get(pair, [])
            for pair in persisted_view_snapshots_by_pair
        }
        missing_view_snapshot_ids = activated_view_snapshot_ids - {
            persisted.view_snapshot_id for persisted in persisted_view_snapshots_by_pair.values()
        }
        if missing_view_snapshot_ids:
            db_persisted_view_snapshots_by_pair, db_current_options_by_pair = (
                _checkpoint_context_for_activated_view_snapshots(
                    session,
                    conversation_view_snapshot_ids=sorted(missing_view_snapshot_ids),
                )
            )
            persisted_view_snapshots_by_pair.update(db_persisted_view_snapshots_by_pair)
            current_options_by_pair.update(db_current_options_by_pair)

    _persist_checkpoint_reasons(
        session,
        persisted_view_snapshots_by_pair=persisted_view_snapshots_by_pair,
        current_options_by_pair=current_options_by_pair,
    )


def _fetch_conversation_content_id_by_conversation_id(
    session: Session,
    *,
    conversation_ids: list[int],
) -> dict[int, int | None]:
    if not conversation_ids:
        return {}
    rows = session.execute(
        select(Conversation.id, Conversation.current_content_id).where(
            Conversation.id.in_(sorted(set(conversation_ids)))
        )
    ).all()
    return {row.id: row.current_content_id for row in rows}


def persist_survey_aggregate_snapshots(
    session: Session,
    *,
    claims: list[ClaimedWorkItem],
    snapshot_id_by_conversation_id: dict[int, int],
    populations_by_conversation_id: dict[int, SurveyAggregatePopulation],
    initial_close_conversation_ids: frozenset[int] = frozenset(),
) -> dict[int, int]:
    # Withdrawals scrub saved answers under the exclusive side of this lock.
    # Don't reinsert an answer loaded just before a withdrawal committed.
    session.execute(
        select(ConversationExportDisclosure.conversation_id)
        .where(
            ConversationExportDisclosure.conversation_id.in_(
                [claim.conversation_id for claim in claims]
            )
        )
        .order_by(ConversationExportDisclosure.conversation_id)
        .with_for_update(read=True)
    ).all()
    configs_by_conversation_id = _fetch_active_survey_configs(
        session,
        conversation_ids=[claim.conversation_id for claim in claims],
    )
    if not configs_by_conversation_id:
        return {}

    responses_by_conversation_id = _fetch_survey_responses(
        session,
        conversation_ids=list(configs_by_conversation_id),
    )
    aggregate_by_conversation_id: dict[int, SurveyAggregateBuildResult] = {}
    closing_choices_by_conversation_id: dict[int, list[SurveyChoiceAnswer[int]]] = {}
    for claim in claims:
        config = configs_by_conversation_id.get(claim.conversation_id)
        if config is None:
            continue
        population = populations_by_conversation_id[claim.conversation_id]
        choices = prepare_survey_choice_answers(
            config=config,
            responses=(
                response
                for response in responses_by_conversation_id.get(claim.conversation_id, [])
                if response.participant_id in population.local_index_by_user_id
            ),
            participant_key_for=lambda user_id: user_id,
        )
        aggregate_by_conversation_id[claim.conversation_id] = (
            build_suppressed_survey_choice_aggregates(
                questions=config.questions,
                answers=choices,
                group_memberships=population.group_memberships,
            )
        )
        if claim.conversation_id in initial_close_conversation_ids:
            closing_choices_by_conversation_id[claim.conversation_id] = [
                SurveyChoiceAnswer(
                    participant_key=population.local_index_by_user_id[choice.participant_key],
                    question_slug_id=choice.question_slug_id,
                    option_slug_ids=choice.option_slug_ids,
                )
                for choice in choices
            ]

    if not aggregate_by_conversation_id:
        return {}

    snapshot_rows = session.execute(
        sqlalchemy_insert(SurveyAggregateSnapshot)
        .values(
            [
                {
                    "conversation_id": conversation_id,
                    "analysis_snapshot_id": snapshot_id_by_conversation_id[conversation_id],
                    "survey_config_id": configs_by_conversation_id[conversation_id].id,
                    "survey_config_revision": configs_by_conversation_id[
                        conversation_id
                    ].current_revision,
                    "suppression_threshold": PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
                    "export_answers_captured": True,
                }
                for conversation_id in aggregate_by_conversation_id
            ]
        )
        .returning(SurveyAggregateSnapshot.id, SurveyAggregateSnapshot.conversation_id)
    ).all()
    aggregate_snapshot_id_by_conversation_id = {
        row.conversation_id: row.id for row in snapshot_rows
    }

    answer_values: list[dict[str, object]] = []
    for conversation_id, aggregate_id in aggregate_snapshot_id_by_conversation_id.items():
        config = configs_by_conversation_id[conversation_id]
        counted = populations_by_conversation_id[conversation_id].local_index_by_user_id
        for response in responses_by_conversation_id.get(conversation_id, []):
            if response.participant_id not in counted or response.withdrawn:
                continue
            if not config.is_optional and not is_survey_response_complete_valid(
                config=config, response=response
            ):
                continue
            base: dict[str, object] = {
                "snapshot_id": aggregate_id,
                "response_id": response.response_id,
                "completed": response.completed,
                "answer_id": None,
                "question_content_id": None,
                "option_content_id": None,
                "option_selection_id": None,
                "answer_text": None,
                "other_text": None,
            }
            for question in config.questions:
                answer = response.answers_by_question_id.get(question.id)
                if (
                    answer is None
                    or answer.answered_question_semantic_version
                    != question.current_semantic_version
                ):
                    continue
                fields = {
                    **base,
                    "answer_id": answer.answer_id,
                    "question_content_id": question.content_id,
                }
                if question.question_type.value == "choice" and answer.option_slug_ids:
                    for option in question.options:
                        selection = answer.selections.get(option.slug_id)
                        if selection is not None:
                            answer_values.append(
                                {
                                    **fields,
                                    "option_content_id": option.content_id,
                                    "option_selection_id": selection[0],
                                    "other_text": selection[1] if option.allows_text else None,
                                }
                            )
                else:
                    text = answer.export_text()
                    if text is not None or config.is_optional or not question.is_required:
                        answer_values.append({**fields, "answer_text": text})
            # Completion survives clearing the last answer, but not withdrawal of the response.
            if response.completed:
                answer_values.append(base)
    for chunk in _iter_chunks(answer_values, chunk_size=_max_rows_per_insert(column_count=9)):
        session.execute(sqlalchemy_insert(SurveyExportAnswer).values(chunk))

    # An empty SQLAlchemy multi-row insert becomes DEFAULT VALUES, not a no-op.
    question_values: list[dict[str, object]] = [
        {
            "survey_aggregate_snapshot_id": aggregate_snapshot_id_by_conversation_id[
                conversation_id
            ],
            "survey_question_id": question.survey_question_id,
            "question_slug_id": question.question_slug_id,
            "question_order": question.question_order,
            "question_type": question.question_type,
            "question_text": question.question_text,
            "is_required": question.is_required,
            "is_public_aggregate_suppression_enabled": (
                question.is_public_aggregate_suppression_enabled
            ),
            "question_semantic_version": question.question_semantic_version,
        }
        for conversation_id, aggregate in aggregate_by_conversation_id.items()
        for question in aggregate.questions
    ]
    question_id_by_conversation_key: dict[tuple[int, str], int] = {}
    if question_values:
        question_rows = session.execute(
            sqlalchemy_insert(SurveyAggregateQuestion)
            .values(question_values)
            .returning(
                SurveyAggregateQuestion.id,
                SurveyAggregateQuestion.survey_aggregate_snapshot_id,
                SurveyAggregateQuestion.question_slug_id,
            )
        ).all()
        conversation_id_by_aggregate_snapshot_id = {
            aggregate_snapshot_id: conversation_id
            for conversation_id, aggregate_snapshot_id in (
                aggregate_snapshot_id_by_conversation_id.items()
            )
        }
        question_id_by_conversation_key = {
            (
                conversation_id_by_aggregate_snapshot_id[row.survey_aggregate_snapshot_id],
                row.question_slug_id,
            ): row.id
            for row in question_rows
        }

    option_values: list[dict[str, object]] = [
        {
            "survey_aggregate_question_id": question_id_by_conversation_key[
                (conversation_id, option.question_key)
            ],
            "survey_question_option_id": option.survey_question_option_id,
            "option_slug_id": option.option_slug_id,
            "option_order": option.option_order,
            "option_text": option.option_text,
        }
        for conversation_id, aggregate in aggregate_by_conversation_id.items()
        for option in aggregate.options
    ]
    option_id_by_conversation_key: dict[tuple[int, str], int] = {}
    if option_values:
        option_rows = session.execute(
            sqlalchemy_insert(SurveyAggregateOption)
            .values(option_values)
            .returning(
                SurveyAggregateOption.id,
                SurveyAggregateOption.survey_aggregate_question_id,
                SurveyAggregateOption.option_slug_id,
            )
        ).all()
        conversation_key_by_question_id = {
            question_id: conversation_key
            for conversation_key, question_id in question_id_by_conversation_key.items()
        }
        option_id_by_conversation_key = {
            (
                conversation_key_by_question_id[row.survey_aggregate_question_id][0],
                f"{conversation_key_by_question_id[row.survey_aggregate_question_id][1]}:{row.option_slug_id}",
            ): row.id
            for row in option_rows
        }

    result_values: list[dict[str, object]] = [
        {
            "survey_aggregate_snapshot_id": aggregate_snapshot_id_by_conversation_id[
                conversation_id
            ],
            "candidate_id": result.candidate_id,
            "group_id": result.group_id,
            "scope": result.scope,
            "survey_aggregate_question_id": question_id_by_conversation_key[
                (conversation_id, result.question_key)
            ],
            "survey_aggregate_option_id": option_id_by_conversation_key[
                (conversation_id, result.option_key)
            ],
            "suppressed_count": result.suppressed_count,
            "suppressed_percentage": result.suppressed_percentage,
            "full_count": result.full_count,
            "full_percentage": result.full_percentage,
            "respondent_count": result.respondent_count,
            "is_suppressed": result.is_suppressed,
            "suppression_reason": result.suppression_reason,
        }
        for conversation_id, aggregate in aggregate_by_conversation_id.items()
        for result in aggregate.results
    ]
    if result_values:
        chunk_size = _max_rows_per_insert(column_count=12)
        if len(result_values) > chunk_size:
            log.info(
                "[MathUpdaterDB] Chunking survey aggregate results rows=%d max_rows_per_chunk=%d",
                len(result_values),
                chunk_size,
            )
        for chunk in _iter_chunks(result_values, chunk_size=chunk_size):
            session.execute(sqlalchemy_insert(SurveyAggregateResult).values(chunk))

    if closing_choices_by_conversation_id:
        _persist_initial_closing_survey_choices(
            session,
            snapshot_ids_by_conversation_id=snapshot_id_by_conversation_id,
            survey_ids_by_conversation_id=aggregate_snapshot_id_by_conversation_id,
            choices_by_conversation_id=closing_choices_by_conversation_id,
        )
    return aggregate_snapshot_id_by_conversation_id


def _persist_initial_closing_survey_choices(
    session: Session,
    *,
    snapshot_ids_by_conversation_id: dict[int, int],
    survey_ids_by_conversation_id: dict[int, int],
    choices_by_conversation_id: dict[int, list[SurveyChoiceAnswer[int]]],
) -> None:
    # The admitted close already owns the conversation lock. Translate local
    # indices into the complete baseline's coordinate system without account data.
    baseline = AnalysisInputBaseline
    source_rows = session.execute(
        select(
            AnalysisSnapshot.conversation_id,
            baseline.baseline_input_snapshot_id,
            baseline.participant_indices,
        )
        .select_from(AnalysisSnapshot)
        .join(baseline, baseline.input_snapshot_id == AnalysisSnapshot.input_snapshot_id)
        .where(
            AnalysisSnapshot.id.in_(
                [snapshot_ids_by_conversation_id[key] for key in choices_by_conversation_id]
            ),
        )
    ).tuples()
    baseline_by_conversation = {
        conversation_id: (baseline_id, indices)
        for conversation_id, baseline_id, indices in source_rows
    }
    if baseline_by_conversation.keys() != choices_by_conversation_id.keys():
        raise AnalysisWorkStatePersistenceError("Closing survey is missing its numerical baseline")
    session.execute(
        sqlalchemy_insert(AnalysisSurveyChoiceCapture).values(
            [
                {
                    "survey_aggregate_snapshot_id": survey_ids_by_conversation_id[conversation_id],
                    "baseline_input_snapshot_id": baseline_id,
                }
                for conversation_id, (baseline_id, _) in baseline_by_conversation.items()
            ]
        )
    )
    values: list[dict[str, object]] = [
        {
            "survey_aggregate_snapshot_id": survey_ids_by_conversation_id[conversation_id],
            "participant_index": baseline_by_conversation[conversation_id][1][
                answer.participant_key
            ],
            "question_slug_id": answer.question_slug_id,
            "option_slug_ids": list(answer.option_slug_ids),
        }
        for conversation_id, answers in choices_by_conversation_id.items()
        for answer in answers
    ]
    for chunk in _iter_chunks(values, chunk_size=_max_rows_per_insert(column_count=4)):
        session.execute(sqlalchemy_insert(AnalysisSurveyChoice).values(chunk))


def _survey_group_memberships[ParticipantKey](
    *,
    claim: ClaimedWorkItem,
    participant_key_by_local_index: Mapping[int, ParticipantKey],
    bundle: ComputedAnalysisBundle,
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    allowed_candidate_ids: set[int],
    group_id_by_candidate_key: dict[tuple[int, str], int],
) -> list[SurveyAggregateGroupMembership[ParticipantKey]]:
    memberships: list[SurveyAggregateGroupMembership[ParticipantKey]] = []
    for candidate in bundle.candidates:
        if not _is_visible_success_candidate(candidate):
            continue
        candidate_id = candidate_id_by_conversation_variant[
            (claim.conversation_id, candidate.opinion_group_variant_id)
        ]
        if candidate_id not in allowed_candidate_ids:
            continue
        for group in candidate.groups:
            group_id = group_id_by_candidate_key[(candidate_id, group.key)]
            memberships.append(
                SurveyAggregateGroupMembership(
                    candidate_id=candidate_id,
                    group_id=group_id,
                    participant_keys=frozenset(
                        participant_key_by_local_index[local_participant_index]
                        for local_participant_index in group.local_participant_indexes
                        if local_participant_index in participant_key_by_local_index
                    ),
                )
            )
    return memberships


def _persist_regrouped_closing_survey(
    session: Session,
    *,
    claim: ClaimedWorkItem,
    source: ClosingAnalysisResultInput,
    input_snapshot_id: int,
    analysis_snapshot_id: int,
    bundle: ComputedAnalysisBundle,
    candidate_id_by_conversation_variant: dict[tuple[int, int], int],
    allowed_candidate_ids: set[int],
    group_id_by_candidate_key: dict[tuple[int, str], int],
) -> int | None:
    snapshot = SurveyAggregateSnapshot
    capture = AnalysisSurveyChoiceCapture
    baseline = AnalysisInputBaseline
    frozen = (
        session.execute(
            select(snapshot, baseline.participant_indices)
            .select_from(ConversationViewSnapshot)
            .join(snapshot, snapshot.id == ConversationViewSnapshot.survey_aggregate_snapshot_id)
            .join(capture, capture.survey_aggregate_snapshot_id == snapshot.id)
            .join(
                baseline, baseline.baseline_input_snapshot_id == capture.baseline_input_snapshot_id
            )
            .where(
                ConversationViewSnapshot.id == source.source_view_snapshot_id,
                snapshot.conversation_id == claim.conversation_id,
                baseline.input_snapshot_id == input_snapshot_id,
            )
        )
        .tuples()
        .one_or_none()
    )
    if frozen is None:
        return None
    original, participant_indices = frozen
    memberships = _survey_group_memberships(
        claim=claim,
        participant_key_by_local_index=dict(enumerate(participant_indices)),
        bundle=bundle,
        candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
        allowed_candidate_ids=allowed_candidate_ids,
        group_id_by_candidate_key=group_id_by_candidate_key,
    )
    if not memberships:
        return None

    question = SurveyAggregateQuestion
    option = SurveyAggregateOption
    catalogue = session.execute(
        select(question.id, question.question_slug_id, option.id, option.option_slug_id)
        .select_from(question)
        .join(option, option.survey_aggregate_question_id == question.id)
        .where(question.survey_aggregate_snapshot_id == original.id)
        .order_by(question.id, option.option_order, option.id)
    ).tuples()
    question_ids: dict[str, int] = {}
    option_slugs_by_question: dict[str, list[str]] = {}
    option_ids: dict[tuple[str, str], int] = {}
    for question_id, question_slug, option_id, option_slug in catalogue:
        question_ids[question_slug] = question_id
        option_slugs_by_question.setdefault(question_slug, []).append(option_slug)
        option_ids[question_slug, f"{question_slug}:{option_slug}"] = option_id

    choice = AnalysisSurveyChoice
    answers = [
        SurveyChoiceAnswer(
            participant_key=participant_index,
            question_slug_id=question_slug,
            option_slug_ids=tuple(selections),
        )
        for participant_index, question_slug, selections in session.execute(
            select(choice.participant_index, choice.question_slug_id, choice.option_slug_ids).where(
                choice.survey_aggregate_snapshot_id == original.id
            )
        ).tuples()
    ]
    group_results = build_suppressed_survey_choice_results(
        option_slugs_by_question=option_slugs_by_question,
        answers=answers,
        group_memberships=memberships,
        suppression_threshold=original.suppression_threshold,
        include_overall=False,
    )
    regrouped_id = session.execute(
        sqlalchemy_insert(snapshot)
        .values(
            conversation_id=claim.conversation_id,
            analysis_snapshot_id=analysis_snapshot_id,
            survey_config_id=original.survey_config_id,
            survey_config_revision=original.survey_config_revision,
            suppression_threshold=original.suppression_threshold,
            source_survey_aggregate_snapshot_id=original.id,
        )
        .returning(snapshot.id)
    ).scalar_one()

    # The API reads overall rows through the original snapshot reference.
    values: list[dict[str, object]] = [
        {
            "survey_aggregate_snapshot_id": regrouped_id,
            "candidate_id": row.candidate_id,
            "group_id": row.group_id,
            "scope": row.scope,
            "survey_aggregate_question_id": question_ids[row.question_key],
            "survey_aggregate_option_id": option_ids[row.question_key, row.option_key],
            "suppressed_count": row.suppressed_count,
            "suppressed_percentage": row.suppressed_percentage,
            "full_count": row.full_count,
            "full_percentage": row.full_percentage,
            "is_suppressed": row.is_suppressed,
            "suppression_reason": row.suppression_reason,
        }
        for row in group_results
    ]
    for chunk in _iter_chunks(values, chunk_size=_max_rows_per_insert(column_count=12)):
        session.execute(sqlalchemy_insert(SurveyAggregateResult).values(chunk))
    return regrouped_id


def _fetch_active_survey_configs(
    session: Session,
    *,
    conversation_ids: list[int],
    required_for_analysis_only: bool = False,
) -> dict[int, SurveyConfigSnapshot]:
    if not conversation_ids:
        return {}
    required_question_exists = (
        select(SurveyQuestion.id)
        .where(
            SurveyQuestion.survey_config_id == SurveyConfig.id,
            SurveyQuestion.current_content_id.is_not(None),
            SurveyQuestion.is_required.is_(True),
        )
        .exists()
    )
    config_query = select(
        SurveyConfig.id,
        SurveyConfig.conversation_id,
        SurveyConfig.current_revision,
        SurveyConfig.is_optional,
    ).where(
        and_(
            SurveyConfig.conversation_id.in_(sorted(set(conversation_ids))),
            SurveyConfig.deleted_at.is_(None),
        )
    )
    if required_for_analysis_only:
        config_query = config_query.where(
            SurveyConfig.is_optional.is_(False), required_question_exists
        )
    config_rows = session.execute(
        config_query.order_by(SurveyConfig.conversation_id, SurveyConfig.id)
    ).all()
    config_by_conversation_id = {row.conversation_id: row for row in config_rows}
    if not config_by_conversation_id:
        return {}

    question_query = (
        select(
            SurveyQuestion.id,
            SurveyQuestion.survey_config_id,
            SurveyQuestion.slug_id,
            SurveyQuestion.question_type,
            SurveyQuestion.current_semantic_version,
            SurveyQuestion.display_order,
            SurveyQuestion.is_required,
            SurveyQuestion.is_public_aggregate_suppression_enabled,
            SurveyQuestionContent.question_text,
            SurveyQuestionContent.id.label("content_id"),
            SurveyQuestionContent.constraints,
        )
        .join(
            SurveyQuestionContent,
            SurveyQuestion.current_content_id == SurveyQuestionContent.id,
        )
        .where(
            and_(
                SurveyQuestion.survey_config_id.in_(
                    [row.id for row in config_by_conversation_id.values()]
                ),
                SurveyQuestion.current_content_id.is_not(None),
            )
        )
    )
    if required_for_analysis_only:
        question_query = question_query.where(SurveyQuestion.is_required.is_(True))
    question_rows = session.execute(
        question_query.order_by(SurveyQuestion.survey_config_id, SurveyQuestion.display_order)
    ).all()
    question_ids = [row.id for row in question_rows]
    options_by_question_id: dict[int, list[SurveyOptionSnapshot]] = {}
    if question_ids:
        option_rows = session.execute(
            select(
                SurveyQuestionOption.id,
                SurveyQuestionOption.survey_question_id,
                SurveyQuestionOption.slug_id,
                SurveyQuestionOption.display_order,
                SurveyQuestionOptionContent.option_text,
                SurveyQuestionOptionContent.id.label("content_id"),
                SurveyQuestionOption.allows_text,
            )
            .join(
                SurveyQuestionOptionContent,
                SurveyQuestionOption.current_content_id == SurveyQuestionOptionContent.id,
            )
            .where(
                and_(
                    SurveyQuestionOption.survey_question_id.in_(question_ids),
                    SurveyQuestionOption.current_content_id.is_not(None),
                )
            )
            .order_by(
                SurveyQuestionOption.survey_question_id,
                SurveyQuestionOption.display_order,
            )
        ).all()

        for row in option_rows:
            options_by_question_id.setdefault(row.survey_question_id, []).append(
                SurveyOptionSnapshot(
                    id=row.id,
                    slug_id=row.slug_id,
                    display_order=row.display_order,
                    option_text=row.option_text,
                    content_id=row.content_id,
                    allows_text=row.allows_text,
                )
            )

    questions_by_config_id: dict[int, list[SurveyQuestionSnapshot]] = {}
    for row in question_rows:
        constraints = _parse_string_object_dict(row.constraints)
        questions_by_config_id.setdefault(row.survey_config_id, []).append(
            SurveyQuestionSnapshot(
                id=row.id,
                slug_id=row.slug_id,
                display_order=row.display_order,
                question_type=row.question_type,
                question_text=row.question_text,
                content_id=row.content_id,
                is_required=row.is_required,
                is_public_aggregate_suppression_enabled=(
                    row.is_public_aggregate_suppression_enabled
                ),
                current_semantic_version=row.current_semantic_version,
                constraints=constraints,
                options=options_by_question_id.get(row.id, []),
            )
        )

    return {
        conversation_id: SurveyConfigSnapshot(
            id=row.id,
            current_revision=row.current_revision,
            is_optional=row.is_optional,
            questions=questions_by_config_id.get(row.id, []),
        )
        for conversation_id, row in config_by_conversation_id.items()
    }


def _fetch_survey_responses(
    session: Session,
    *,
    conversation_ids: list[int],
    analysis_voters_only: bool = False,
) -> dict[int, list[SurveyResponseSnapshot]]:
    if not conversation_ids:
        return {}
    response_query = (
        select(
            SurveyResponse.id,
            SurveyResponse.conversation_id,
            SurveyResponse.participant_id,
            SurveyResponse.withdrawn_at,
            SurveyResponse.completed_at,
        )
        .join(User, User.id == SurveyResponse.participant_id)
        .where(
            and_(
                SurveyResponse.conversation_id.in_(sorted(set(conversation_ids))),
                User.is_deleted.is_(False),
            )
        )
    )
    if analysis_voters_only:
        response_query = response_query.where(
            select(Vote.id)
            .join(Opinion, Opinion.id == Vote.opinion_id)
            .where(
                Vote.author_id == SurveyResponse.participant_id,
                Opinion.conversation_id == SurveyResponse.conversation_id,
                Vote.current_content_id.is_not(None),
                Opinion.current_content_id.is_not(None),
            )
            .exists()
        )
    response_ids_query = response_query.with_only_columns(SurveyResponse.id)
    response_rows = session.execute(response_query).all()
    response_ids = [row.id for row in response_rows]
    answers_by_response_id: dict[int, dict[int, SurveyAnswerSnapshot]] = {
        response_id: {} for response_id in response_ids
    }
    if response_ids:
        answer_rows = session.execute(
            select(
                SurveyAnswer.id,
                SurveyAnswer.survey_response_id,
                SurveyAnswer.survey_question_id,
                SurveyAnswer.answered_question_semantic_version,
                SurveyAnswer.text_value_html,
                SurveyAnswer.text_value_plain_text,
            ).where(
                and_(
                    SurveyAnswer.survey_response_id.in_(response_ids_query),
                    SurveyAnswer.deleted_at.is_(None),
                )
            )
        ).all()
        answer_ids = [row.id for row in answer_rows]
        option_slug_ids_by_answer_id: dict[int, list[str]] = {
            answer_id: [] for answer_id in answer_ids
        }
        selections: dict[int, dict[str, tuple[int, str | None]]] = {}
        if answer_ids:
            option_rows = session.execute(
                select(
                    SurveyAnswerOption.survey_answer_id,
                    SurveyQuestionOption.slug_id,
                    SurveyAnswerOption.id,
                    SurveyAnswerOption.text_value_plain_text,
                )
                .join(
                    SurveyQuestionOption,
                    SurveyAnswerOption.survey_question_option_id == SurveyQuestionOption.id,
                )
                .join(SurveyAnswer, SurveyAnswer.id == SurveyAnswerOption.survey_answer_id)
                .where(
                    and_(
                        SurveyAnswer.survey_response_id.in_(response_ids_query),
                        SurveyAnswer.deleted_at.is_(None),
                        SurveyAnswerOption.deleted_at.is_(None),
                    )
                )
            ).all()
            for row in option_rows:
                selections.setdefault(row.survey_answer_id, {})[row.slug_id] = (
                    row.id,
                    row.text_value_plain_text,
                )
                option_slug_ids_by_answer_id.setdefault(row.survey_answer_id, []).append(
                    row.slug_id
                )
        for row in answer_rows:
            answers_by_response_id.setdefault(row.survey_response_id, {})[
                row.survey_question_id
            ] = SurveyAnswerSnapshot(
                question_id=row.survey_question_id,
                answered_question_semantic_version=(row.answered_question_semantic_version),
                option_slug_ids=option_slug_ids_by_answer_id.get(row.id, []),
                text_value_html=row.text_value_html,
                text_value_plain_text=row.text_value_plain_text,
                answer_id=row.id,
                selections=selections.get(row.id, {}),
            )

    responses_by_conversation_id: dict[int, list[SurveyResponseSnapshot]] = {
        conversation_id: [] for conversation_id in conversation_ids
    }
    for row in response_rows:
        responses_by_conversation_id.setdefault(row.conversation_id, []).append(
            SurveyResponseSnapshot(
                participant_id=row.participant_id,
                withdrawn=row.withdrawn_at is not None,
                response_id=row.id,
                completed=row.completed_at is not None,
                answers_by_question_id=answers_by_response_id.get(row.id, {}),
            )
        )
    return responses_by_conversation_id


def _parse_string_object_dict(value: object) -> dict[str, object]:
    try:
        return STRING_OBJECT_DICT_ADAPTER.validate_python(value)
    except ValidationError:
        return {}


def _checkpoint_session(engine: Engine) -> Session:
    # Config, responses and selections are separate queries. Ordinary answer
    # edits must not mix two committed states into one published checkpoint.
    isolation = "REPEATABLE READ" if engine.dialect.name == "postgresql" else "SERIALIZABLE"
    return Session(engine.execution_options(isolation_level=isolation))


def persist_empty_vote_matrix_results_batch(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    stored_input_snapshots_by_conversation_id: dict[int, StoredInputSnapshot],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
) -> list[int]:
    if not claims:
        return []

    computed_at = datetime.now(UTC)
    opinion_group_spec_ids = sorted({claim.opinion_group_spec_id for claim in claims})

    with _checkpoint_session(engine) as session:
        admission = admit_analysis_publication(session, claims=claims)
        claims = [claim for claim in claims if claim.id in admission.claim_ids]
        if not claims:
            session.commit()
            return []
        _ensure_owned_work_states_locked(session=session, claims=claims)
        counters_by_conversation_id = _prepare_analysis_view_counters(
            session,
            claims=claims,
            stored_input_snapshots_by_conversation_id=stored_input_snapshots_by_conversation_id,
            inputs_by_conversation_id=inputs_by_conversation_id,
        )
        premium_analysis_conversation_ids = _fetch_premium_analysis_conversation_ids(
            session,
            conversation_ids=[claim.conversation_id for claim in claims],
            now=computed_at,
        )
        variants_by_spec_id = fetch_variants_by_spec_ids(
            session,
            opinion_group_spec_ids=opinion_group_spec_ids,
        )
        missing_variant_spec_ids = [
            spec_id for spec_id, variants in variants_by_spec_id.items() if not variants
        ]
        if missing_variant_spec_ids:
            msg = f"missing opinion-group variants for specs {missing_variant_spec_ids}"
            raise ValueError(msg)

        conversation_content_id_by_conversation_id = (
            _fetch_conversation_content_id_by_conversation_id(
                session,
                conversation_ids=[claim.conversation_id for claim in claims],
            )
        )

        snapshot_insert = (
            sqlalchemy_insert(AnalysisSnapshot)
            .values(
                [
                    {
                        "conversation_id": claim.conversation_id,
                        "conversation_content_id": conversation_content_id_by_conversation_id.get(
                            claim.conversation_id
                        ),
                        "input_snapshot_id": stored_input_snapshots_by_conversation_id[
                            claim.conversation_id
                        ].id,
                        "data_generation": claim.data_generation,
                        "computed_at": computed_at,
                        "export_inputs_captured": True,
                    }
                    for claim in claims
                ]
            )
            .returning(AnalysisSnapshot.id, AnalysisSnapshot.conversation_id)
        )
        snapshot_rows = session.execute(snapshot_insert).all()
        snapshot_id_by_conversation_id = {row.conversation_id: row.id for row in snapshot_rows}
        catalogue = [
            {
                "analysis_snapshot_id": snapshot_id_by_conversation_id[claim.conversation_id],
                "opinion_id": opinion.opinion_id,
                "opinion_content_id": opinion.opinion_content_id,
                "local_opinion_index": opinion.local_opinion_index,
            }
            for claim in claims
            for opinion in inputs_by_conversation_id[claim.conversation_id].numerical.opinions
        ]
        if catalogue:
            session.execute(sqlalchemy_insert(AnalysisSnapshotOpinion), catalogue)

        result_insert = (
            sqlalchemy_insert(AnalysisSnapshotResult)
            .values(
                [
                    {
                        "conversation_id": claim.conversation_id,
                        "analysis_snapshot_id": snapshot_id_by_conversation_id[
                            claim.conversation_id
                        ],
                        "opinion_group_spec_id": claim.opinion_group_spec_id,
                        "outcome": AnalysisResultOutcomeEnum.insufficient_data,
                        "outcome_reason": AnalysisInsufficientDataReasonEnum.empty_vote_matrix,
                        "variants_enabled": claim.conversation_id
                        in premium_analysis_conversation_ids,
                    }
                    for claim in claims
                ]
            )
            .returning(
                AnalysisSnapshotResult.id,
                AnalysisSnapshotResult.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id,
            )
        )
        result_rows = session.execute(result_insert).all()
        snapshot_id_to_conversation_id = {
            snapshot_id: conversation_id
            for conversation_id, snapshot_id in snapshot_id_by_conversation_id.items()
        }
        result_id_by_conversation_id = {
            snapshot_id_to_conversation_id[row.analysis_snapshot_id]: row.id for row in result_rows
        }

        conversation_variant_pairs = [
            (claim.conversation_id, variant.id)
            for claim in claims
            for variant in variants_by_spec_id[claim.opinion_group_spec_id]
        ]
        scope_id_by_pair = _get_or_create_lineage_scopes(
            session,
            conversation_variant_pairs=conversation_variant_pairs,
        )

        candidate_insert = sqlalchemy_insert(OpinionGroupCandidate).values(
            [
                {
                    "snapshot_result_id": result_id_by_conversation_id[claim.conversation_id],
                    "opinion_group_variant_id": variant.id,
                    "scope_id": scope_id_by_pair[(claim.conversation_id, variant.id)],
                    "outcome": AnalysisResultOutcomeEnum.insufficient_data,
                    "outcome_reason": AnalysisInsufficientDataReasonEnum.empty_vote_matrix,
                    "raw_output": None,
                }
                for claim in claims
                for variant in variants_by_spec_id[claim.opinion_group_spec_id]
            ]
        )
        session.execute(candidate_insert)

        survey_aggregate_snapshot_id_by_conversation_id = persist_survey_aggregate_snapshots(
            session,
            claims=[
                claim
                for claim in claims
                if inputs_by_conversation_id[claim.conversation_id].kind == "live"
            ],
            snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
            populations_by_conversation_id={
                claim.conversation_id: SurveyAggregatePopulation(
                    local_index_by_user_id={}, group_memberships=()
                )
                for claim in claims
                if inputs_by_conversation_id[claim.conversation_id].kind == "live"
            },
            initial_close_conversation_ids=admission.initial_close_conversation_ids,
        )
        pairs = [(claim.conversation_id, claim.opinion_group_spec_id) for claim in claims]
        persisted_view_snapshots_by_pair = _persist_conversation_view_snapshot_rows(
            session,
            pairs=pairs,
            snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
            inputs_by_conversation_id=inputs_by_conversation_id,
            counters_by_conversation_id=counters_by_conversation_id,
            selected_by_pair={pair: None for pair in pairs},
            survey_aggregate_snapshot_id_by_conversation_id=(
                survey_aggregate_snapshot_id_by_conversation_id
            ),
            premium_analysis_conversation_ids=premium_analysis_conversation_ids,
            ai_generation_expected=False,
            close_replacement_generations={
                claim.conversation_id: claim.data_generation
                for claim in claims
                if claim.uses_closing_inputs
            },
        )
        pending_close_ids = _complete_staged_polis_close_work(session=session, claims=claims)
        claims = [claim for claim in claims if not claim.uses_closing_inputs]
        if not claims:
            session.commit()
            return pending_close_ids
        ordinary_pairs = {(claim.conversation_id, claim.opinion_group_spec_id) for claim in claims}
        finalize_closed_analysis(
            session, conversation_ids=[claim.conversation_id for claim in claims]
        )
        _queue_conversation_analysis_updated_events_for_view_snapshots(
            session,
            conversation_view_snapshot_ids=[
                view_snapshot.view_snapshot_id
                for pair, view_snapshot in persisted_view_snapshots_by_pair.items()
                if pair in ordinary_pairs
            ],
        )

        completed_generation = case(
            {claim.id: claim.data_generation for claim in claims},
            value=AnalysisWorkState.id,
        )
        current_generation = _current_analysis_generation_subquery()
        newer_generation_exists = current_generation > completed_generation
        work_state_update = (
            update(AnalysisWorkState)
            .where(
                and_(
                    AnalysisWorkState.id.in_([claim.id for claim in claims]),
                    tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
                        [(claim.id, claim.lease_token) for claim in claims]
                    ),
                    AnalysisWorkState.running_data_generation == completed_generation,
                )
            )
            .values(
                last_completed_data_generation=func.greatest(
                    AnalysisWorkState.last_completed_data_generation,
                    completed_generation,
                ),
                running_data_generation=None,
                persisted_analysis_snapshot_id=None,
                dirty_since=case(
                    (current_generation > completed_generation, func.now()),
                    else_=None,
                ),
                non_retryable_generation=None,
                non_retryable_analysis_engine_epoch=None,
                lease_owner=None,
                lease_token=None,
                lease_expires_at=None,
                updated_at=func.now(),
            )
            .returning(
                AnalysisWorkState.conversation_id,
                newer_generation_exists.label("newer_generation_exists"),
            )
        )
        completed_rows = session.execute(work_state_update).all()
        session.commit()

    newer_generation_count = sum(1 for row in completed_rows if row.newer_generation_exists)
    if newer_generation_count:
        log.info(
            "[MathUpdaterDB] Empty-matrix completion found newer math generation rows=%d claims=%s",
            newer_generation_count,
            _format_claims_for_log(claims),
        )
    return pending_close_ids + [
        row.conversation_id for row in completed_rows if row.newer_generation_exists
    ]


def persist_computed_analysis_results_batch(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    stored_input_snapshots_by_conversation_id: dict[int, StoredInputSnapshot],
    inputs_by_conversation_id: Mapping[int, AnalysisResultInput],
    bundles_by_conversation_id: dict[int, ComputedAnalysisBundle],
    ai_generation_expected: bool,
) -> PersistComputedAnalysisResult:
    if not claims:
        return PersistComputedAnalysisResult(
            ai_description_work_conversation_ids=[],
            ai_description_work_view_snapshot_ids=[],
            checkpoint_activation_context=None,
        )

    computed_at = datetime.now(UTC)
    with _checkpoint_session(engine) as session:
        admission = admit_analysis_publication(session, claims=claims)
        claims = [claim for claim in claims if claim.id in admission.claim_ids]
        if not claims:
            session.commit()
            return PersistComputedAnalysisResult(
                ai_description_work_conversation_ids=[],
                ai_description_work_view_snapshot_ids=[],
                checkpoint_activation_context=None,
            )
        log.info(
            "[MathUpdaterDB] Persist computed batch start claims=%s",
            _format_claims_for_log(claims),
        )
        _ensure_owned_work_states_locked(session=session, claims=claims)
        counters_by_conversation_id = _prepare_analysis_view_counters(
            session,
            claims=claims,
            stored_input_snapshots_by_conversation_id=stored_input_snapshots_by_conversation_id,
            inputs_by_conversation_id=inputs_by_conversation_id,
        )
        premium_analysis_conversation_ids = _fetch_premium_analysis_conversation_ids(
            session,
            conversation_ids=[claim.conversation_id for claim in claims],
            now=computed_at,
        )
        log.info(
            "[MathUpdaterDB] Premium analysis enabled for %d/%d conversation(s)",
            len(premium_analysis_conversation_ids),
            len(claims),
        )
        conversation_content_id_by_conversation_id = (
            _fetch_conversation_content_id_by_conversation_id(
                session,
                conversation_ids=[claim.conversation_id for claim in claims],
            )
        )
        snapshot_insert = (
            sqlalchemy_insert(AnalysisSnapshot)
            .values(
                [
                    {
                        "conversation_id": claim.conversation_id,
                        "conversation_content_id": conversation_content_id_by_conversation_id.get(
                            claim.conversation_id
                        ),
                        "input_snapshot_id": stored_input_snapshots_by_conversation_id[
                            claim.conversation_id
                        ].id,
                        "data_generation": claim.data_generation,
                        "computed_at": computed_at,
                        "export_inputs_captured": True,
                    }
                    for claim in claims
                ]
            )
            .returning(AnalysisSnapshot.id, AnalysisSnapshot.conversation_id)
        )
        snapshot_rows = session.execute(snapshot_insert).all()
        log.info(
            "[MathUpdaterDB] Inserted analysis_snapshot rows=%d",
            len(snapshot_rows),
        )
        snapshot_id_by_conversation_id = {row.conversation_id: row.id for row in snapshot_rows}
        snapshot_id_to_conversation_id = {
            snapshot_id: conversation_id
            for conversation_id, snapshot_id in snapshot_id_by_conversation_id.items()
        }

        # Closing retains numerical columns after erasure. Only reattach a text
        # reference if that exact source is still the current visible content.
        closing_opinion_ids = {
            opinion.opinion_id
            for claim in claims
            if claim.uses_closing_inputs
            for opinion in inputs_by_conversation_id[claim.conversation_id].numerical.opinions
        }
        visible_closing_content = {
            opinion_id: content_id
            for ids in batched(sorted(closing_opinion_ids), 1000, strict=False)
            for opinion_id, content_id in session.execute(
                select(Opinion.id, Opinion.current_content_id).where(
                    Opinion.id.in_(ids),
                    Opinion.current_content_id.is_not(None),
                    Opinion.deleted_at.is_(None),
                    Opinion.account_hidden_at.is_(None),
                )
            ).tuples()
        }
        snapshot_opinion_values: list[dict[str, object]] = []
        for claim in claims:
            snapshot = inputs_by_conversation_id[claim.conversation_id].numerical
            bundle = bundles_by_conversation_id[claim.conversation_id]
            opinion_by_local_index = {
                opinion.local_opinion_index: opinion for opinion in snapshot.opinions
            }
            for metrics in bundle.snapshot_opinions:
                opinion = opinion_by_local_index[metrics.local_opinion_index]
                snapshot_opinion_values.append(
                    {
                        "analysis_snapshot_id": snapshot_id_by_conversation_id[
                            claim.conversation_id
                        ],
                        "opinion_id": opinion.opinion_id,
                        "opinion_content_id": (
                            None
                            if claim.uses_closing_inputs
                            and visible_closing_content.get(opinion.opinion_id)
                            != opinion.opinion_content_id
                            else opinion.opinion_content_id
                        ),
                        "local_opinion_index": metrics.local_opinion_index,
                        "num_agrees": metrics.num_agrees,
                        "num_disagrees": metrics.num_disagrees,
                        "num_passes": metrics.num_passes,
                        "routing_priority": metrics.routing_priority,
                    }
                )
        snapshot_opinion_id_by_conversation_local_index: dict[tuple[int, int], int] = {}
        if snapshot_opinion_values:
            log.info(
                "[MathUpdaterDB] Inserting analysis_snapshot_opinion rows=%d",
                len(snapshot_opinion_values),
            )
            chunk_size = _max_rows_per_insert(column_count=8)
            if len(snapshot_opinion_values) > chunk_size:
                log.info(
                    "[MathUpdaterDB] Chunking analysis_snapshot_opinion rows=%d "
                    "max_rows_per_chunk=%d",
                    len(snapshot_opinion_values),
                    chunk_size,
                )
            inserted_snapshot_opinion_count = 0
            for chunk in _iter_chunks(snapshot_opinion_values, chunk_size=chunk_size):
                chunk_insert = (
                    sqlalchemy_insert(AnalysisSnapshotOpinion)
                    .values(chunk)
                    .returning(
                        AnalysisSnapshotOpinion.id,
                        AnalysisSnapshotOpinion.analysis_snapshot_id,
                        AnalysisSnapshotOpinion.local_opinion_index,
                    )
                )
                chunk_rows = session.execute(chunk_insert).all()
                inserted_snapshot_opinion_count += len(chunk_rows)
                snapshot_opinion_id_by_conversation_local_index.update(
                    {
                        (
                            snapshot_id_to_conversation_id[row.analysis_snapshot_id],
                            row.local_opinion_index,
                        ): row.id
                        for row in chunk_rows
                    }
                )
            log.info(
                "[MathUpdaterDB] Inserted analysis_snapshot_opinion rows=%d",
                inserted_snapshot_opinion_count,
            )

        result_insert = (
            sqlalchemy_insert(AnalysisSnapshotResult)
            .values(
                [
                    {
                        "conversation_id": claim.conversation_id,
                        "analysis_snapshot_id": snapshot_id_by_conversation_id[
                            claim.conversation_id
                        ],
                        "opinion_group_spec_id": claim.opinion_group_spec_id,
                        "outcome": bundles_by_conversation_id[claim.conversation_id].outcome,
                        "outcome_reason": bundles_by_conversation_id[
                            claim.conversation_id
                        ].outcome_reason,
                        "variants_enabled": claim.conversation_id
                        in premium_analysis_conversation_ids,
                    }
                    for claim in claims
                ]
            )
            .returning(
                AnalysisSnapshotResult.id,
                AnalysisSnapshotResult.analysis_snapshot_id,
                AnalysisSnapshotResult.opinion_group_spec_id,
            )
        )
        result_rows = session.execute(result_insert).all()
        log.info(
            "[MathUpdaterDB] Inserted analysis_snapshot_result rows=%d",
            len(result_rows),
        )
        result_id_by_conversation_id = {
            snapshot_id_to_conversation_id[row.analysis_snapshot_id]: row.id for row in result_rows
        }

        conversation_variant_pairs = [
            (claim.conversation_id, candidate.opinion_group_variant_id)
            for claim in claims
            for candidate in bundles_by_conversation_id[claim.conversation_id].candidates
        ]
        scope_id_by_pair = _get_or_create_lineage_scopes(
            session,
            conversation_variant_pairs=conversation_variant_pairs,
        )

        candidate_values = [
            {
                "snapshot_result_id": result_id_by_conversation_id[claim.conversation_id],
                "opinion_group_variant_id": candidate.opinion_group_variant_id,
                "scope_id": scope_id_by_pair[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ],
                "outcome": candidate.outcome,
                "outcome_reason": candidate.outcome_reason,
                "raw_output": candidate.raw_output,
            }
            for claim in claims
            for candidate in bundles_by_conversation_id[claim.conversation_id].candidates
        ]
        candidate_insert = (
            sqlalchemy_insert(OpinionGroupCandidate)
            .values(candidate_values)
            .returning(
                OpinionGroupCandidate.id,
                OpinionGroupCandidate.snapshot_result_id,
                OpinionGroupCandidate.opinion_group_variant_id,
            )
        )
        log.info(
            "[MathUpdaterDB] Inserting opinion_group_candidate rows=%d",
            len(candidate_values),
        )
        candidate_rows = session.execute(candidate_insert).all()
        log.info(
            "[MathUpdaterDB] Inserted opinion_group_candidate rows=%d",
            len(candidate_rows),
        )
        result_id_to_conversation_id = {
            result_id: conversation_id
            for conversation_id, result_id in result_id_by_conversation_id.items()
        }
        candidate_id_by_conversation_variant = {
            (
                result_id_to_conversation_id[row.snapshot_result_id],
                row.opinion_group_variant_id,
            ): row.id
            for row in candidate_rows
        }
        allowed_candidate_ids_by_pair = artifact_candidate_ids_by_pair(
            claims=claims,
            bundles_by_conversation_id=bundles_by_conversation_id,
            candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
            premium_analysis_conversation_ids=premium_analysis_conversation_ids,
        )

        candidate_opinion_metric_values: list[dict[str, object]] = []
        for claim in claims:
            bundle = bundles_by_conversation_id[claim.conversation_id]
            for candidate in bundle.candidates:
                if candidate.outcome != AnalysisResultOutcomeEnum.success:
                    continue
                candidate_id = candidate_id_by_conversation_variant[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ]
                candidate_opinion_metric_values.extend(
                    {
                        "candidate_id": candidate_id,
                        "analysis_snapshot_opinion_id": (
                            snapshot_opinion_id_by_conversation_local_index[
                                (claim.conversation_id, metric.local_opinion_index)
                            ]
                        ),
                        "group_aware_consensus_agree": metric.group_aware_consensus_agree,
                        "group_aware_consensus_disagree": metric.group_aware_consensus_disagree,
                        "divisiveness": metric.divisiveness,
                        "majority_type": metric.majority_type,
                        "majority_probability_success": metric.majority_probability_success,
                        "agreement_rank": metric.agreement_rank,
                        "disagreement_rank": metric.disagreement_rank,
                        "divisiveness_rank": metric.divisiveness_rank,
                    }
                    for metric in candidate.opinion_metrics
                    if (
                        claim.conversation_id,
                        metric.local_opinion_index,
                    )
                    in snapshot_opinion_id_by_conversation_local_index
                )
        if candidate_opinion_metric_values:
            log.info(
                "[MathUpdaterDB] Inserting opinion_group_candidate_opinion_metrics rows=%d",
                len(candidate_opinion_metric_values),
            )
            chunk_size = _max_rows_per_insert(column_count=10)
            if len(candidate_opinion_metric_values) > chunk_size:
                log.info(
                    "[MathUpdaterDB] Chunking opinion_group_candidate_opinion_metrics "
                    "rows=%d max_rows_per_chunk=%d",
                    len(candidate_opinion_metric_values),
                    chunk_size,
                )
            for chunk in _iter_chunks(candidate_opinion_metric_values, chunk_size=chunk_size):
                session.execute(
                    sqlalchemy_insert(OpinionGroupCandidateOpinionMetrics).values(chunk)
                )

        assessment_values: list[dict[str, object]] = []
        for claim in claims:
            bundle = bundles_by_conversation_id[claim.conversation_id]
            for candidate in bundle.candidates:
                if candidate.assessment is None:
                    continue
                candidate_id = candidate_id_by_conversation_variant[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ]
                assessment_values.append(
                    {
                        "candidate_id": candidate_id,
                        "silhouette_score": candidate.assessment.silhouette_score,
                        "coefficient_of_variation": candidate.assessment.coefficient_of_variation,
                        "balance_score": candidate.assessment.balance_score,
                        "selection_score": candidate.assessment.selection_score,
                        "hidden_reason": candidate.assessment.hidden_reason,
                    }
                )
        if assessment_values:
            log.info(
                "[MathUpdaterDB] Inserting opinion_group_candidate_assessment rows=%d",
                len(assessment_values),
            )
            session.execute(
                sqlalchemy_insert(OpinionGroupCandidateAssessment).values(assessment_values)
            )

        lineage_id_by_candidate_group_key = _assign_lineages_for_groups(
            session,
            claims=claims,
            bundles_by_conversation_id=bundles_by_conversation_id,
            inputs_by_conversation_id=inputs_by_conversation_id,
            candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
            scope_id_by_pair=scope_id_by_pair,
        )

        group_values: list[dict[str, object]] = []
        for claim in claims:
            bundle = bundles_by_conversation_id[claim.conversation_id]
            for candidate in bundle.candidates:
                if candidate.outcome != AnalysisResultOutcomeEnum.success:
                    continue
                candidate_id = candidate_id_by_conversation_variant[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ]
                scope_id = scope_id_by_pair[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ]
                for group in candidate.groups:
                    group_values.append(
                        {
                            "candidate_id": candidate_id,
                            "scope_id": scope_id,
                            "lineage_id": lineage_id_by_candidate_group_key.get(
                                (candidate_id, group.key)
                            ),
                            "key": group.key,
                            "external_id": group.external_id,
                            "num_users": len(group.local_participant_indexes),
                        }
                    )
        group_id_by_candidate_key: dict[tuple[int, str], int] = {}
        if group_values:
            log.info(
                "[MathUpdaterDB] Inserting opinion_group rows=%d",
                len(group_values),
            )
            group_insert = (
                sqlalchemy_insert(OpinionGroup)
                .values(group_values)
                .returning(OpinionGroup.id, OpinionGroup.candidate_id, OpinionGroup.key)
            )
            group_rows = session.execute(group_insert).all()
            log.info(
                "[MathUpdaterDB] Inserted opinion_group rows=%d",
                len(group_rows),
            )
            group_id_by_candidate_key = {(row.candidate_id, row.key): row.id for row in group_rows}

        group_user_values: list[dict[str, object]] = []
        group_opinion_values: list[_GroupOpinionStatsInsertValue] = []
        for claim in claims:
            source = inputs_by_conversation_id[claim.conversation_id]
            snapshot = source.numerical
            private_participants_by_local_index = (
                {
                    participant.local_participant_index: participant
                    for participant in source.numerical.participants
                }
                if isinstance(source, LiveAnalysisResultInput)
                else {}
            )
            snapshot_opinion_id_by_local_index = {
                opinion.local_opinion_index: snapshot_opinion_id
                for opinion in snapshot.opinions
                if (
                    snapshot_opinion_id := snapshot_opinion_id_by_conversation_local_index.get(
                        (claim.conversation_id, opinion.local_opinion_index)
                    )
                )
                is not None
            }
            bundle = bundles_by_conversation_id[claim.conversation_id]
            for candidate in bundle.candidates:
                if candidate.outcome != AnalysisResultOutcomeEnum.success:
                    continue
                candidate_id = candidate_id_by_conversation_variant[
                    (claim.conversation_id, candidate.opinion_group_variant_id)
                ]
                for group in candidate.groups:
                    group_id = group_id_by_candidate_key[(candidate_id, group.key)]
                    if isinstance(source, LiveAnalysisResultInput):
                        group_user_values.extend(
                            {
                                "candidate_id": candidate_id,
                                "group_id": group_id,
                                "user_id": private_participants_by_local_index[
                                    local_participant_index
                                ].user_id,
                                "participant_id": private_participants_by_local_index[
                                    local_participant_index
                                ].participant_id,
                            }
                            for local_participant_index in group.local_participant_indexes
                        )
                    for opinion_stats in group.opinion_stats:
                        snapshot_opinion_id = snapshot_opinion_id_by_local_index.get(
                            opinion_stats.local_opinion_index
                        )
                        if snapshot_opinion_id is None:
                            continue
                        group_opinion_values.append(
                            _group_opinion_stats_insert_value(
                                group_id=group_id,
                                analysis_snapshot_opinion_id=snapshot_opinion_id,
                                opinion_stats=opinion_stats,
                            )
                        )
        if group_user_values:
            log.info(
                "[MathUpdaterDB] Inserting opinion_group_user rows=%d",
                len(group_user_values),
            )
            chunk_size = _max_rows_per_insert(column_count=4)
            if len(group_user_values) > chunk_size:
                log.info(
                    "[MathUpdaterDB] Chunking opinion_group_user rows=%d max_rows_per_chunk=%d",
                    len(group_user_values),
                    chunk_size,
                )
            for chunk in _iter_chunks(group_user_values, chunk_size=chunk_size):
                session.execute(sqlalchemy_insert(OpinionGroupUser).values(chunk))
        if group_opinion_values:
            duplicates = _duplicate_group_opinion_stat_keys(group_opinion_values)
            invalid_representative_count = _invalid_representative_group_opinion_stat_count(
                group_opinion_values
            )
            if duplicates:
                log.warning(
                    "[MathUpdaterDB] Duplicate opinion_group_opinion_stats keys before insert: %s",
                    duplicates[:20],
                )
            if invalid_representative_count:
                log.warning(
                    "[MathUpdaterDB] Invalid representative stats before insert rows=%d",
                    invalid_representative_count,
                )
            log.info(
                "[MathUpdaterDB] Inserting opinion_group_opinion_stats rows=%d "
                "duplicates=%d invalid_representative=%d",
                len(group_opinion_values),
                len(duplicates),
                invalid_representative_count,
            )
            chunk_size = _max_rows_per_insert(column_count=9)
            if len(group_opinion_values) > chunk_size:
                log.info(
                    "[MathUpdaterDB] Chunking opinion_group_opinion_stats rows=%d "
                    "max_rows_per_chunk=%d",
                    len(group_opinion_values),
                    chunk_size,
                )
            for chunk in _iter_chunks(group_opinion_values, chunk_size=chunk_size):
                session.execute(
                    sqlalchemy_insert(OpinionGroupOpinionStats).values(
                        [dict(value) for value in chunk]
                    )
                )
            log.info(
                "[MathUpdaterDB] Inserted opinion_group_opinion_stats rows=%d",
                len(group_opinion_values),
            )

        live_snapshots_by_conversation_id = {
            claim.conversation_id: source.numerical
            for claim in claims
            if isinstance(
                source := inputs_by_conversation_id[claim.conversation_id], LiveAnalysisResultInput
            )
        }
        live_claims = [
            claim for claim in claims if claim.conversation_id in live_snapshots_by_conversation_id
        ]
        survey_aggregate_snapshot_id_by_conversation_id = persist_survey_aggregate_snapshots(
            session,
            claims=live_claims,
            snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
            populations_by_conversation_id={
                claim.conversation_id: SurveyAggregatePopulation(
                    local_index_by_user_id={
                        participant.user_id: participant.local_participant_index
                        for participant in live_snapshots_by_conversation_id[
                            claim.conversation_id
                        ].participants
                    },
                    group_memberships=tuple(
                        _survey_group_memberships(
                            claim=claim,
                            participant_key_by_local_index={
                                participant.local_participant_index: participant.user_id
                                for participant in live_snapshots_by_conversation_id[
                                    claim.conversation_id
                                ].participants
                            },
                            bundle=bundles_by_conversation_id[claim.conversation_id],
                            candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
                            allowed_candidate_ids=allowed_candidate_ids_by_pair.get(
                                (claim.conversation_id, claim.opinion_group_spec_id), set()
                            ),
                            group_id_by_candidate_key=group_id_by_candidate_key,
                        )
                    ),
                )
                for claim in live_claims
            },
            initial_close_conversation_ids=admission.initial_close_conversation_ids,
        )
        for claim in claims:
            source = inputs_by_conversation_id[claim.conversation_id]
            if not isinstance(source, ClosingAnalysisResultInput):
                continue
            regrouped_survey_id = _persist_regrouped_closing_survey(
                session,
                claim=claim,
                source=source,
                input_snapshot_id=stored_input_snapshots_by_conversation_id[
                    claim.conversation_id
                ].id,
                analysis_snapshot_id=snapshot_id_by_conversation_id[claim.conversation_id],
                bundle=bundles_by_conversation_id[claim.conversation_id],
                candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
                allowed_candidate_ids=allowed_candidate_ids_by_pair.get(
                    (claim.conversation_id, claim.opinion_group_spec_id), set()
                ),
                group_id_by_candidate_key=group_id_by_candidate_key,
            )
            if regrouped_survey_id is not None:
                survey_aggregate_snapshot_id_by_conversation_id[claim.conversation_id] = (
                    regrouped_survey_id
                )
        log.info(
            "[MathUpdaterDB] Persisted survey aggregate snapshots=%d",
            len(survey_aggregate_snapshot_id_by_conversation_id),
        )

        persisted_view_snapshots_by_pair, current_options_by_pair = (
            _persist_conversation_view_snapshots(
                session,
                claims=claims,
                snapshot_id_by_conversation_id=snapshot_id_by_conversation_id,
                inputs_by_conversation_id=inputs_by_conversation_id,
                counters_by_conversation_id=counters_by_conversation_id,
                bundles_by_conversation_id=bundles_by_conversation_id,
                candidate_id_by_conversation_variant=candidate_id_by_conversation_variant,
                survey_aggregate_snapshot_id_by_conversation_id=(
                    survey_aggregate_snapshot_id_by_conversation_id
                ),
                premium_analysis_conversation_ids=premium_analysis_conversation_ids,
                ai_generation_expected=ai_generation_expected,
            )
        )
        log.info(
            "[MathUpdaterDB] Persisted conversation view snapshots=%d checkpoint_option_groups=%d",
            len(persisted_view_snapshots_by_pair),
            len(current_options_by_pair),
        )
        pending_close_ids = _complete_staged_polis_close_work(session=session, claims=claims)
        claims = [claim for claim in claims if not claim.uses_closing_inputs]
        if not claims:
            session.commit()
            return PersistComputedAnalysisResult(
                ai_description_work_conversation_ids=[],
                ai_description_work_view_snapshot_ids=[],
                checkpoint_activation_context=None,
                pending_close_conversation_ids=tuple(pending_close_ids),
            )
        ordinary_pairs = {(claim.conversation_id, claim.opinion_group_spec_id) for claim in claims}
        persisted_view_snapshots_by_pair = {
            pair: view
            for pair, view in persisted_view_snapshots_by_pair.items()
            if pair in ordinary_pairs
        }
        current_options_by_pair = {
            pair: options
            for pair, options in current_options_by_pair.items()
            if pair in ordinary_pairs
        }
        immediate_checkpoint_view_snapshots_by_pair = {
            pair: persisted
            for pair, persisted in persisted_view_snapshots_by_pair.items()
            if not (
                not persisted.conversation_state.is_closed
                and persisted.conversation_state.ai_labeling_enabled
                and ai_generation_expected
                and persisted.selected_candidate is not None
            )
        }
        first_pass_checkpoint_view_snapshots_by_pair = {
            pair: persisted
            for pair, persisted in persisted_view_snapshots_by_pair.items()
            if pair not in immediate_checkpoint_view_snapshots_by_pair
        }
        _persist_checkpoint_reasons(
            session,
            persisted_view_snapshots_by_pair=immediate_checkpoint_view_snapshots_by_pair,
            current_options_by_pair=current_options_by_pair,
        )
        log.info("[MathUpdaterDB] Persisted checkpoint reasons")
        finalize_closed_analysis(
            session, conversation_ids=[claim.conversation_id for claim in claims]
        )
        _queue_conversation_analysis_updated_events_for_view_snapshots(
            session,
            conversation_view_snapshot_ids=[
                view_snapshot.view_snapshot_id
                for view_snapshot in persisted_view_snapshots_by_pair.values()
            ],
        )

        ai_description_work_conversation_ids = _create_lineage_description_work_rows(
            session,
            persisted_view_snapshots_by_pair=persisted_view_snapshots_by_pair,
            eager_ai_candidate_ids_by_pair=_eager_ai_candidate_ids_by_pair(
                persisted_view_snapshots_by_pair=persisted_view_snapshots_by_pair,
                current_options_by_pair=current_options_by_pair,
            ),
            ai_generation_expected=ai_generation_expected,
        )
        log.info(
            "[MathUpdaterDB] Created AI description lineage work conversation_count=%d",
            len(ai_description_work_conversation_ids),
        )

        persisted_snapshot_id = case(
            {claim.id: snapshot_id_by_conversation_id[claim.conversation_id] for claim in claims},
            value=AnalysisWorkState.id,
        )
        persisted_marker_rows = session.execute(
            update(AnalysisWorkState)
            .where(
                and_(
                    AnalysisWorkState.id.in_([claim.id for claim in claims]),
                    tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
                        [(claim.id, claim.lease_token) for claim in claims]
                    ),
                    AnalysisWorkState.running_data_generation
                    == case(
                        {claim.id: claim.data_generation for claim in claims},
                        value=AnalysisWorkState.id,
                    ),
                )
            )
            .values(
                persisted_analysis_snapshot_id=persisted_snapshot_id,
                updated_at=func.now(),
            )
            .returning(AnalysisWorkState.id)
        ).all()
        if len(persisted_marker_rows) != len(claims):
            msg = "failed to mark every computed analysis work item as persisted"
            raise AnalysisWorkStatePersistenceError(msg)

        session.commit()
        log.info("[MathUpdaterDB] Persist computed batch committed; enrichment first pass pending")

    return PersistComputedAnalysisResult(
        ai_description_work_conversation_ids=ai_description_work_conversation_ids,
        ai_description_work_view_snapshot_ids=[
            persisted.view_snapshot_id
            for persisted in first_pass_checkpoint_view_snapshots_by_pair.values()
        ],
        checkpoint_activation_context=CheckpointActivationContext(
            persisted_view_snapshots_by_pair=first_pass_checkpoint_view_snapshots_by_pair,
            current_options_by_pair=current_options_by_pair,
        )
        if first_pass_checkpoint_view_snapshots_by_pair
        else None,
        pending_close_conversation_ids=tuple(pending_close_ids),
    )


def complete_computed_analysis_work_items_batch(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    require_display_safe_activation: bool = False,
) -> list[int]:
    claims = [claim for claim in claims if not claim.uses_closing_inputs]
    if not claims:
        return []

    completed_generation = case(
        {claim.id: claim.data_generation for claim in claims},
        value=AnalysisWorkState.id,
    )
    current_generation = _current_analysis_generation_subquery()
    completion_filters: list[ColumnElement[bool]] = [
        AnalysisWorkState.id.in_([claim.id for claim in claims]),
        tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
            [(claim.id, claim.lease_token) for claim in claims]
        ),
        AnalysisWorkState.running_data_generation == completed_generation,
    ]
    if require_display_safe_activation:
        unactivated_current_generation_snapshot_exists = (
            select(ConversationViewSnapshot.id)
            .join(
                AnalysisSnapshot,
                AnalysisSnapshot.id == ConversationViewSnapshot.analysis_snapshot_id,
            )
            .where(
                and_(
                    ConversationViewSnapshot.analysis_snapshot_id
                    == AnalysisWorkState.persisted_analysis_snapshot_id,
                    ConversationViewSnapshot.opinion_group_spec_id
                    == AnalysisWorkState.opinion_group_spec_id,
                    ConversationViewSnapshot.view_reason
                    == ConversationViewSnapshotReasonEnum.analysis_completed,
                    ConversationViewSnapshot.activated_at.is_(None),
                    AnalysisSnapshot.data_generation == completed_generation,
                )
            )
            .exists()
        )
        completion_filters.append(
            or_(
                current_generation > completed_generation,
                ~unactivated_current_generation_snapshot_exists,
            )
        )
    work_state_update = (
        update(AnalysisWorkState)
        .where(and_(*completion_filters))
        .values(
            last_completed_data_generation=case(
                (
                    AnalysisWorkState.last_completed_data_generation > completed_generation,
                    AnalysisWorkState.last_completed_data_generation,
                ),
                else_=completed_generation,
            ),
            running_data_generation=None,
            persisted_analysis_snapshot_id=None,
            dirty_since=case(
                (current_generation > completed_generation, func.now()),
                else_=None,
            ),
            non_retryable_generation=None,
            non_retryable_analysis_engine_epoch=None,
            lease_owner=None,
            lease_token=None,
            lease_expires_at=None,
            last_error_code=None,
            last_error_message=None,
            updated_at=func.now(),
        )
        .returning(
            AnalysisWorkState.id,
            AnalysisWorkState.conversation_id,
        )
    )

    with Session(engine) as session:
        _lock_owned_work_states(session=session, claims=claims)
        completed_rows = session.execute(work_state_update).all()
        completed_row_ids = [row.id for row in completed_rows]
        completed_generation_by_id = {claim.id: claim.data_generation for claim in claims}
        newer_generation_conversation_ids: list[int] = []
        if completed_row_ids:
            for row_id, conversation_id, analysis_data_generation in session.execute(
                select(
                    AnalysisWorkState.id,
                    AnalysisWorkState.conversation_id,
                    PolisConversationConfig.analysis_data_generation,
                )
                .join(Conversation, Conversation.id == AnalysisWorkState.conversation_id)
                .join(
                    PolisConversationConfig,
                    PolisConversationConfig.id == Conversation.polis_config_id,
                )
                .where(AnalysisWorkState.id.in_(completed_row_ids))
            ):
                if analysis_data_generation > completed_generation_by_id[row_id]:
                    newer_generation_conversation_ids.append(conversation_id)
        session.commit()

    newer_generation_count = len(newer_generation_conversation_ids)
    log.info(
        "[MathUpdaterDB] Completed computed analysis work rows=%d newer_generation=%d claims=%s",
        len(completed_rows),
        newer_generation_count,
        _format_claims_for_log(claims),
    )
    if len(completed_rows) != len(claims) and newer_generation_count == 0:
        log.warning(
            "[MathUpdaterDB] Computed analysis completion was blocked rows=%d claims=%d "
            "reason=display_safe_activation_pending claims=%s",
            len(completed_rows),
            len(claims),
            _format_claims_for_log(claims),
        )
    return newer_generation_conversation_ids


def release_retryable_work_items_batch(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    error_code: str,
    error_message: str,
) -> list[int]:
    if not claims:
        return []

    claim_pairs = [(claim.id, claim.lease_token) for claim in claims]
    failed_generation = case(
        {claim.id: claim.data_generation for claim in claims},
        value=AnalysisWorkState.id,
    )
    current_generation = _current_analysis_generation_subquery()
    query = (
        update(AnalysisWorkState)
        .where(
            and_(
                AnalysisWorkState.id.in_([claim.id for claim in claims]),
                tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(claim_pairs),
                AnalysisWorkState.running_data_generation == failed_generation,
            )
        )
        .values(
            running_data_generation=None,
            persisted_analysis_snapshot_id=None,
            dirty_since=case(
                (current_generation > failed_generation, func.now()),
                else_=AnalysisWorkState.dirty_since,
            ),
            lease_owner=None,
            lease_token=None,
            lease_expires_at=None,
            last_error_code=error_code,
            last_error_message=error_message,
            updated_at=func.now(),
        )
        .returning(AnalysisWorkState.conversation_id)
    )

    with Session(engine) as session:
        _lock_owned_work_states(session=session, claims=claims)
        rows = session.execute(query).all()
        session.commit()

    if rows:
        log.info(
            "[MathUpdaterDB] Released retryable analysis work rows=%d error_code=%s claims=%s",
            len(rows),
            error_code,
            _format_claims_for_log(claims),
        )
    return [row.conversation_id for row in rows]


def mark_non_retryable_work_items_batch(
    engine: Engine,
    *,
    claims: list[ClaimedWorkItem],
    analysis_engine_epoch: int,
    error_code: str,
    error_message: str,
) -> list[int]:
    if not claims:
        return []

    failed_generation = case(
        {claim.id: claim.data_generation for claim in claims},
        value=AnalysisWorkState.id,
    )
    current_generation = _current_analysis_generation_subquery()
    newer_generation_exists = current_generation > failed_generation
    query = (
        update(AnalysisWorkState)
        .where(
            and_(
                AnalysisWorkState.id.in_([claim.id for claim in claims]),
                tuple_(AnalysisWorkState.id, AnalysisWorkState.lease_token).in_(
                    [(claim.id, claim.lease_token) for claim in claims]
                ),
                AnalysisWorkState.running_data_generation == failed_generation,
            )
        )
        .values(
            running_data_generation=None,
            persisted_analysis_snapshot_id=None,
            dirty_since=case(
                (newer_generation_exists, func.now()),
                else_=AnalysisWorkState.dirty_since,
            ),
            non_retryable_generation=case(
                (newer_generation_exists, None),
                else_=failed_generation,
            ),
            non_retryable_analysis_engine_epoch=case(
                (newer_generation_exists, None),
                else_=analysis_engine_epoch,
            ),
            lease_owner=None,
            lease_token=None,
            lease_expires_at=None,
            last_error_code=error_code,
            last_error_message=error_message,
            updated_at=func.now(),
        )
        .returning(
            AnalysisWorkState.conversation_id,
            newer_generation_exists.label("newer_generation_exists"),
        )
    )

    with Session(engine) as session:
        _lock_owned_work_states(session=session, claims=claims)
        rows = session.execute(query).all()
        session.commit()

    newer_generation_count = sum(1 for row in rows if row.newer_generation_exists)
    if rows:
        log.info(
            "[MathUpdaterDB] Marked analysis work non-retryable rows=%d "
            "newer_generation=%d error_code=%s claims=%s",
            len(rows),
            newer_generation_count,
            error_code,
            _format_claims_for_log(claims),
        )
    return [row.conversation_id for row in rows if row.newer_generation_exists]
