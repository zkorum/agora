"""Capture exactly one served report frame, and the requester's permitted current records."""

import hashlib
import logging
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from html.parser import HTMLParser
from time import sleep
from typing import override
from uuid import UUID

from sqlalchemy import NotNullable, and_, case, false, func, or_, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from . import generated_models as m
from .jobs import Job, Superseded, active_request, lease_matches, require_access
from .tables import ActivityMetadata, Capture, ExportMetadata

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

    def person(self, user_id: UUID, username: str) -> int:
        if user_id not in self.ids:
            number = len(self.ids)
            self.ids[user_id] = number
            self.out.add("participants", number, username if self.owner else None)
        return self.ids[user_id]


@dataclass(frozen=True, slots=True)
class ServedFrame:
    analysis_snapshot_id: int
    survey_aggregate_snapshot_id: int | None
    result_id: int
    variants_enabled: bool
    outcome: m.AnalysisResultOutcomeEnum
    participant_count: int
    vote_count: int
    vote_revision_digest: str | None
    computed_at: datetime


def served_frame(session: Session, *, conversation_id: int) -> ServedFrame | None:
    view, snap, result = m.ConversationViewSnapshot, m.AnalysisSnapshot, m.AnalysisSnapshotResult
    inputs = m.AnalysisInputSnapshot
    row = (
        session.execute(
            select(
                snap.id,
                view.survey_aggregate_snapshot_id,
                result.id,
                result.variants_enabled,
                result.outcome,
                inputs.participant_count,
                inputs.vote_count,
                inputs.vote_revision_digest,
                snap.computed_at,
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
            .where(
                view.conversation_id == conversation_id,
                view.activated_at.is_not(None),
                m.AnalysisSpec.analysis_family == "opinion_groups",
            )
            .order_by(view.created_at.desc(), view.id.desc())
            .limit(1)
        )
        .tuples()
        .one_or_none()
    )
    return ServedFrame(*row) if row is not None else None


def activity_metadata(session: Session, *, job: Job) -> ActivityMetadata:
    c, content, p, config = (
        m.Conversation,
        m.ConversationContent,
        m.Project,
        m.PolisConversationConfig,
    )
    row = session.execute(
        select(
            c.slug_id,
            content.title,
            c.conversation_type,
            c.is_closed,
            c.created_at,
            content.created_at.label("edited_at"),
            config.voting_presentation,
            config.preferred_opinion_group_count,
            p.id,
            p.title.label("project_title"),
            p.slug,
            func.now().label("exported_at"),
        )
        .select_from(c)
        .join(content, c.current_content_id == content.id)
        .join(p, p.id == c.project_id)
        .join(config, config.id == c.polis_config_id)
        .where(c.id == job.conversation_id)
    ).one()
    credit, org, ext = (
        m.ProjectOrganizationAttribution,
        m.Organization,
        m.ProjectExternalOrganization,
    )
    name = func.coalesce(org.display_name, ext.display_name)
    credits = session.execute(
        select(name, credit.role)
        .select_from(credit)
        .outerjoin(org, and_(org.id == credit.organization_id, org.deleted_at.is_(None)))
        .outerjoin(ext, and_(ext.id == credit.external_organization_id, ext.deleted_at.is_(None)))
        .where(credit.project_id == row.id, credit.deleted_at.is_(None), name.is_not(None))
        .order_by(credit.role, credit.sort_order)
    ).tuples()
    return {
        "title": row.title,
        "activityId": row.slug_id,
        "project": {
            "title": row.project_title,
            "slug": row.slug,
            "credits": [{"name": n, "role": r.value} for n, r in credits],
        },
        "activityType": row.conversation_type.value,
        "votingPresentation": row.voting_presentation.value,
        "status": "closed" if row.is_closed else "open",
        "createdAt": utc(row.created_at),
        "editedAt": utc(row.edited_at),
        "exportedAt": row.exported_at.astimezone(UTC).isoformat(),
        "facilitatorPreference": row.preferred_opinion_group_count,
        "audience": "owner" if job.owner else "public",
    }


def statements(
    session: Session, *, out: Capture, job: Job, frame: ServedFrame | None, roster: Roster
) -> dict[int, int]:
    op, content, mod, stat = (
        m.Opinion,
        m.OpinionContent,
        m.OpinionModeration,
        m.AnalysisSnapshotOpinion,
    )
    # Zero-vote statements can be absent from the numerical input. Only attach counts
    # when the snapshot identifies this exact content revision; unknown is not zero.
    query = (
        select(
            op.author_id,
            op.created_at,
            content.public_id,
            content.content_plain_text,
            case((content.content_plain_text.is_(None), content.content)).label("content"),
            m.User.is_deleted,
            m.User.username,
            stat.id.label("frame_row"),
            stat.num_agrees,
            stat.num_disagrees,
            stat.num_passes,
        )
        .select_from(op)
        .join(content, content.id == op.current_content_id)
        .join(m.User, m.User.id == op.author_id)
        .outerjoin(mod, and_(mod.opinion_id == op.id, mod.deleted_at.is_(None)))
        .outerjoin(
            stat,
            and_(
                stat.opinion_id == op.id,
                stat.opinion_content_id == content.id,
                stat.analysis_snapshot_id == (frame.analysis_snapshot_id if frame else None),
            ),
        )
        .where(
            op.conversation_id == job.conversation_id,
            or_(op.is_seed, ~m.User.is_deleted),
            or_(mod.id.is_(None), mod.moderation_action != "hide"),
        )
        .order_by(op.created_at, op.id)
    )
    lookup: dict[int, int] = {}
    for number, row in enumerate(session.execute(query.execution_options(yield_per=1024))):
        writer = None if row.is_deleted else roster.person(row.author_id, row.username)
        statement = row.content_plain_text
        if statement is None:
            statement = PlainText.from_html(row.content)
        out.add(
            "statements",
            number,
            writer,
            str(row.public_id),
            statement,
            utc(row.created_at),
            row.num_agrees,
            row.num_disagrees,
            row.num_passes,
        )
        if row.frame_row is not None:
            lookup[row.frame_row] = number
    return lookup


@dataclass(frozen=True, slots=True)
class ScoredCandidate:
    id: int
    group_count: int
    selection_score: float
    silhouette_score: float | None
    balance_score: float | None


def group_results(
    session: Session,
    *,
    out: Capture,
    roster: Roster,
    frame: ServedFrame | None,
    preference: int | None,
    statement_ids: dict[int, int],
) -> dict[int, tuple[str, int]] | None:
    group, candidate, variant = m.OpinionGroup, m.OpinionGroupCandidate, m.OpinionGroupVariant
    assessment = m.OpinionGroupCandidateAssessment
    if frame is None or frame.outcome != "success":
        return None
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
        )
        .order_by(variant.group_count)
    ).tuples()
    candidates = [ScoredCandidate(*row) for row in candidate_rows]
    if not candidates:
        return None
    auto = max(candidates, key=lambda row: (row.selection_score, row.group_count))
    if not frame.variants_enabled:
        candidates = [auto]
    default = next((row for row in candidates if row.group_count == preference), auto)
    variant_ids = {row.id: f"k{row.group_count}" for row in candidates}
    groups: dict[int, tuple[str, int]] = {}
    group_keys: set[tuple[str, int]] = set()
    sizes = dict.fromkeys(variant_ids, 0)
    for group_id, candidate_id, number, members in session.execute(
        select(group.id, group.candidate_id, group.external_id, group.num_users)
        .where(group.candidate_id.in_(variant_ids))
        .order_by(group.external_id)
    ).tuples():
        key = variant_ids[candidate_id], number
        if key in group_keys:
            raise ValueError("Duplicate group identifier within a report variant")
        group_keys.add(key)
        groups[group_id] = key
        sizes[candidate_id] += members
        out.add("groups", *key, members)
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
    if roster.owner:
        member = m.OpinionGroupUser
        query = (
            select(member.group_id, member.user_id, m.User.username)
            .join(m.User, m.User.id == member.user_id)
            .where(member.candidate_id.in_(variant_ids), ~m.User.is_deleted)
        )
        for group_id, user, username in session.execute(
            query.execution_options(yield_per=1024)
        ).tuples():
            variant_id, number = groups[group_id]
            out.add("group-memberships", variant_id, roster.person(user, username), number)
    stat = m.OpinionGroupOpinionStats
    query = select(
        stat.group_id,
        stat.analysis_snapshot_opinion_id,
        stat.num_agrees,
        stat.num_disagrees,
        stat.num_passes,
    ).where(stat.group_id.in_(groups))
    for gid, sid, agrees, disagrees, passes in session.execute(
        query.execution_options(yield_per=1024)
    ).tuples():
        if sid in statement_ids:
            out.add_group_counts(
                *groups[gid],
                statement_ids[sid],
                agrees,
                disagrees,
                passes,
            )
    return groups


def surveys(
    session: Session,
    *,
    job: Job,
    out: Capture,
    roster: Roster,
    frame: ServedFrame | None,
    groups: dict[int, tuple[str, int]] | None,
) -> None:
    config = (
        session.execute(
            select(m.SurveyConfig.id, m.SurveyConfig.is_optional).where(
                m.SurveyConfig.conversation_id == job.conversation_id,
                m.SurveyConfig.deleted_at.is_(None),
            )
        )
        .tuples()
        .one_or_none()
    )
    if config is None:
        return
    config_id, survey_optional = config
    if groups is not None and frame is not None and frame.survey_aggregate_snapshot_id is not None:
        capture_survey_aggregates(
            session,
            out=out,
            config_id=config_id,
            owner=job.owner,
            groups=groups,
            snapshot_id=frame.survey_aggregate_snapshot_id,
        )
    if job.owner:
        capture_individual_answers(
            session,
            out=out,
            roster=roster,
            conversation_id=job.conversation_id,
            config_id=config_id,
            survey_optional=survey_optional,
        )


def capture_survey_aggregates(
    session: Session,
    *,
    out: Capture,
    config_id: int,
    owner: bool,
    snapshot_id: int,
    groups: dict[int, tuple[str, int]],
) -> None:
    result, q, opt = m.SurveyAggregateResult, m.SurveyAggregateQuestion, m.SurveyAggregateOption
    current = m.SurveyQuestion
    # Match the report: current privacy settings override the snapshot setting.
    enforce = (
        false()
        if owner
        else func.coalesce(
            current.is_public_aggregate_suppression_enabled,
            q.is_public_aggregate_suppression_enabled,
        )
    )
    suppressed = and_(enforce, result.is_suppressed)
    query = (
        select(
            result.group_id,
            q.question_slug_id,
            opt.option_slug_id,
            q.question_text,
            opt.option_text,
            case((enforce, result.suppressed_count), else_=result.full_count),
            case((suppressed, None), else_=result.respondent_count),
            case((enforce, result.suppressed_percentage), else_=result.full_percentage),
            suppressed,
        )
        .select_from(result)
        .join(q, q.id == result.survey_aggregate_question_id)
        .join(opt, opt.id == result.survey_aggregate_option_id)
        .outerjoin(
            current,
            and_(
                current.survey_config_id == config_id,
                current.slug_id == q.question_slug_id,
                current.current_content_id.is_not(None),
                current.question_type == "choice",
            ),
        )
        .where(
            result.survey_aggregate_snapshot_id == snapshot_id,
            or_(result.group_id.is_(None), result.group_id.in_(groups)),
        )
        .order_by(q.question_order, opt.option_order, q.id, opt.id, result.group_id)
    )
    previous_key = None
    for group_id, question_id, option_id, *values in session.execute(
        query.execution_options(yield_per=1024)
    ).tuples():
        # The result table has no unique constraint on an option in a scope.
        key = group_id, question_id, option_id
        if key == previous_key:
            raise ValueError("Duplicate survey option aggregate in the report frame")
        previous_key = key
        if group_id is None:
            out.add("survey-aggregates", question_id, option_id, *values)
        else:
            out.add("group-survey-aggregates", *groups[group_id], question_id, option_id, *values)


def capture_individual_answers(
    session: Session,
    *,
    out: Capture,
    roster: Roster,
    conversation_id: int,
    config_id: int,
    survey_optional: bool,
) -> None:
    answer, option, resp = m.SurveyAnswer, m.SurveyAnswerOption, m.SurveyResponse
    question, option_def = m.SurveyQuestion, m.SurveyQuestionOption
    participants = (
        select(resp.participant_id, m.User.username)
        .select_from(resp)
        .join(m.User, m.User.id == resp.participant_id)
        .where(
            resp.conversation_id == conversation_id,
            resp.withdrawn_at.is_(None),
            ~m.User.is_deleted,
        )
    )
    query = (
        participants.add_columns(
            question.slug_id,
            option_def.slug_id,
            m.SurveyQuestionContent.question_text,
            case(
                (question.question_type == "choice", m.SurveyQuestionOptionContent.option_text),
                else_=answer.text_value_plain_text,
            ),
            case(
                (
                    and_(
                        question.question_type == "free_text",
                        answer.text_value_plain_text.is_(None),
                    ),
                    answer.text_value_html,
                )
            ),
            case((option_def.allows_text, option.text_value_plain_text)),
            question.is_required,
            resp.completed_at.is_not(None),
        )
        .join(answer, answer.survey_response_id == resp.id)
        .join(question, question.id == answer.survey_question_id)
        .join(m.SurveyQuestionContent, m.SurveyQuestionContent.id == question.current_content_id)
        .outerjoin(
            option,
            and_(
                question.question_type == "choice",
                option.survey_answer_id == answer.id,
                option.deleted_at.is_(None),
            ),
        )
        .outerjoin(option_def, option_def.id == option.survey_question_option_id)
        .outerjoin(
            m.SurveyQuestionOptionContent,
            m.SurveyQuestionOptionContent.id == option_def.current_content_id,
        )
        .where(
            question.survey_config_id == config_id,
            answer.deleted_at.is_(None),
            answer.answered_question_semantic_version == question.current_semantic_version,
            # A saved choice with no selections can be a skip. A selected option
            # removed by the organizer is neither a visible choice nor a skip.
            or_(option.id.is_(None), m.SurveyQuestionOptionContent.id.is_not(None)),
        )
        .order_by(resp.id, question.display_order, option_def.display_order)
    )
    # Start from saved answers: opening a question alone does not record a skip.
    completions_with_answers: set[UUID] = set()
    for (
        user,
        username,
        qid,
        oid,
        label,
        value,
        legacy_html,
        other,
        required,
        completed,
    ) in session.execute(query.execution_options(yield_per=1024)).tuples():
        if legacy_html is not None:
            value = PlainText.from_html(legacy_html)
        if value is not None and not value.strip():
            value = None
        if value is None and required and not survey_optional:
            continue
        if completed:
            completions_with_answers.add(user)
        out.add(
            "survey-answers",
            out.count("survey-answers"),
            roster.person(user, username),
            qid,
            oid,
            label,
            value,
            other,
            value is None,
            completed,
        )

    # Completion belongs to the response and can survive the last exportable answer.
    completions = participants.where(resp.completed_at.is_not(None)).order_by(resp.id)
    for user, username in session.execute(completions.execution_options(yield_per=1024)).tuples():
        if user not in completions_with_answers:
            out.add(
                "survey-answers",
                out.count("survey-answers"),
                roster.person(user, username),
                None,
                None,
                None,
                None,
                None,
                None,
                True,
            )


def verified_votes(
    session: Session,
    *,
    out: Capture,
    frame: ServedFrame | None,
    statement_ids: dict[int, int],
    roster: Roster,
) -> str:
    if frame is None or frame.vote_revision_digest is None:
        return "Unavailable: this analysis has no retained vote revision evidence."
    # Verify the original revision IDs, not just identical totals or an equal set of choices.
    # Stage rows privately until verified; even the roster must not reveal uncounted voters.
    vote, content, stat = m.Vote, m.VoteContent, m.AnalysisSnapshotOpinion
    query = (
        select(
            content.id, vote.author_id, m.User.username, stat.id, content.vote, content.created_at
        )
        .select_from(stat)
        .join(vote, vote.opinion_id == stat.opinion_id)
        .join(content, content.id == vote.current_content_id)
        .join(m.User, m.User.id == vote.author_id)
        .where(stat.analysis_snapshot_id == frame.analysis_snapshot_id, ~m.User.is_deleted)
        .order_by(content.id)
    )
    digest = hashlib.sha256()
    new_voters: dict[UUID, tuple[int, str]] = {}

    out.include("effective-votes")
    for revision, voter, username, sid, choice, recorded in session.execute(
        query.execution_options(yield_per=1024)
    ).tuples():
        digest.update(revision.to_bytes(4, "big"))
        if sid not in statement_ids:
            continue
        number = roster.ids.get(voter)
        if number is None:
            if voter not in new_voters:
                new_voters[voter] = len(roster.ids) + len(new_voters), username
            number = new_voters[voter][0]
        out.add("effective-votes", number, statement_ids[sid], choice.value, utc(recorded))
    if digest.hexdigest() != frame.vote_revision_digest:
        out.discard_votes()
        return "Unavailable: the source vote revisions do not match the served analysis."
    for user_id, (number, username) in new_voters.items():
        roster.ids[user_id] = number
        out.add("participants", number, username)
    return "Included"


def begin_capture_snapshot(session: Session) -> None:
    _ = session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))


@contextmanager
def capture_session(primary: Engine, *, replica: Engine | None, job: Job) -> Generator[Session]:
    if replica is not None:
        # A physical replica that sees the request has replayed everything committed
        # before enqueue. Capture does not need the later claim to have replayed.
        request_state = select(active_request()).where(
            m.ConversationExportRequest.id == job.request_id
        )
        for attempt in range(2):
            if attempt:
                sleep(0.5)
            with Session(replica) as session, session.begin():
                try:
                    begin_capture_snapshot(session)
                    is_active = session.scalar(request_state)
                except OperationalError:
                    session.rollback()
                    log.warning("Export replica unavailable; using primary")
                    break
                if is_active:
                    yield session
                    return
                if is_active is False:
                    # The request has replayed. Check its current lease on the writer.
                    break

    with Session(primary) as session, session.begin():
        begin_capture_snapshot(session)
        generation = select(m.ConversationExportGeneration.id).where(lease_matches(job))
        if session.scalar(generation) is None:
            raise Superseded
        yield session


def capture(engine: Engine, *, replica: Engine | None, job: Job, out: Capture) -> ExportMetadata:
    for name in (
        "participants",
        "statements",
        "variants",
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
        require_access(session, job=job)
        activity = activity_metadata(session, job=job)
        frame = served_frame(session, conversation_id=job.conversation_id)
        ids = statements(session, job=job, out=out, frame=frame, roster=roster)
        groups = group_results(
            session,
            out=out,
            frame=frame,
            roster=roster,
            preference=activity["facilitatorPreference"],
            statement_ids=ids,
        )
        surveys(session, job=job, out=out, frame=frame, roster=roster, groups=groups)
        vote_rows = (
            verified_votes(session, out=out, frame=frame, statement_ids=ids, roster=roster)
            if job.include_votes
            else "Not requested"
        )
    return {
        **activity,
        "formatVersion": 1,
        "inputMode": "Activated report inputs" if frame else "No served analysis",
        "computedAt": utc(frame.computed_at) if frame else None,
        "countedVoters": frame.participant_count if frame else None,
        "countedVotes": frame.vote_count if frame else None,
        "voteRows": vote_rows,
        "participantCount": len(roster.ids),
        "statementCount": out.count("statements"),
        "optionalResources": {
            "effective-votes": {
                "status": (
                    "included"
                    if "effective-votes" in out.resources
                    else "unavailable"
                    if job.include_votes
                    else "not_requested"
                ),
            },
            "survey-answers": {"status": "included" if job.owner else "not_authorized"},
            "group-memberships": {"status": "included" if job.owner else "not_authorized"},
        },
    }
