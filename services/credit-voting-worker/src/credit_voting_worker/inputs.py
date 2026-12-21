from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from agora_analysis_worker_shared.activity_survey_catalogue import fetch_active_survey_configs
from agora_analysis_worker_shared.survey_choice_capture import load_project_surveys
from agora_analysis_worker_shared.survey_responses import survey_population
from sqlalchemy import func, select

from credit_voting_worker.generated_models import (
    ConversationParticipant,
    CreditVotingConfig,
    QvAllocation,
    QvResponse,
    QvResponseVersion,
    RankingItem,
    User,
)
from credit_voting_worker.generated_rules import QV_RULE_VERSION
from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from collections.abc import Mapping, Sequence
    from uuid import UUID

    from agora_analysis_worker_shared.survey_aggregates import SurveyConfigSnapshot
    from agora_analysis_worker_shared.survey_choice_capture import ProjectSurvey
    from sqlalchemy import Select
    from sqlalchemy.orm import Session
    from sqlalchemy.sql.elements import ColumnElement


@dataclass(frozen=True)
class QvItemInput:
    slug_id: str
    content_id: int


@dataclass(frozen=True)
class QvAllocationInput:
    item_slug_id: str
    votes: int


def project_live_ballot(
    *,
    version: QvResponseVersion,
    allocations: Sequence[QvAllocation],
    config: CreditVotingConfig,
    items: Mapping[int, QvItemInput],
) -> tuple[QvAllocationInput, ...]:
    """Validate the saved ballot before projecting current item availability."""
    if (
        not allocations
        or version.credit_budget != config.credit_budget
        or version.credit_pricing != "quadratic"
        or version.allow_opposition != config.allow_opposition
        or version.rule_version != QV_RULE_VERSION
        or version.statement_set_revision != config.statement_set_revision
        or sum(row.votes**2 for row in allocations) != version.credits_spent
        or not 1 <= version.credits_spent <= config.credit_budget
    ):
        raise InvalidInputError("Unsupported QV ballot provenance")
    if any(
        row.votes == 0
        or row.votes**2 > config.credit_budget
        or (row.votes < 0 and not config.allow_opposition)
        for row in allocations
    ):
        raise InvalidInputError("Invalid QV ballot allocations")

    projected: list[QvAllocationInput] = []
    for row in allocations:
        item = items.get(row.item_id)
        if item is not None and item.content_id == row.content_id and row.deleted_at is None:
            # Exclusion never transfers credits or changes surviving signed votes.
            projected.append(QvAllocationInput(item_slug_id=item.slug_id, votes=row.votes))
    return tuple(projected)


def _available_allocation_condition() -> ColumnElement[bool]:
    return (
        select(QvAllocation.item_id)
        .join(RankingItem, RankingItem.id == QvAllocation.item_id)
        .where(
            QvAllocation.version_id == QvResponse.current_version_id,
            QvAllocation.deleted_at.is_(None),
            RankingItem.current_content_id == QvAllocation.content_id,
            RankingItem.deleted_at.is_(None),
            RankingItem.account_hidden_at.is_(None),
            RankingItem.is_seed.is_(True),
        )
        .exists()
    )


def eligible_response_query(*, conversation_id: int) -> Select[tuple[UUID, UUID]]:
    """Account-eligible saved ballots; capture validates before projecting choices."""
    return (
        select(QvResponseVersion.id, User.id)
        .select_from(QvResponse)
        .join(ConversationParticipant, ConversationParticipant.id == QvResponse.participant_id)
        .join(User, User.id == ConversationParticipant.user_id)
        .join(QvResponseVersion, QvResponseVersion.id == QvResponse.current_version_id)
        .where(
            QvResponse.conversation_id == conversation_id,
            QvResponse.deleted_at.is_(None),
            QvResponse.account_hidden_at.is_(None),
            QvResponseVersion.deleted_at.is_(None),
            User.is_deleted.is_(False),
        )
    )


@dataclass(frozen=True)
class ParticipationSurveys:
    project: ProjectSurvey | None
    activity: SurveyConfigSnapshot | None


def load_participation_surveys(
    *, session: Session, conversation_id: int, project_id: int
) -> ParticipationSurveys:
    project = load_project_surveys(session, [project_id]).get(project_id)
    activity = fetch_active_survey_configs(session, owner_ids=[conversation_id]).get(
        conversation_id
    )
    return ParticipationSurveys(project=project, activity=activity)


def count_live_participants(*, session: Session, conversation_id: int, project_id: int) -> int:
    candidates = eligible_response_query(conversation_id=conversation_id).where(
        _available_allocation_condition()
    )
    surveys = load_participation_surveys(
        session=session, conversation_id=conversation_id, project_id=project_id
    )
    if surveys.project is None and surveys.activity is None:
        return session.scalars(select(func.count()).select_from(candidates.subquery())).one()
    total = 0
    account_ids = session.scalars(
        candidates.with_only_columns(User.id).execution_options(yield_per=500)
    )
    for batch in account_ids.partitions(500):
        eligible, _ = survey_population(
            session,
            conversation_id=conversation_id,
            project=surveys.project,
            activity=surveys.activity,
            users=batch,
        )
        total += len(eligible)
    return total
