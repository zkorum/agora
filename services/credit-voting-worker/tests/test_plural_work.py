from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from agora_analysis_worker_shared import generated_models as analysis
from psycopg.errors import LockNotAvailable
from sqlalchemy import Engine, MetaData, Table, func, insert, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session
from test_calculation import capture, claim, close, publish
from test_stats import seed

from credit_voting_worker.generated_models import (
    AnalysisInputMode,
    Conversation,
    ConversationAnalysisClose,
    ConversationContent,
    PrioritizationRankingChoice,
    PrioritizationRankingConfig,
    PrioritizationRankingOption,
    PrioritizationRankingSource,
    Project,
    ProjectSurveyAnswer,
    ProjectSurveyRevision,
    QvPluralBatch,
    QvPluralResult,
    QvPluralResultItem,
)
from credit_voting_worker.plural_config import (
    RankingChoice,
    enqueue_plural_batch,
    save_ranking_configuration,
)
from credit_voting_worker.plural_sources import MappingSource, ProjectQuestion
from credit_voting_worker.plural_work import process_next_plural_batch
from credit_voting_worker.work import InvalidInputError


def test_parent_cannot_be_retired_during_ranking_write(engine: Engine) -> None:
    fixture = seed(engine)
    with Session(engine) as writer, writer.begin():
        save_ranking_configuration(
            session=writer,
            conversation_id=fixture.conversation_id,
            expected_revision=0,
            choices=[],
            default_option_id=None,
            enabled=False,
        )
        project_id = writer.scalars(
            select(Conversation.project_id).where(Conversation.id == fixture.conversation_id)
        ).one()
        retire = update(Project).where(Project.id == project_id).values(deleted_at=datetime.now())
        with pytest.raises(OperationalError) as locked, Session(engine) as owner, owner.begin():
            owner.connection().exec_driver_sql("SET LOCAL lock_timeout = '100ms'")
            owner.execute(retire)
        assert isinstance(locked.value.orig, LockNotAvailable)
    with Session(engine) as owner, owner.begin():
        owner.execute(retire)
    with pytest.raises(InvalidInputError), Session(engine) as writer, writer.begin():
        save_ranking_configuration(
            session=writer,
            conversation_id=fixture.conversation_id,
            expected_revision=1,
            choices=[],
            default_option_id=None,
            enabled=True,
        )


def test_database_seals_source_sets_and_rejects_concurrent_duplicates(
    engine: Engine,
) -> None:
    fixture = seed(engine)
    options = [uuid4(), uuid4()]
    with Session(engine) as session, session.begin():
        project_id = session.scalars(
            select(Conversation.project_id).where(Conversation.id == fixture.conversation_id)
        ).one()
        identity = Table(
            "project_survey_question_identity", MetaData(), autoload_with=session.connection()
        )
        questions = [uuid4(), uuid4()]
        session.execute(
            insert(identity), [{"project_id": project_id, "question_id": q} for q in questions]
        )
        for i, option_id in enumerate(options):
            session.execute(
                insert(PrioritizationRankingOption).values(
                    id=option_id, conversation_id=fixture.conversation_id, ranking_rule="qv_cocm_v1"
                )
            )
            session.execute(
                insert(PrioritizationRankingSource),
                [
                    dict(
                        conversation_id=fixture.conversation_id,
                        option_id=option_id,
                        position=position,
                        project_id=project_id,
                        project_question_id=question,
                        semantic_version=1,
                    )
                    for position, question in enumerate(
                        questions if i == 0 else reversed(questions)
                    )
                ],
            )

    start = Barrier(2)

    def write_choice(position: int) -> bool:
        try:
            with Session(engine) as session, session.begin():
                start.wait(timeout=5)
                session.execute(
                    insert(PrioritizationRankingChoice).values(
                        conversation_id=fixture.conversation_id,
                        revision=1,
                        option_id=options[position],
                        position=position,
                        label=f"Choice {position}",
                        source_set_key=str(position) * 64,
                    )
                )
            return True
        except IntegrityError as error:
            assert error.orig.diag.constraint_name == "ranking_choice_sources_unique"
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        accepted = list(pool.map(write_choice, range(2)))
    assert sorted(accepted) == [False, True]
    with (
        pytest.raises(IntegrityError, match="immutable sources"),
        Session(engine) as session,
        session.begin(),
    ):
        session.execute(
            update(PrioritizationRankingSource)
            .where(PrioritizationRankingSource.option_id == options[accepted.index(True)])
            .values(semantic_version=2)
        )


def _mapping(session, *, project_id, user_id):
    def add(model, **values):
        return session.scalars(insert(model).values(**values).returning(model.id)).one()

    config = add(analysis.PolisConversationConfig, preferred_opinion_group_count=2)
    conversation = add(
        Conversation,
        slug_id=uuid4().hex[:8],
        project_id=project_id,
        conversation_type="polis",
        polis_config_id=config,
    )
    content = add(
        ConversationContent, conversation_id=conversation, title="Mapping", body_plain_text=""
    )
    session.execute(
        update(Conversation)
        .where(Conversation.id == conversation)
        .values(current_content_id=content)
    )
    family = add(analysis.AnalysisSpec, analysis_family="opinion_groups")
    spec = add(
        analysis.OpinionGroupSpec,
        analysis_spec_id=family,
        key="test",
        version=1,
        reducer="pca",
        clusterer="kmeans",
        selection_policy="silhouette_size_balance",
        min_clusterable_participants=2,
        min_votes_per_participant=1,
        max_group_count=4,
    )
    inputs = add(
        analysis.AnalysisInputSnapshot,
        conversation_id=conversation,
        data_generation=1,
        input_hash="a" * 64,
        participant_count=1,
        vote_count=1,
        opinion_count=1,
        compression="zstd",
        payload=b"test",
    )
    snapshot = add(
        analysis.AnalysisSnapshot,
        conversation_id=conversation,
        conversation_content_id=content,
        input_snapshot_id=inputs,
        data_generation=1,
        computed_at=datetime.now(),
    )
    view = add(
        analysis.ConversationViewSnapshot,
        conversation_id=conversation,
        conversation_content_id=content,
        opinion_group_spec_id=spec,
        analysis_snapshot_id=snapshot,
        view_reason="analysis_completed",
        is_closed=False,
        opinion_count=1,
        vote_count=1,
        participant_count=1,
        total_opinion_count=1,
        total_vote_count=1,
        total_participant_count=1,
        moderated_opinion_count=0,
        hidden_opinion_count=0,
        activated_at=datetime.now(),
    )
    result = add(
        analysis.AnalysisSnapshotResult,
        conversation_id=conversation,
        analysis_snapshot_id=snapshot,
        opinion_group_spec_id=spec,
        outcome="success",
        # A historical result still has evidence for the preferred count.
        variants_enabled=False,
    )
    candidates = {}
    for n in (2, 3, 4):
        variant = add(analysis.OpinionGroupVariant, opinion_group_spec_id=spec, group_count=n)
        scope = add(
            analysis.OpinionGroupLineageScope,
            conversation_id=conversation,
            opinion_group_variant_id=variant,
        )
        candidate = add(
            analysis.OpinionGroupCandidate,
            snapshot_result_id=result,
            opinion_group_variant_id=variant,
            scope_id=scope,
            outcome="success",
        )
        add(analysis.OpinionGroupCandidateAssessment, candidate_id=candidate, selection_score=n / 4)
        # Older runs could score k=4 highest despite only forming three groups.
        for number in range(min(n, 3)):
            group = add(
                analysis.OpinionGroup,
                candidate_id=candidate,
                scope_id=scope,
                key=str(number),
                external_id=number,
                num_users=1,
            )
            if number == 0:
                add(
                    analysis.OpinionGroupUser,
                    candidate_id=candidate,
                    group_id=group,
                    user_id=user_id,
                )
        candidates[n] = candidate
    return conversation, view, config, candidates


@dataclass(frozen=True)
class RankingClose:
    conversation_id: int
    close_id: int
    snapshot_id: UUID
    generation: int
    project_id: int
    mapping_id: int
    view_id: int
    config_id: int
    candidates: dict[int, int]
    combined: UUID
    survey_only: UUID

    def enqueue(
        self,
        session: Session,
        revision: int = 1,
        mode: AnalysisInputMode = AnalysisInputMode.closing,
        request: UUID | None = None,
    ) -> int:
        return enqueue_plural_batch(
            session=session,
            conversation_id=self.conversation_id,
            expected_revision=revision,
            close_id=self.close_id,
            snapshot_id=self.snapshot_id,
            mode=mode,
            request_id=request or uuid4(),
            mapping_views={self.mapping_id: self.view_id},
        )

    def serve_live(self, session: Session) -> None:
        session.execute(
            update(ConversationAnalysisClose)
            .where(ConversationAnalysisClose.id == self.close_id)
            .values(
                served_input_mode="live",
                selected_input_mode="live",
                served_result_revision=self.generation,
            )
        )


def process(engine: Engine) -> None:
    assert process_next_plural_batch(engine=engine, should_stop=lambda: False, lease_seconds=120)


@pytest.fixture
def ranking(engine: Engine) -> RankingClose:
    fixture = seed(engine)
    cid = fixture.conversation_id
    option, project_only, question, answer = uuid4(), uuid4(), uuid4(), uuid4()
    with Session(engine) as session, session.begin():
        project_id = session.scalars(
            select(Conversation.project_id).where(Conversation.id == cid)
        ).one()
        mapping, view, config, candidates = _mapping(
            session, project_id=project_id, user_id=fixture.user_id
        )
        identity = Table(
            "project_survey_question_identity", MetaData(), autoload_with=session.connection()
        )
        session.execute(insert(identity).values(project_id=project_id, question_id=question))
        session.execute(
            insert(ProjectSurveyRevision).values(
                project_id=project_id,
                revision=1,
                definition={
                    "questions": [
                        {
                            "id": str(question),
                            "prompt": "District",
                            "multiple": False,
                            "required": True,
                            "options": [
                                {"id": str(answer), "label": "North"},
                                {"id": str(uuid4()), "label": "South"},
                            ],
                        }
                    ]
                },
            )
        )
        session.execute(
            insert(ProjectSurveyAnswer).values(
                project_id=project_id,
                user_id=fixture.user_id,
                question_id=question,
                semantic_version=1,
                selected_option_ids=[str(answer)],
            )
        )
        selected = (ProjectQuestion(project_id, question, 1), MappingSource(project_id, mapping))
        assert (
            save_ranking_configuration(
                session=session,
                conversation_id=cid,
                expected_revision=0,
                enabled=True,
                choices=[
                    RankingChoice(option, "Community", selected),
                    RankingChoice(project_only, "Survey only", (selected[0],)),
                ],
                default_option_id=option,
            )
            == 1
        )
    close(engine=engine, conversation_id=cid)
    work = claim(engine)
    snapshot = capture(engine=engine, work=work)
    assert publish(engine=engine, work=work, snapshot=snapshot)
    with Session(engine) as session, session.begin():
        close_id = session.scalars(select(ConversationAnalysisClose.id)).one()

    return RankingClose(
        conversation_id=cid,
        close_id=close_id,
        snapshot_id=snapshot,
        generation=work.generation,
        project_id=project_id,
        mapping_id=mapping,
        view_id=view,
        config_id=config,
        candidates=candidates,
        combined=option,
        survey_only=project_only,
    )


def test_closing_retry_preserves_original_answers_and_pinned_mapping(
    engine: Engine, ranking: RankingClose
) -> None:
    with Session(engine) as session, session.begin():
        request = uuid4()
        # Withdrawal between ballot capture and the first Closing tally must not change its inputs.
        session.execute(
            update(ProjectSurveyAnswer)
            .where(ProjectSurveyAnswer.project_id == ranking.project_id)
            .values(deleted_at=func.clock_timestamp())
        )
        batch_id = ranking.enqueue(session, request=request)
        assert ranking.enqueue(session, request=request) == batch_id
        session.execute(
            update(analysis.PolisConversationConfig)
            .where(analysis.PolisConversationConfig.id == ranking.config_id)
            .values(preferred_opinion_group_count=3)
        )
    # A shutdown releases even a long lease immediately. A subsequent worker
    # whose lease expires while tallying must still keep its calculation slot.
    with pytest.raises(InterruptedError):
        process_next_plural_batch(engine=engine, should_stop=lambda: True, lease_seconds=120)
    checked_competing_claim = False

    def try_competing_worker():
        nonlocal checked_competing_claim
        if not checked_competing_claim:
            checked_competing_claim = True
            assert not process_next_plural_batch(
                engine=engine, should_stop=lambda: False, lease_seconds=120
            )
        return False

    assert process_next_plural_batch(
        engine=engine, should_stop=try_competing_worker, lease_seconds=0
    )
    assert checked_competing_claim
    with Session(engine) as session:
        saved = session.scalars(
            select(QvPluralResult).where(QvPluralResult.option_id == ranking.combined)
        ).one()
        assert saved.source_versions[1]["candidateId"] == ranking.candidates[2]
        assert dict(
            session.execute(
                select(QvPluralResult.option_id, QvPluralResultItem.net_hundredths)
                .join(QvPluralResultItem, QvPluralResultItem.result_id == QvPluralResult.id)
                .where(QvPluralResult.batch_id == batch_id)
            )
            .tuples()
            .all()
        ) == {ranking.survey_only: 300, ranking.combined: 346}


def test_saving_the_group_count_already_chosen_by_auto_does_not_retally(
    engine: Engine, ranking: RankingClose
) -> None:
    preference = update(analysis.PolisConversationConfig).where(
        analysis.PolisConversationConfig.id == ranking.config_id
    )
    with Session(engine) as session, session.begin():
        session.execute(preference.values(preferred_opinion_group_count=None))
        ranking.serve_live(session)
        original = ranking.enqueue(session, mode=AnalysisInputMode.live)
    process(engine)
    with Session(engine) as session, session.begin():
        combined = session.scalars(
            select(QvPluralResult).where(
                QvPluralResult.batch_id == original, QvPluralResult.option_id == ranking.combined
            )
        ).one()
        assert combined.source_versions[1]["candidateId"] == ranking.candidates[3]
        session.execute(
            preference.values(preferred_opinion_group_count=3, facilitator_preference_revision=1)
        )
    process(engine)
    assert not process_next_plural_batch(
        engine=engine, should_stop=lambda: False, lease_seconds=120
    )
    with Session(engine) as session:
        assert (
            session.scalars(
                select(QvPluralBatch.id).where(QvPluralBatch.close_id == ranking.close_id)
            ).one()
            == original
        )


def test_live_preference_refresh_carries_other_rankings_and_waits_for_live_mode(
    engine: Engine, ranking: RankingClose
) -> None:
    with Session(engine) as session, session.begin():
        ranking.serve_live(session)
        first_live_batch = ranking.enqueue(session, mode=AnalysisInputMode.live)
    process(engine)
    with Session(engine) as session, session.begin():
        live = session.scalars(
            select(QvPluralResult).where(
                QvPluralResult.input_mode == AnalysisInputMode.live,
                QvPluralResult.option_id == ranking.combined,
            )
        ).one()
        assert live.source_versions[1]["candidateId"] == ranking.candidates[2]
        # A saved preference for this Mapping refreshes only the current Live
        # publication, even after the Mapping closes. No new ballots are needed.
        session.execute(
            update(Conversation).where(Conversation.id == ranking.mapping_id).values(is_closed=True)
        )
        session.execute(
            update(analysis.PolisConversationConfig)
            .where(analysis.PolisConversationConfig.id == ranking.config_id)
            .values(preferred_opinion_group_count=3, facilitator_preference_revision=1)
        )
    process(engine)
    # Before the new tally runs, the new batch contains just the survey-only
    # option, including its original item scores, source versions and coverage.
    with Session(engine) as session:
        next_batch = session.scalars(
            select(QvPluralBatch.id).where(QvPluralBatch.status == "queued")
        ).one()
        saved_items = select(
            QvPluralResult.option_id,
            QvPluralResult.coverage,
            QvPluralResult.source_versions,
            QvPluralResultItem.item_slug_id,
            QvPluralResultItem.support_hundredths,
            QvPluralResultItem.opposition_hundredths,
            QvPluralResultItem.net_hundredths,
        ).join(QvPluralResultItem, QvPluralResultItem.result_id == QvPluralResult.id)
        previous_item = session.execute(
            saved_items.where(
                QvPluralResult.batch_id == first_live_batch,
                QvPluralResult.option_id == ranking.survey_only,
            )
        ).one()
        assert (
            session.execute(saved_items.where(QvPluralResult.batch_id == next_batch)).one()
            == previous_item
        )
    process(engine)
    with Session(engine) as session, session.begin():
        latest_live = session.scalars(
            select(QvPluralResult).where(
                QvPluralResult.option_id == ranking.combined,
                QvPluralResult.batch_id == next_batch,
            )
        ).one()
        assert latest_live.snapshot_id == ranking.snapshot_id
        assert latest_live.source_versions[1]["candidateId"] == ranking.candidates[3]
        session.execute(
            update(ConversationAnalysisClose)
            .where(ConversationAnalysisClose.id == ranking.close_id)
            .values(served_input_mode="closing", selected_input_mode="closing")
        )
        session.execute(
            update(analysis.PolisConversationConfig)
            .where(analysis.PolisConversationConfig.id == ranking.config_id)
            .values(preferred_opinion_group_count=2, facilitator_preference_revision=2)
        )
    assert not process_next_plural_batch(
        engine=engine, should_stop=lambda: False, lease_seconds=120
    )
    with Session(engine) as session, session.begin():
        ranking.serve_live(session)
    process(engine)
    process(engine)
    with Session(engine) as session, session.begin():
        resumed_live = session.scalars(
            select(QvPluralResult)
            .where(
                QvPluralResult.option_id == ranking.combined,
                QvPluralResult.input_mode == AnalysisInputMode.live,
            )
            .order_by(QvPluralResult.batch_id.desc())
            .limit(1)
        ).one()
        assert resumed_live.snapshot_id == ranking.snapshot_id
        assert resumed_live.source_versions[1]["candidateId"] == ranking.candidates[2]
        assert resumed_live.batch_id != next_batch


def test_live_tally_omits_retired_question_but_keeps_mapping(
    engine: Engine, ranking: RankingClose
) -> None:
    with Session(engine) as session, session.begin():
        ranking.serve_live(session)
        # A retired question is omitted, not reinterpreted from newer answers.
        # A later usable source must still be resolved for the same option.
        session.execute(
            insert(ProjectSurveyRevision).values(
                project_id=ranking.project_id,
                revision=2,
                definition=None,
            )
        )
        refreshed = ranking.enqueue(session, mode=AnalysisInputMode.live)
    process(engine)
    with Session(engine) as session, session.begin():
        refreshed_results = {
            row.option_id: row
            for row in session.scalars(
                select(QvPluralResult).where(QvPluralResult.batch_id == refreshed)
            )
        }
        omitted = {"kind": "omitted", "position": 0}
        assert refreshed_results[ranking.combined].source_versions == [
            omitted,
            {
                "kind": "mapping",
                "conversationId": ranking.mapping_id,
                "viewId": ranking.view_id,
                "candidateId": ranking.candidates[2],
            },
        ]
        assert refreshed_results[ranking.survey_only].source_versions == [omitted]
        assert refreshed_results[ranking.survey_only].coverage == {
            "by_source": ["undisclosed"],
            "combined": "undisclosed",
            "counts": None,
        }
        assert session.get_one(QvPluralBatch, refreshed).status == "ready"
        assert sorted(
            session.scalars(
                select(QvPluralResultItem.net_hundredths).where(
                    QvPluralResultItem.result_id.in_([r.id for r in refreshed_results.values()])
                )
            )
        ) == [300, 300]


def test_config_edits_fence_stale_work_and_reuse_closing_results(
    engine: Engine, ranking: RankingClose
) -> None:
    cid, option, late = ranking.conversation_id, ranking.combined, uuid4()
    with Session(engine) as session, session.begin():
        ranking.enqueue(session)
    process(engine)
    with Session(engine) as session, session.begin():
        session.execute(
            update(analysis.PolisConversationConfig)
            .where(analysis.PolisConversationConfig.id == ranking.config_id)
            .values(preferred_opinion_group_count=3)
        )
        save_ranking_configuration(
            session=session,
            conversation_id=cid,
            expected_revision=1,
            enabled=True,
            choices=[
                RankingChoice(option, "Original"),
                RankingChoice(
                    late, "Mapping only", (MappingSource(ranking.project_id, ranking.mapping_id),)
                ),
            ],
            default_option_id=late,
        )
        ranking.enqueue(session, 2)
    process(engine)
    with Session(engine) as session, session.begin():
        rows = session.scalars(
            select(QvPluralResult).where(QvPluralResult.input_mode == AnalysisInputMode.closing)
        ).all()
        assert {r.option_id for r in rows} == {option, late, ranking.survey_only}
        assert {
            r.option_id: v["candidateId"]
            for r in rows
            for v in r.source_versions
            if v["kind"] == "mapping"
        } == {option: ranking.candidates[2], late: ranking.candidates[2]}
        ranking.serve_live(session)
        pending = ranking.enqueue(session, 2, mode=AnalysisInputMode.live)
    changed = False

    retained = [RankingChoice(option, "Original"), RankingChoice(late, "Mapping only")]

    def disable_while_calculating():
        nonlocal changed
        if not changed:
            with Session(engine) as editor, editor.begin():
                save_ranking_configuration(
                    session=editor,
                    conversation_id=cid,
                    expected_revision=2,
                    choices=retained,
                    default_option_id=late,
                    enabled=False,
                )
            changed = True
        return False

    assert process_next_plural_batch(
        engine=engine, should_stop=disable_while_calculating, lease_seconds=120
    )
    with Session(engine) as session, session.begin():
        assert changed
        config = session.get_one(PrioritizationRankingConfig, (cid, 3))
        assert not config.enabled and config.default_option_id == late
        assert session.get_one(QvPluralBatch, pending).status == "superseded"
        assert (
            session.scalar(select(QvPluralResult.id).where(QvPluralResult.batch_id == pending))
            is None
        )
        with pytest.raises(InvalidInputError, match="changed"):
            save_ranking_configuration(
                session=session,
                conversation_id=cid,
                expected_revision=2,
                choices=[],
                default_option_id=None,
                enabled=True,
            )
        with pytest.raises(InvalidInputError, match="no longer current"):
            ranking.enqueue(session, 3)
        save_ranking_configuration(
            session=session,
            conversation_id=cid,
            expected_revision=3,
            choices=retained,
            default_option_id=late,
            enabled=True,
        )
        resumed = ranking.enqueue(session, 4)
    process(engine)
    with Session(engine) as session:
        assert session.get_one(QvPluralBatch, resumed).status == "ready"
        # Re-enabling a frozen Closing capture reuses the saved aggregate.
        assert (
            session.scalar(select(QvPluralResult.id).where(QvPluralResult.batch_id == resumed))
            is None
        )


def test_live_tally_retries_if_mapping_is_removed_before_publication(
    engine: Engine, ranking: RankingClose
) -> None:
    with Session(engine) as session, session.begin():
        ranking.serve_live(session)
        changed_source = ranking.enqueue(session, mode=AnalysisInputMode.live)
    removed = False

    def remove_mapping_during_tally():
        nonlocal removed
        if not removed:
            with Session(engine) as editor, editor.begin():
                editor.execute(
                    update(Conversation)
                    .where(Conversation.id == ranking.mapping_id)
                    .values(deleted_at=datetime.now(), current_content_id=None)
                )
            removed = True
        return False

    assert process_next_plural_batch(
        engine=engine, should_stop=remove_mapping_during_tally, lease_seconds=120
    )
    with Session(engine) as session:
        assert session.get_one(QvPluralBatch, changed_source).status == "queued"
        assert (
            session.scalar(
                select(QvPluralResult.id).where(QvPluralResult.batch_id == changed_source)
            )
            is None
        )
    process(engine)
    with Session(engine) as session:
        results = session.scalars(
            select(QvPluralResult).where(QvPluralResult.batch_id == changed_source)
        ).all()
        versions = {r.option_id: r.source_versions for r in results}
        assert session.get_one(QvPluralBatch, changed_source).status == "ready"
        assert [v["kind"] for v in versions[ranking.combined]] == ["project_question", "omitted"]
        assert versions[ranking.survey_only] == versions[ranking.combined][:1]
