from __future__ import annotations

from typing import TYPE_CHECKING, TypedDict
from uuid import uuid4

from sqlalchemy import insert, literal, select, update
from sqlalchemy.orm import Session

from credit_voting_worker.closing_survey import capture_closing_questions
from credit_voting_worker.generated_models import (
    Conversation,
    CreditVotingConfig,
    QvAllocation,
    QvCalculation,
    QvCalculationState,
    QvInputAllocation,
    QvInputBallot,
    QvInputBallotEligibility,
    QvInputItem,
    QvInputSnapshot,
    QvResponseVersion,
    RankingItem,
    RankingItemContent,
    User,
)
from credit_voting_worker.generated_rules import (
    QV_ALGORITHM_VERSION,
    QV_RULE_VERSION,
)
from credit_voting_worker.inputs import (
    QvItemInput,
    eligible_response_query,
    load_participation_surveys,
    project_live_ballot,
    survey_eligible_accounts,
)
from credit_voting_worker.survey_report import new_survey_report
from credit_voting_worker.work import Claim, lock_claim, renew_claim

if TYPE_CHECKING:
    from collections.abc import Callable
    from uuid import UUID

    from sqlalchemy import Engine


class InputBallotRow(TypedDict):
    snapshot_id: UUID
    ballot_index: int


class InputAllocationRow(InputBallotRow):
    item_slug_id: str
    votes: int


class InputBallotEligibilityRow(InputBallotRow):
    user_id: UUID
    is_account_hidden: bool


def capture_inputs(
    *, engine: Engine, claim: Claim, lease_seconds: int, should_stop: Callable[[], bool]
) -> UUID | None:
    with (
        engine.connect().execution_options(isolation_level="REPEATABLE READ") as connection,
        Session(connection) as session,
        session.begin(),
    ):
        if should_stop():
            raise InterruptedError("QV capture stopped")
        job = lock_claim(session=session, claim=claim)
        if job is None:
            return None
        if job.input_snapshot_id is not None:
            renew_claim(session=session, claim=claim, lease_seconds=lease_seconds)
            return job.input_snapshot_id
        target = session.execute(
            select(Conversation.project_id, Conversation.closed_finalized_at)
            .join(
                QvCalculationState,
                QvCalculationState.conversation_id == Conversation.id,
            )
            .where(
                Conversation.id == claim.conversation_id,
                Conversation.is_closed.is_(True),
                Conversation.prioritization_type == "qv",
                Conversation.is_importing.is_(False),
                Conversation.current_content_id.is_not(None),
                QvCalculationState.generation == claim.generation,
            )
        ).one_or_none()
        if target is None:
            return None
        project_id = target.project_id
        config = session.scalars(
            select(CreditVotingConfig)
            .join(
                Conversation,
                Conversation.credit_voting_config_id == CreditVotingConfig.id,
            )
            .where(Conversation.id == claim.conversation_id)
        ).one()
        snapshot_id = uuid4()
        session.execute(
            insert(QvInputSnapshot).values(
                id=snapshot_id,
                calculation_id=claim.calculation_id,
                credit_budget=config.credit_budget,
                credit_pricing="quadratic",
                allow_opposition=config.allow_opposition,
                statement_set_revision=config.statement_set_revision,
                rule_version=QV_RULE_VERSION,
                algorithm_version=QV_ALGORITHM_VERSION,
                participant_count=0,
            )
        )
        # Capture local seeds even if hidden. The report projects current
        # moderation onto stored per-item totals; restore must work without
        # recapturing ballots or changing a close's population.
        source = (
            select(
                RankingItem.id,
                RankingItem.slug_id,
                RankingItemContent.id,
                RankingItemContent.content.is_(None),
            )
            .join(RankingItemContent, RankingItemContent.id == RankingItem.current_content_id)
            .where(
                RankingItem.conversation_id == claim.conversation_id,
                RankingItem.is_seed.is_(True),
                RankingItem.deleted_at.is_(None),
                RankingItem.account_hidden_at.is_(None),
            )
            .order_by(RankingItem.position, RankingItem.id)
        )
        items = session.execute(source.execution_options(yield_per=500)).tuples()
        item_by_id: dict[int, QvItemInput] = {}
        for batch in items.partitions(500):
            if should_stop():
                raise InterruptedError("QV capture stopped")
            for item_id, slug, content_id, missing_document in batch:
                if missing_document:
                    raise ValueError("Ranking item version is missing its backfilled document")
                item_by_id[item_id] = QvItemInput(slug_id=slug, content_id=content_id)
            # Copy documents inside PostgreSQL from the same repeatable-read snapshot.
            session.execute(
                insert(QvInputItem).from_select(
                    [
                        QvInputItem.snapshot_id,
                        QvInputItem.item_slug_id,
                        QvInputItem.source_version,
                        QvInputItem.position,
                        QvInputItem.title,
                        QvInputItem.body,
                        QvInputItem.content,
                    ],
                    source.with_only_columns(
                        literal(snapshot_id),
                        RankingItem.slug_id,
                        RankingItemContent.public_id,
                        RankingItem.position,
                        RankingItemContent.title,
                        RankingItemContent.body,
                        RankingItemContent.content,
                    ).where(RankingItem.id.in_([item_id for item_id, *_ in batch])),
                )
            )
        surveys = load_participation_surveys(
            session=session, conversation_id=claim.conversation_id, project_id=project_id
        )
        survey_report = new_survey_report(
            session,
            conversation_id=claim.conversation_id,
            project=surveys.project if surveys is not None else None,
        )
        candidates = session.execute(
            eligible_response_query(conversation_id=claim.conversation_id)
            .order_by(User.id)
            .with_for_update(read=True, of=User)
            .execution_options(yield_per=500)
        ).tuples()
        participant_count = 0
        for batch in candidates.partitions(500):
            if should_stop():
                raise InterruptedError("QV capture stopped")
            eligible_accounts = (
                None
                if surveys is None
                else survey_eligible_accounts(
                    session=session,
                    conversation_id=claim.conversation_id,
                    surveys=surveys,
                    account_ids=[account_id for _, account_id in batch],
                )
            )
            account_by_version = {
                version_id: account_id
                for version_id, account_id in batch
                if eligible_accounts is None or account_id in eligible_accounts
            }
            if not account_by_version:
                continue
            version_rows = session.scalars(
                select(QvResponseVersion).where(QvResponseVersion.id.in_(account_by_version.keys()))
            ).all()
            allocations = session.scalars(
                select(QvAllocation).where(QvAllocation.version_id.in_(account_by_version.keys()))
            ).all()
            allocations_by_version: dict[UUID, list[QvAllocation]] = {}
            for allocation in allocations:
                allocations_by_version.setdefault(allocation.version_id, []).append(allocation)
            copied_allocations: list[InputAllocationRow] = []
            ballots: list[InputBallotRow] = []
            eligibility: list[InputBallotEligibilityRow] = []
            for version in version_rows:
                projected = project_live_ballot(
                    version=version,
                    allocations=allocations_by_version.get(version.id, []),
                    config=config,
                    items=item_by_id,
                )
                if not projected:
                    continue
                for row in projected:
                    copied_allocations.append(
                        {
                            "snapshot_id": snapshot_id,
                            "ballot_index": participant_count,
                            "item_slug_id": row.item_slug_id,
                            "votes": row.votes,
                        }
                    )
                ballots.append({"snapshot_id": snapshot_id, "ballot_index": participant_count})
                eligibility.append(
                    {
                        "snapshot_id": snapshot_id,
                        "ballot_index": participant_count,
                        "user_id": account_by_version[version.id],
                        "is_account_hidden": False,
                    }
                )
                participant_count += 1
            if ballots:
                session.execute(insert(QvInputBallot).values(ballots))
                session.execute(insert(QvInputBallotEligibility).values(eligibility))
                survey_report.add_ballots(
                    session,
                    conversation_id=claim.conversation_id,
                    account_ids=[row["user_id"] for row in eligibility],
                )
            for offset in range(0, len(copied_allocations), 1000):
                session.execute(
                    insert(QvInputAllocation).values(copied_allocations[offset : offset + 1000])
                )
        session.execute(
            update(QvInputSnapshot)
            .where(QvInputSnapshot.id == snapshot_id)
            .values(participant_count=participant_count, survey_report=survey_report.report())
        )
        if target.closed_finalized_at is None:
            capture_closing_questions(
                session,
                conversation_id=claim.conversation_id,
                snapshot_id=snapshot_id,
                project_id=project_id,
            )
        session.execute(
            update(QvCalculation)
            .where(QvCalculation.id == claim.calculation_id)
            .values(input_snapshot_id=snapshot_id)
        )
        renew_claim(session=session, claim=claim, lease_seconds=lease_seconds)
        return snapshot_id
