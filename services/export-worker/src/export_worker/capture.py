"""Render a pinned report checkpoint under the current disclosure rules."""

from __future__ import annotations

import json
import logging
from collections.abc import Generator, Iterable
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from html.parser import HTMLParser
from itertools import batched
from typing import Literal, override
from uuid import UUID

import pyarrow as pa
from sqlalchemy import (
    ColumnElement,
    Double,
    NotNullable,
    Nullable,
    SQLColumnExpression,
    String,
    and_,
    any_,
    case,
    cast,
    false,
    func,
    literal,
    or_,
    select,
    text,
    tuple_,
)
from sqlalchemy.dialects.postgresql import aggregate_order_by, array
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql.elements import Over

from . import generated_models as m
from .jobs import (
    AccessRevoked,
    DisclosureChanged,
    Job,
    SnapshotDeleted,
    SnapshotIncomplete,
    Superseded,
    active_request,
    available_snapshot,
    disclosure_revision,
    lease_matches,
    require_access,
)
from .tables import (
    REPORT_MIN_SCORE,
    ActivityMetadata,
    Capture,
    Credit,
    ExportMetadata,
    Project,
    ProjectAnswerCoverage,
)

log = logging.getLogger(__name__)


def utc(value: datetime) -> str:
    # Application timestamps are UTC stored in timestamp-without-time-zone columns.
    return value.replace(tzinfo=UTC).isoformat()


class PlainText(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []

    @override
    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    @override
    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "br":
            self.parts.append("\n")

    @override
    def handle_endtag(self, tag: str) -> None:
        if tag in {"p", "div", "li"}:
            self.parts.append("\n")

    @classmethod
    def from_html(cls, html: str) -> str:
        parser = cls()
        parser.feed(html)
        parser.close()
        return "".join(parser.parts).strip()


class Roster:
    def __init__(self, *, out: Capture, owner: bool) -> None:
        self.ids: dict[UUID, int] = {}
        self.out = out
        self.owner = owner

    def load(self, session: Session, *, frame: ServedFrame) -> None:
        source, content, vote = m.AnalysisExportVoteSource, m.VoteContent, m.Vote
        people = session.execute(
            select(
                source.participant_index,
                m.User.id,
                m.User.username if self.owner else literal(None),
            )
            .select_from(source)
            .join(content, content.id == source.revision_id)
            .join(vote, vote.id == content.vote_id)
            .join(m.ConversationParticipant, m.ConversationParticipant.id == vote.participant_id)
            .join(m.User, m.User.id == m.ConversationParticipant.user_id)
            .where(
                source.input_snapshot_id == frame.input_id,
                ~m.User.is_deleted,
                vote.author_id == m.User.id,
            )
            .distinct()
        ).tuples()
        usernames_by_participant_index: dict[int, str | None] = {}
        for participant_index, user_id, username in people:
            self.ids[user_id] = participant_index
            usernames_by_participant_index[participant_index] = username
        for participant_index in range(frame.participant_count):
            self.out.add(
                "participants",
                participant_index,
                usernames_by_participant_index.get(participant_index),
            )


@dataclass(frozen=True, slots=True)
class ServedFrame:
    conversation_id: int
    analysis_snapshot_id: int
    survey_aggregate_snapshot_id: int | None
    result_id: int
    outcome: m.AnalysisResultOutcomeEnum
    total_participant_count: int
    total_vote_count: int
    total_statement_count: int
    moderated_statement_count: int
    participant_count: int
    vote_count: int
    input_id: int
    computed_at: datetime
    ai_labeling_enabled: bool
    input_mode: m.AnalysisInputMode

    def statement_scope(self) -> ColumnElement[bool]:
        return and_(
            m.AnalysisSnapshotOpinion.analysis_snapshot_id == self.analysis_snapshot_id,
            m.Opinion.conversation_id == self.conversation_id,
        )


def served_frame(session: Session, *, job: Job) -> ServedFrame:
    view, snap, result = m.ConversationViewSnapshot, m.AnalysisSnapshot, m.AnalysisSnapshotResult
    inputs = m.AnalysisInputSnapshot
    generation, binding = m.PolisAnalysisCloseGeneration, m.PolisAnalysisClose
    original = aliased(view)
    original_survey = (
        select(original.survey_aggregate_snapshot_id)
        .select_from(generation)
        .join(binding, binding.close_id == generation.close_id)
        .join(original, original.id == binding.original_view_snapshot_id)
        .where(
            generation.conversation_id == view.conversation_id,
            generation.data_generation == view.close_replacement_generation,
            generation.published_at.is_not(None),
            binding.opinion_group_spec_id == view.opinion_group_spec_id,
        )
        .correlate(view)
        .scalar_subquery()
    )
    config = m.PolisConversationConfig
    row = (
        session.execute(
            select(
                snap.id,
                func.coalesce(view.survey_aggregate_snapshot_id, original_survey),
                result.id,
                result.outcome,
                view.total_participant_count,
                view.total_vote_count,
                view.total_opinion_count,
                view.moderated_opinion_count + view.hidden_opinion_count,
                inputs.participant_count,
                inputs.vote_count,
                inputs.id,
                snap.computed_at,
                config.ai_labeling_enabled.is_(True),
            )
            .select_from(view)
            .join(snap, snap.id == view.analysis_snapshot_id)
            .join(
                result,
                and_(
                    result.analysis_snapshot_id == snap.id,
                    result.opinion_group_spec_id == view.opinion_group_spec_id,
                ),
            )
            .join(m.OpinionGroupSpec, m.OpinionGroupSpec.id == result.opinion_group_spec_id)
            .join(m.AnalysisSpec, m.AnalysisSpec.id == m.OpinionGroupSpec.analysis_spec_id)
            .join(inputs, inputs.id == snap.input_snapshot_id)
            .join(m.Conversation, m.Conversation.id == view.conversation_id)
            .outerjoin(config, config.id == m.Conversation.polis_config_id)
            .where(
                view.id == job.snapshot_id,
                view.conversation_id == job.conversation_id,
                view.export_revoked_at.is_(None),
                snap.export_inputs_captured.is_(True),
                view.participant_count == inputs.participant_count,
                view.vote_count == inputs.vote_count,
                view.total_participant_count >= inputs.participant_count,
                view.total_vote_count >= inputs.vote_count,
                m.AnalysisSpec.analysis_family == "opinion_groups",
            )
        )
        .tuples()
        .one_or_none()
    )
    if row is None:
        raise SnapshotIncomplete
    return ServedFrame(job.conversation_id, *row, input_mode=job.input_mode)


def parse_activity_metadata(value: object) -> tuple[str, Project]:
    match value:
        case {
            "votingPresentation": str(presentation),
            "project": {"title": str(title), "slug": str(slug), "credits": list(raw_credits)},
        }:
            credits: list[Credit] = []
            for entry in raw_credits:
                match entry:
                    case {"name": str(name), "role": str(role)}:
                        credits.append({"name": name, "role": role})
                    case _:
                        raise SnapshotIncomplete
            return presentation, {"title": title, "slug": slug, "credits": credits}
        case _:
            raise SnapshotIncomplete


def activity_metadata(session: Session, *, job: Job) -> ActivityMetadata:
    view = m.ConversationViewSnapshot
    c, content = m.Conversation, m.ConversationContent
    row = session.execute(
        select(
            c.slug_id,
            content.title,
            c.conversation_type,
            view.is_closed,
            c.created_at,
            content.created_at.label("edited_at"),
            view.export_activity_metadata,
            view.preferred_opinion_group_count,
            func.now().label("exported_at"),
        )
        .select_from(c)
        .join(view, and_(view.id == job.snapshot_id, view.conversation_id == c.id))
        .join(content, view.conversation_content_id == content.id)
        .where(c.id == job.conversation_id)
    ).one_or_none()
    if row is None:
        raise SnapshotDeleted
    presentation, project = parse_activity_metadata(row.export_activity_metadata)
    return {
        "title": row.title,
        "activityId": row.slug_id,
        "project": project,
        "activityType": row.conversation_type.value,
        "votingPresentation": presentation,
        "status": "closed" if row.is_closed else "open",
        "createdAt": utc(row.created_at),
        "editedAt": utc(row.edited_at),
        "exportedAt": row.exported_at.astimezone(UTC).isoformat(),
        "facilitatorPreference": row.preferred_opinion_group_count,
        "audience": "owner" if job.owner else "public",
    }


def statements(
    session: Session, *, out: Capture, frame: ServedFrame, roster: Roster
) -> dict[int, int]:
    op, content, mod, stat = (
        m.Opinion,
        m.OpinionContent,
        m.OpinionModeration,
        m.AnalysisSnapshotOpinion,
    )
    query = (
        select(
            op.author_id,
            op.created_at,
            content.public_id,
            content.content_plain_text,
            case((content.content_plain_text.is_(None), content.content)).label("content"),
            m.User.is_deleted,
            stat.local_opinion_index,
            stat.id.label("frame_row"),
            stat.num_agrees,
            stat.num_disagrees,
            stat.num_passes,
        )
        .select_from(stat)
        .join(op, op.id == stat.opinion_id)
        .outerjoin(m.User, m.User.id == op.author_id)
        .outerjoin(mod, and_(mod.opinion_id == op.id, mod.deleted_at.is_(None)))
        .outerjoin(
            content,
            and_(
                content.id == stat.opinion_content_id,
                op.current_content_id.is_not(None),
                op.deleted_at.is_(None),
                op.account_hidden_at.is_(None),
                or_(op.is_seed, ~m.User.is_deleted),
                or_(mod.id.is_(None), mod.moderation_action != "hide"),
            ),
        )
        .where(frame.statement_scope())
        .order_by(stat.local_opinion_index)
    )
    lookup: dict[int, int] = {}
    for row in session.execute(query.execution_options(yield_per=1024)):
        opinion_index = row.local_opinion_index
        author_participant_index = (
            roster.ids.get(row.author_id) if row.public_id and not row.is_deleted else None
        )
        statement = row.content_plain_text
        if statement is None:
            statement = PlainText.from_html(row.content) if row.content is not None else "<deleted>"
        out.add(
            "statements",
            opinion_index,
            author_participant_index,
            str(row.public_id) if row.public_id else None,
            statement,
            utc(row.created_at) if row.public_id else None,
            row.num_agrees,
            row.num_disagrees,
            row.num_passes,
        )
        lookup[row.frame_row] = opinion_index
    return lookup


@dataclass(frozen=True, slots=True)
class ScoredCandidate:
    id: int
    group_count: int
    selection_score: float
    silhouette_score: float | None
    balance_score: float | None


def _score_fields(
    score: float | None, *, rank: int, reference: float | None = 1.0
) -> tuple[float, int, bool] | tuple[None, None, None]:
    if score is None:
        return None, None, None
    qualifies = reference is not None and reference > 0 and score / reference >= REPORT_MIN_SCORE
    return score, rank, qualifies


def variant_statement_scores(
    session: Session,
    *,
    out: Capture,
    frame: ServedFrame,
    variant_ids: dict[int, str],
    default_id: int,
) -> None:
    metric, stat, op = m.OpinionGroupCandidateOpinionMetrics, m.AnalysisSnapshotOpinion, m.Opinion
    total_votes = cast(stat.num_agrees + stat.num_disagrees + stat.num_passes, Double)
    smoothing = frame.participant_count * 0.1
    weight = total_votes / func.greatest(total_votes + smoothing, 1.0, type_=Double)

    def rank(score: SQLColumnExpression[float | None]) -> Over[int]:
        return func.row_number().over(
            partition_by=metric.candidate_id,
            order_by=(
                (score * weight).desc().nulls_last(),
                op.created_at.desc(),
                op.id.desc(),
            ),
        )

    query = (
        select(
            metric.candidate_id,
            stat.local_opinion_index,
            metric.group_aware_consensus_agree,
            rank(metric.group_aware_consensus_agree),
            metric.group_aware_consensus_disagree,
            rank(metric.group_aware_consensus_disagree),
            metric.divisiveness,
            rank(metric.divisiveness),
            func.max(metric.divisiveness).over(partition_by=metric.candidate_id),
        )
        .select_from(metric)
        .join(stat, stat.id == metric.analysis_snapshot_opinion_id)
        .join(op, op.id == stat.opinion_id)
        .where(
            metric.candidate_id.in_(variant_ids),
            frame.statement_scope(),
            or_(
                metric.group_aware_consensus_agree.is_not(None),
                metric.group_aware_consensus_disagree.is_not(None),
                metric.divisiveness.is_not(None),
            ),
        )
        .order_by(
            (metric.candidate_id == default_id).desc(),
            metric.candidate_id,
            stat.local_opinion_index,
        )
    )
    for (
        candidate_id,
        statement_id,
        agreement,
        agreement_rank,
        disagreement,
        disagreement_rank,
        divisiveness,
        divisiveness_rank,
        max_divisiveness,
    ) in session.execute(query.execution_options(yield_per=1024)).tuples():
        out.add(
            "variant-statement-scores",
            variant_ids[candidate_id],
            statement_id,
            *_score_fields(agreement, rank=agreement_rank),
            *_score_fields(disagreement, rank=disagreement_rank),
            *_score_fields(divisiveness, rank=divisiveness_rank, reference=max_divisiveness),
        )


def variant_key(group_count: int) -> str:
    return f"k{group_count}"


def group_results(
    session: Session,
    *,
    out: Capture,
    roster: Roster,
    frame: ServedFrame,
    preference: int | None,
    statement_ids: dict[int, int],
) -> dict[int, tuple[str, int]]:
    group, candidate, variant = m.OpinionGroup, m.OpinionGroupCandidate, m.OpinionGroupVariant
    assessment = m.OpinionGroupCandidateAssessment
    if frame.outcome != "success":
        return {}
    # Match the report: older scored variants can have missing groups.
    stored_groups = (
        select(func.count(group.id)).where(group.candidate_id == candidate.id).scalar_subquery()
    )
    candidate_rows = session.execute(
        select(
            candidate.id,
            variant.group_count,
            NotNullable(assessment.selection_score),
            assessment.silhouette_score,
            assessment.balance_score,
        )
        .select_from(candidate)
        .join(variant, variant.id == candidate.opinion_group_variant_id)
        .join(assessment, assessment.candidate_id == candidate.id)
        .where(
            candidate.snapshot_result_id == frame.result_id,
            candidate.outcome == "success",
            assessment.hidden_reason.is_(None),
            assessment.selection_score.is_not(None),
            variant.group_count == stored_groups,
        )
        .order_by(variant.group_count)
    ).tuples()
    candidates = [ScoredCandidate(*row) for row in candidate_rows]
    if not candidates:
        return {}
    auto = max(candidates, key=lambda row: (row.selection_score, row.group_count))
    default = next((row for row in candidates if row.group_count == preference), auto)
    variant_ids = {row.id: variant_key(row.group_count) for row in candidates}
    groups: dict[int, tuple[str, int]] = {}
    group_keys: set[tuple[str, int]] = set()
    sizes = dict.fromkeys(variant_ids, 0)
    lineage, description = m.OpinionGroupLineage, m.OpinionGroupDescription
    # The report displays descriptions only when every group in the variant has one.
    complete = func.bool_and(description.id.is_not(None)).over(partition_by=group.candidate_id)
    group_query = (
        select(
            group.id,
            group.candidate_id,
            group.external_id,
            group.num_users,
            case((complete, description.label)),
            case((complete, description.summary)),
        )
        .select_from(group)
        .outerjoin(lineage, lineage.id == group.lineage_id)
        .outerjoin(
            description,
            and_(
                description.id == lineage.system_description_id,
                description.locale == "en",
                literal(frame.ai_labeling_enabled),
            ),
        )
        .where(group.candidate_id.in_(variant_ids))
        .order_by(group.external_id)
    )
    for group_id, candidate_id, number, members, label, summary in session.execute(
        group_query
    ).tuples():
        key = variant_ids[candidate_id], number
        if key in group_keys:
            raise ValueError("Duplicate group identifier within a report variant")
        group_keys.add(key)
        groups[group_id] = key
        sizes[candidate_id] += members
        out.add("groups", *key, members, label, summary)
    for row in candidates:
        clarity = (
            None if row.silhouette_score is None else min(1, max(0, (1 + row.silhouette_score) / 2))
        )
        out.add(
            "variants",
            variant_ids[row.id],
            row.group_count,
            row.id == default.id,
            row.id == auto.id,
            sizes[row.id],
            row.selection_score,
            row.silhouette_score,
            clarity,
            row.balance_score,
        )
    variant_statement_scores(
        session,
        out=out,
        frame=frame,
        variant_ids=variant_ids,
        default_id=default.id,
    )
    if roster.owner:
        member = m.OpinionGroupUser
        query = (
            select(member.group_id, member.user_id)
            .join(m.User, m.User.id == member.user_id)
            .where(member.candidate_id.in_(variant_ids), ~m.User.is_deleted)
        )
        for group_id, user_id in session.execute(query.execution_options(yield_per=1024)).tuples():
            variant_id, number = groups[group_id]
            if user_id is not None and user_id in roster.ids:
                out.add("group-memberships", variant_id, roster.ids[user_id], number)
    stat = m.OpinionGroupOpinionStats
    query = select(
        stat.group_id,
        stat.analysis_snapshot_opinion_id,
        stat.num_agrees,
        stat.num_disagrees,
        stat.num_passes,
        stat.representative_agreement_type,
        stat.representative_probability_agreement,
    ).where(stat.group_id.in_(groups))
    for gid, sid, agrees, disagrees, passes, stance, probability in session.execute(
        query.execution_options(yield_per=1024)
    ).tuples():
        if sid in statement_ids:
            out.add_group_counts(
                group=groups[gid],
                statement_id=statement_ids[sid],
                agrees=agrees,
                disagrees=disagrees,
                passes=passes,
                representative_stance=stance,
                representative_probability=probability,
            )
    return groups


def surveys(
    session: Session,
    *,
    job: Job,
    out: Capture,
    roster: Roster,
    frame: ServedFrame,
    groups: dict[int, tuple[str, int]],
) -> ProjectAnswerCoverage:
    if frame.survey_aggregate_snapshot_id is None:
        return "no_project_survey" if job.owner else "not_authorized"
    survey = session.get(m.SurveyAggregateSnapshot, frame.survey_aggregate_snapshot_id)
    if survey is None or survey.conversation_id != job.conversation_id:
        raise SnapshotDeleted
    capture_survey_aggregates(
        session,
        out=out,
        frame=frame,
        survey=survey,
        owner=job.owner,
        groups=groups,
    )
    if not job.owner:
        return "not_authorized"
    answers = (
        session.get(m.SurveyAggregateSnapshot, survey.source_survey_aggregate_snapshot_id)
        if survey.source_survey_aggregate_snapshot_id
        else survey
    )
    if answers is None or answers.conversation_id != job.conversation_id:
        raise SnapshotIncomplete
    if answers.survey_config_id is not None and session.scalar(
        select(m.SurveyConfig.id).where(
            m.SurveyConfig.id == answers.survey_config_id,
            m.SurveyConfig.conversation_id == job.conversation_id,
            m.SurveyConfig.deleted_at.is_(None),
        )
    ):
        if not answers.export_answers_captured:
            raise SnapshotIncomplete
        capture_individual_answers(session, out=out, roster=roster, snapshot=answers)
    return capture_project_answers(session, out=out, roster=roster, snapshot=answers)


def legacy_survey_groups(
    session: Session,
    *,
    frame: ServedFrame,
    survey: m.SurveyAggregateSnapshot,
    groups: dict[int, tuple[str, int]],
) -> tuple[int, dict[int, int]] | None:
    """Return the saved candidate and its group mapping only for an identical partition."""
    if (
        not groups
        or survey.analysis_snapshot_id != frame.analysis_snapshot_id
        or survey.survey_choice_capture_id is not None
        or survey.source_survey_aggregate_snapshot_id is not None
    ):
        return None

    # Match the API's legacySurveyGroups.ts. A released worker could save only
    # the winning candidate's rows even when it produced fewer groups than asked.
    result, candidate = m.SurveyAggregateResult, m.OpinionGroupCandidate
    variant, assessment = m.OpinionGroupVariant, m.OpinionGroupCandidateAssessment
    saved = (
        session.execute(
            select(candidate.id, variant.group_count, NotNullable(result.group_id))
            .select_from(result)
            .join(candidate, candidate.id == result.candidate_id)
            .join(variant, variant.id == candidate.opinion_group_variant_id)
            .join(assessment, assessment.candidate_id == candidate.id)
            .where(
                result.survey_aggregate_snapshot_id == survey.id,
                result.scope == "opinion_group",
                candidate.snapshot_result_id == frame.result_id,
                candidate.outcome == "success",
                assessment.hidden_reason.is_(None),
                assessment.selection_score.is_not(None),
            )
            .distinct()
        )
        .tuples()
        .all()
    )
    if not saved:
        return None
    source_id, requested, _ = saved[0]
    if requested <= len(saved) or any(cid != source_id or gid in groups for cid, _, gid in saved):
        return None

    # Only one visible variant can have this count within a result. Compare
    # complete identity pairs in PostgreSQL, including unlinked participants.
    group, member = m.OpinionGroup, m.OpinionGroupUser
    target = variant_key(len(saved))
    displayed_ids = {gid for gid, (key, _) in groups.items() if key == target}
    if len(displayed_ids) != len(saved):
        return None
    identities = func.array_agg(
        aggregate_order_by(
            func.row(member.participant_id, member.user_id), member.participant_id, member.user_id
        )
    )
    partition = (
        select(group.id, identities.label("identities"))
        .select_from(group)
        .join(member, and_(member.group_id == group.id, member.candidate_id == group.candidate_id))
        .where(group.num_users > 0)
        .group_by(group.id)
        .having(func.count() == group.num_users)
    )
    original = partition.where(group.candidate_id == source_id).subquery()
    displayed = partition.where(group.id.in_(displayed_ids)).subquery()
    matches = (
        session.execute(
            select(original.c.id, displayed.c.id)
            .join(displayed, displayed.c.identities == original.c.identities)
            .where(
                select(func.count(group.id))
                .where(group.candidate_id == source_id)
                .scalar_subquery()
                == len(saved)
            )
        )
        .tuples()
        .all()
    )
    if (
        len(matches) != len(saved)
        or {old for old, _ in matches} != {gid for _, _, gid in saved}
        or {new for _, new in matches} != displayed_ids
    ):
        return None
    return source_id, dict(matches)


def geographic_reference(option_id: SQLColumnExpression[int | None]):
    choice = m.SurveyGeographicChoice
    return (
        select(
            array(
                [
                    func.coalesce(choice.survey_edition, choice.edition),
                    case((choice.outside, "OUTSIDE"), else_=choice.code),
                ]
            )
        )
        .where(choice.option_id == option_id)
        .order_by(choice.question_content_id.desc())
        .limit(1)
        .scalar_subquery()
    )


def capture_geography(session: Session, *, out: Capture) -> None:
    if not out.places:
        return
    out.include("survey-geography")
    area = m.GeographicArea
    parent = aliased(area)
    dataset = m.GeographicDataset

    def in_edition(place: type[m.GeographicArea]):
        return or_(
            and_(dataset.revision.is_(None), place.edition == dataset.edition),
            and_(
                place.valid_from <= dataset.revision,
                or_(place.valid_until.is_(None), place.valid_until > dataset.revision),
            ),
        )

    keys = {(edition, code) for (_, _, code), edition in out.places.items() if code != "OUTSIDE"}
    labels: dict[tuple[str, str], str] = {}
    paths: dict[tuple[str, str], dict[str, str]] = {}
    for batch in batched(keys, 2000, strict=False):
        query = (
            select(dataset.edition, area.code, area.name, area.level, parent.code, parent.level)
            .select_from(dataset)
            .join(area, in_edition(area))
            .outerjoin(parent, and_(in_edition(parent), parent.code == any_(area.ancestors)))
            .where(dataset.published_at.is_not(None), tuple_(dataset.edition, area.code).in_(batch))
        )
        for edition, code, name, level, ancestor, ancestor_level in session.execute(query):
            key = edition, code
            labels[key] = name
            path = paths.setdefault(key, {level: code})
            if ancestor is not None:
                path[ancestor_level] = ancestor
    for (scope, question, code), edition in out.places.items():
        key = edition, code
        if code != "OUTSIDE" and key not in paths:
            raise SnapshotIncomplete
        path = paths.get(key, {})
        out.add(
            "survey-geography",
            scope,
            question,
            code,
            labels.get(key, "Outside the selected areas"),
            edition,
            path.get("region"),
            path.get("country"),
            path.get("subdivision"),
            path.get("district"),
            path.get("municipality"),
        )


def capture_survey_aggregates(
    session: Session,
    *,
    out: Capture,
    frame: ServedFrame,
    survey: m.SurveyAggregateSnapshot,
    owner: bool,
    groups: dict[int, tuple[str, int]],
) -> None:
    result, q, opt = m.SurveyAggregateResult, m.SurveyAggregateQuestion, m.SurveyAggregateOption
    # Remap only survey rows, never statements, individual answers or memberships.
    legacy = legacy_survey_groups(session, frame=frame, survey=survey, groups=groups)
    displayed_group: SQLColumnExpression[int | None]
    if legacy is None:
        displayed_group = result.group_id
        group_filter = result.group_id.in_(groups)
    else:
        source_id, remap = legacy
        displayed_group = case(remap, value=result.group_id)
        group_filter = and_(result.candidate_id == source_id, result.group_id.in_(remap))
    current = m.SurveyQuestion
    enforce = (
        false()
        if owner
        else or_(
            q.is_public_aggregate_suppression_enabled,
            func.coalesce(
                current.is_public_aggregate_suppression_enabled,
                q.project_question_id.is_not(None),
            ),
        )
    )
    label = m.SurveyQuestionOptionContent
    reference = geographic_reference(
        func.coalesce(opt.survey_question_option_id, label.survey_question_option_id)
    )
    hidden_directory = and_(
        enforce,
        func.bool_or(and_(reference.is_not(None), result.is_suppressed)).over(
            partition_by=(q.question_slug_id, q.project_question_id)
        ),
    )
    suppressed = and_(
        enforce,
        func.bool_or(result.is_suppressed).over(partition_by=(q.id, result.group_id)),
    )
    overall = survey.id
    if survey.source_survey_aggregate_snapshot_id is not None and not session.scalar(
        select(
            select(result.survey_aggregate_snapshot_id)
            .where(result.survey_aggregate_snapshot_id == survey.id, result.group_id.is_(None))
            .exists()
        )
    ):
        # Older replacements captured only group rows.
        overall = survey.source_survey_aggregate_snapshot_id
    question_key = func.coalesce(q.question_slug_id, cast(q.project_question_id, String))
    option_key = func.coalesce(opt.option_slug_id, cast(opt.project_option_id, String))
    visible = (
        select(
            hidden_directory.label("hidden_directory"),
            reference.label("location"),
            displayed_group.label("displayed_group"),
            question_key.label("question_key"),
            option_key.label("option_key"),
            q.question_text,
            opt.option_text,
            case(
                (suppressed, None), (enforce, result.suppressed_count), else_=result.full_count
            ).label("answer_count"),
            case((suppressed, None), else_=result.respondent_count).label("respondents"),
            case(
                (suppressed, None),
                (enforce, result.suppressed_percentage),
                else_=result.full_percentage,
            ).label("percentage"),
            suppressed.label("suppressed"),
            case((q.project_question_id.is_not(None), "project"), else_="activity").label("scope"),
            enforce.label("protected"),
            result.candidate_id,
            q.question_order,
            q.id.label("question_id"),
            opt.option_order,
            opt.id.label("option_id"),
        )
        .select_from(result)
        .join(q, q.id == result.survey_aggregate_question_id)
        .join(opt, opt.id == result.survey_aggregate_option_id)
        .outerjoin(label, label.id == opt.option_content_id)
        .join(m.Conversation, m.Conversation.id == frame.conversation_id)
        .join(m.Project, m.Project.id == m.Conversation.project_id)
        .outerjoin(m.SurveyChoiceCaptureSource, m.SurveyChoiceCaptureSource.id == q.source_id)
        .outerjoin(
            current,
            or_(
                and_(
                    current.conversation_id == frame.conversation_id,
                    current.slug_id == q.question_slug_id,
                ),
                and_(
                    current.project_id == m.Project.id,
                    current.project_question_id == q.project_question_id,
                    current.current_content_id.is_not(None),
                ),
            ),
        )
        .where(
            m.Project.deleted_at.is_(None),
            m.Conversation.deleted_at.is_(None),
            or_(
                q.project_question_id.is_(None),
                m.SurveyChoiceCaptureSource.project_id == m.Project.id,
            ),
            or_(
                and_(result.group_id.is_(None), result.survey_aggregate_snapshot_id == overall),
                and_(group_filter, result.survey_aggregate_snapshot_id == survey.id),
            ),
        )
        .subquery()
    )
    v = visible.c
    option = (v.scope, v.question_key, v.option_key)
    total = func.max(v.answer_count).filter(v.displayed_group.is_(None)).over(partition_by=option)
    grouped = func.sum(v.answer_count).over(partition_by=(*option, v.candidate_id))
    checked = select(
        visible,
        and_(
            v.protected,
            v.displayed_group.is_not(None),
            (total - grouped).between(1, survey.suppression_threshold - 1),
        ).label("small_remainder"),
    ).subquery()
    c = checked.c
    hide_groups = func.bool_or(c.small_remainder).over(
        partition_by=(c.scope, c.question_key, c.candidate_id)
    )
    query = select(
        c.hidden_directory,
        hide_groups,
        c.location,
        c.displayed_group,
        c.question_key,
        c.option_key,
        c.question_text,
        c.option_text,
        c.answer_count,
        c.respondents,
        c.percentage,
        c.suppressed,
        c.scope,
    ).order_by(
        c.scope.desc(),
        c.question_order,
        c.question_id,
        c.option_order,
        c.option_id,
        c.displayed_group,
    )
    previous_key = None
    for (
        hidden,
        hide_group,
        location,
        group_id,
        question_id,
        option_id,
        question,
        answer,
        *counts,
        scope,
    ) in session.execute(query.execution_options(yield_per=1024)).tuples():
        if hidden or (location is not None and (hide_group or counts[0] == 0)):
            continue
        if hide_group:
            counts = [None, None, None, True]
        key = group_id, question_id, option_id, scope
        if key == previous_key:
            raise ValueError("Duplicate survey option aggregate in the report frame")
        previous_key = key
        place = out.record_place(scope, question_id, location)
        values = (question, "Outside the selected areas" if place == "OUTSIDE" else answer, *counts)
        if group_id is None:
            out.add("survey-aggregates", question_id, option_id, *values, scope, place)
        else:
            out.add(
                "group-survey-aggregates",
                *groups[group_id],
                question_id,
                option_id,
                *values,
                scope,
                place,
            )


type SurveyAnswerRow = tuple[
    UUID,
    str | UUID | None,
    str | UUID | None,
    str | None,
    str | None,
    str | None,
    bool,
    list[str] | None,
]


def write_survey_answers(
    rows: Iterable[SurveyAnswerRow],
    *,
    out: Capture,
    roster: Roster,
    scope: Literal["activity", "project"],
) -> None:
    previous_user_id = None
    for user_id, qid, oid, label, value, write_in, completed, location in rows:
        if user_id not in roster.ids:
            continue
        if qid is None and previous_user_id == user_id:
            continue
        previous_user_id = user_id
        place = out.record_place(scope, str(qid), location) if qid is not None else None
        out.add(
            "survey-answers",
            out.count("survey-answers"),
            roster.ids[user_id],
            str(qid) if qid is not None else None,
            str(oid) if oid is not None else None,
            label,
            "Outside the selected areas" if place == "OUTSIDE" else value,
            write_in,
            None if qid is None else oid is None,
            completed,
            scope,
            place,
        )


def capture_individual_answers(
    session: Session,
    *,
    out: Capture,
    roster: Roster,
    snapshot: m.SurveyAggregateSnapshot,
) -> None:
    row, resp = m.SurveyExportAnswer, m.SurveyResponse
    q, question = m.SurveyQuestionContent, m.SurveyQuestion
    opt, option = m.SurveyQuestionOptionContent, m.SurveyQuestionOption
    selection = m.SurveyAnswerOption
    query = (
        select(
            resp.participant_id,
            Nullable(question.slug_id),
            Nullable(option.slug_id),
            Nullable(q.question_text),
            Nullable(opt.option_text),
            case((option.allows_text, selection.write_in)),
            row.completed,
            geographic_reference(option.id),
        )
        .select_from(row)
        .join(resp, resp.id == row.response_id)
        .outerjoin(q, q.id == row.question_content_id)
        .outerjoin(question, question.id == q.survey_question_id)
        .outerjoin(opt, opt.id == row.option_content_id)
        .outerjoin(option, option.id == opt.survey_question_option_id)
        .outerjoin(
            selection,
            and_(
                selection.id == row.option_selection_id,
                selection.write_in_version == row.write_in_version,
                selection.deleted_at.is_(None),
            ),
        )
        .where(
            row.snapshot_id == snapshot.id,
            resp.conversation_id == snapshot.conversation_id,
            resp.withdrawn_at.is_(None),
            or_(
                row.answer_id.is_(None),
                and_(
                    question.survey_config_id == snapshot.survey_config_id,
                    question.current_content_id.is_not(None),
                ),
            ),
            or_(row.option_selection_id.is_(None), option.current_content_id.is_not(None)),
        )
        .order_by(row.response_id, row.answer_id.is_(None), row.id)
    )
    write_survey_answers(
        session.execute(query.execution_options(yield_per=1024)).tuples(),
        out=out,
        roster=roster,
        scope="activity",
    )


def capture_project_answers(
    session: Session,
    *,
    out: Capture,
    roster: Roster,
    snapshot: m.SurveyAggregateSnapshot,
) -> ProjectAnswerCoverage:
    if snapshot.survey_choice_capture_id is None:
        return "unavailable"
    source, config, conversation = m.SurveyChoiceCaptureSource, m.SurveyConfig, m.Conversation
    captured = (
        session.execute(
            select(source.id, source.project_id, Nullable(config.id))
            .select_from(source)
            .outerjoin(
                conversation,
                and_(
                    conversation.id == snapshot.conversation_id,
                    conversation.project_id == source.project_id,
                ),
            )
            .outerjoin(
                config,
                and_(config.project_id == conversation.project_id, config.deleted_at.is_(None)),
            )
            .where(
                source.capture_id == snapshot.survey_choice_capture_id,
                source.project_id.is_not(None),
            )
        )
        .tuples()
        .one_or_none()
    )
    if captured is None:
        return "no_project_survey"
    source_id, project_id, config_id = captured
    if config_id is None or not snapshot.export_answers_captured:
        return "unavailable"
    row, response = m.SurveyExportAnswer, m.SurveyResponse
    answer, selection = m.SurveyAnswer, m.SurveyAnswerOption
    question, option = m.SurveyQuestion, m.SurveyQuestionOption
    q, opt = m.SurveyAggregateQuestion, m.SurveyAggregateOption
    skipped = and_(row.answer_id.is_not(None), row.option_selection_id.is_(None))
    query = (
        select(
            response.participant_id,
            question.project_question_id,
            opt.project_option_id,
            Nullable(q.question_text),
            Nullable(opt.option_text),
            case(
                (
                    and_(option.allows_text, selection.write_in_version == row.write_in_version),
                    selection.write_in,
                )
            ),
            row.completed,
            geographic_reference(option.id),
        )
        .select_from(row)
        .join(response, response.id == row.response_id)
        .outerjoin(
            answer, and_(answer.id == row.answer_id, answer.survey_response_id == response.id)
        )
        .outerjoin(question, question.id == answer.survey_question_id)
        .outerjoin(
            selection,
            and_(selection.id == row.option_selection_id, selection.survey_answer_id == answer.id),
        )
        .outerjoin(option, option.id == selection.survey_question_option_id)
        .outerjoin(
            q, and_(q.source_id == source_id, q.project_question_id == question.project_question_id)
        )
        .outerjoin(
            opt,
            and_(
                opt.survey_aggregate_question_id == q.id,
                opt.project_option_id == option.project_option_id,
            ),
        )
        .where(
            row.snapshot_id == snapshot.id,
            row.completed.is_(True),
            response.withdrawn_at.is_(None),
            response.project_id == project_id,
            or_(
                row.answer_id.is_(None),
                and_(
                    answer.deleted_at.is_(None),
                    question.survey_config_id == config_id,
                    question.current_content_id.is_not(None),
                    answer.answered_question_semantic_version == q.question_semantic_version,
                    or_(
                        and_(
                            selection.deleted_at.is_(None),
                            option.current_content_id.is_not(None),
                            opt.project_option_id.is_not(None),
                        ),
                        and_(skipped, ~q.is_required),
                    ),
                ),
            ),
        )
        .order_by(row.response_id, row.answer_id.is_(None), q.question_order, opt.option_order)
    )
    write_survey_answers(
        session.execute(query.execution_options(yield_per=1024)).tuples(),
        out=out,
        roster=roster,
        scope="project",
    )
    return "selections"


def checkpoint_votes(
    session: Session,
    *,
    out: Capture,
    frame: ServedFrame,
    statement_ids: dict[int, int],
) -> None:
    inputs = m.AnalysisInputSnapshot
    payload = session.scalar(
        select(inputs.payload).where(
            inputs.id == frame.input_id, inputs.export_votes_revoked_at.is_(None)
        )
    )
    if payload is None:
        raise SnapshotDeleted
    try:
        with pa.CompressedInputStream(pa.BufferReader(payload), "zstd") as stream:
            matrix: object = json.load(stream)
    except (ValueError, OSError) as exc:
        raise SnapshotIncomplete from exc
    match matrix:
        case {"schema_version": 1 | 2, "votes": list(cells)} if len(cells) == frame.vote_count:
            pass
        case _:
            raise SnapshotIncomplete
    source, content, vote = m.AnalysisExportVoteSource, m.VoteContent, m.Vote
    dates = iter(
        session.execute(
            select(source.participant_index, source.opinion_index, content.created_at)
            .join(content, content.id == source.revision_id)
            .join(vote, vote.id == content.vote_id)
            .join(m.ConversationParticipant, m.ConversationParticipant.id == vote.participant_id)
            .join(m.User, m.User.id == m.ConversationParticipant.user_id)
            .where(
                source.input_snapshot_id == frame.input_id,
                ~m.User.is_deleted,
                vote.author_id == m.User.id,
            )
            .order_by(source.participant_index, source.opinion_index)
            .execution_options(yield_per=1024)
        ).tuples()
    )
    date = next(dates, None)
    choices = {-1: "disagree", 0: "pass", 1: "agree"}
    columns = set(statement_ids.values())
    out.include("effective-votes")
    previous = (-1, -1)
    for cell in cells:
        match cell:
            case {
                "participant_index": int(participant_index),
                "opinion_index": int(opinion_index),
                "vote": int(choice),
            } if (
                not any(isinstance(v, bool) for v in (participant_index, opinion_index, choice))
                and 0 <= participant_index < frame.participant_count
                and opinion_index in columns
                and choice in choices
                and (participant_index, opinion_index) > previous
            ):
                previous = participant_index, opinion_index
            case _:
                raise SnapshotIncomplete
        recorded = None
        if date is not None and (date[0], date[1]) == (participant_index, opinion_index):
            recorded = utc(date[2])
            date = next(dates, None)
        out.add("effective-votes", participant_index, opinion_index, choices[choice], recorded)


def begin_capture_snapshot(session: Session) -> None:
    _ = session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))


@contextmanager
def capture_session(primary: Engine, *, replica: Engine | None, job: Job) -> Generator[Session]:
    if replica is not None:
        with Session(replica) as session, session.begin():
            try:
                begin_capture_snapshot(session)
                request = m.ConversationExportRequest
                view = m.ConversationViewSnapshot
                visible = session.scalar(
                    available_snapshot(job).where(
                        view.survey_aggregate_snapshot_id.is_(None),
                        view.close_replacement_generation.is_(None),
                        disclosure_revision(job).scalar_subquery() == job.disclosure_revision,
                        select(request.id)
                        .where(request.id == job.request_id, active_request())
                        .exists(),
                    )
                )
                if visible is not None:
                    require_access(session, job=job)
            except (OperationalError, AccessRevoked):
                session.rollback()
                log.info("Confirming export on primary")
            else:
                if visible is not None:
                    yield session
                    return

    with Session(primary) as session, session.begin():
        begin_capture_snapshot(session)
        generation = select(m.ConversationExportGeneration.id).where(lease_matches(job))
        if session.scalar(generation) is None:
            raise Superseded
        if session.scalar(available_snapshot(job)) is None:
            raise SnapshotDeleted
        if session.scalar(disclosure_revision(job)) != job.disclosure_revision:
            raise DisclosureChanged
        require_access(session, job=job)
        yield session


def capture(engine: Engine, *, replica: Engine | None, job: Job, out: Capture) -> ExportMetadata:
    for name in (
        "participants",
        "statements",
        "variants",
        "variant-statement-scores",
        "groups",
        "group-statement-counts",
        "survey-aggregates",
        "group-survey-aggregates",
    ):
        out.include(name)
    if job.owner:
        out.include("group-memberships")
        out.include("survey-answers")
    roster = Roster(out=out, owner=job.owner)
    with capture_session(engine, replica=replica, job=job) as session:
        activity = activity_metadata(session, job=job)
        frame = served_frame(session, job=job)
        roster.load(session, frame=frame)
        ids = statements(session, out=out, frame=frame, roster=roster)
        groups = group_results(
            session,
            out=out,
            frame=frame,
            roster=roster,
            preference=activity["facilitatorPreference"],
            statement_ids=ids,
        )
        project_answers = surveys(
            session, job=job, out=out, frame=frame, roster=roster, groups=groups
        )
        capture_geography(session, out=out)
        if job.include_votes:
            checkpoint_votes(session, out=out, frame=frame, statement_ids=ids)
    return {
        **activity,
        "inputMode": "Closing inputs"
        if frame.input_mode == m.AnalysisInputMode.closing
        else "Live inputs",
        "computedAt": utc(frame.computed_at),
        "countedVoters": frame.participant_count,
        "totalParticipantCount": frame.total_participant_count,
        "excludedParticipantCount": frame.total_participant_count - frame.participant_count,
        "countedVotes": frame.vote_count,
        "totalVoteCount": frame.total_vote_count,
        "totalStatementCount": frame.total_statement_count,
        "moderatedStatementCount": frame.moderated_statement_count,
        "projectSurveyAnswers": project_answers,
        "voteRows": "Included" if job.include_votes else "Not requested",
        "participantCount": frame.participant_count,
        "statementCount": out.count("statements"),
        "optionalResources": {
            "effective-votes": {
                "status": "included" if job.include_votes else "not_requested",
            },
            "survey-answers": {"status": "included" if job.owner else "not_authorized"},
            "group-memberships": {"status": "included" if job.owner else "not_authorized"},
        },
    }
