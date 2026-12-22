from datetime import datetime
from uuid import uuid4

from sqlalchemy import insert, update
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import served_frame
from export_worker.jobs import Job, latest_export_view


def test_export_tracks_published_result_across_close_switch_and_reopen(postgres_db):
    models = (
        m.Conversation,
        m.PolisConversationConfig,
        m.AnalysisInputSnapshot,
        m.AnalysisSnapshot,
        m.AnalysisSnapshotResult,
        m.AnalysisSpec,
        m.OpinionGroupSpec,
        m.ConversationViewSnapshot,
        m.ConversationAnalysisClose,
        m.PolisAnalysisClose,
        m.PolisAnalysisCloseGeneration,
    )
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now, epoch = datetime(2026, 1, 1), uuid4()
    with Session(postgres_db) as session, session.begin():
        session.execute(
            insert(m.Conversation).values(
                id=1,
                project_id=1,
                slug_id="activity",
                current_content_id=1,
                conversation_type="polis",
                participation_mode="guest",
                vote_buffer_epoch=epoch,
                language_settings_source="project_inherited",
                created_at=now,
                updated_at=now,
                last_reacted_at=now,
            )
        )
        session.execute(
            insert(m.AnalysisSpec).values(id=1, analysis_family="opinion_groups", created_at=now)
        )
        session.execute(
            insert(m.OpinionGroupSpec).values(
                id=1,
                analysis_spec_id=1,
                key="groups",
                version=1,
                reducer="pca",
                clusterer="kmeans",
                selection_policy="silhouette_size_balance",
                min_clusterable_participants=2,
                min_votes_per_participant=1,
                max_group_count=6,
                created_at=now,
            )
        )
        for revision in (1, 2, 3):
            session.execute(
                insert(m.AnalysisInputSnapshot).values(
                    id=revision,
                    conversation_id=1,
                    data_generation=revision,
                    input_hash=str(revision),
                    opinion_count=0,
                    participant_count=0,
                    vote_count=0,
                    compression="zstd",
                    payload=b"",
                    created_at=now,
                )
            )
            session.execute(
                insert(m.AnalysisSnapshot).values(
                    id=revision,
                    conversation_id=1,
                    input_snapshot_id=revision,
                    data_generation=revision,
                    created_at=now,
                    computed_at=now,
                    export_inputs_captured=True,
                )
            )
            session.execute(
                insert(m.AnalysisSnapshotResult).values(
                    conversation_id=1,
                    analysis_snapshot_id=revision,
                    opinion_group_spec_id=1,
                    outcome="success",
                    created_at=now,
                )
            )
            session.execute(
                insert(m.ConversationViewSnapshot).values(
                    id=revision,
                    conversation_id=1,
                    analysis_snapshot_id=revision,
                    opinion_group_spec_id=1,
                    close_replacement_generation=2 if revision == 2 else None,
                    export_activity_metadata={"votingPresentation": "list"},
                    survey_aggregate_snapshot_id=10 if revision == 1 else None,
                    view_reason="analysis_completed",
                    is_closed=revision == 2,
                    opinion_count=0,
                    vote_count=0,
                    participant_count=0,
                    total_opinion_count=2,
                    total_vote_count=revision + 1,
                    total_participant_count=revision,
                    moderated_opinion_count=1,
                    hidden_opinion_count=1,
                    activated_at=None if revision == 2 else now,
                    created_at=now,
                )
            )

        def pin() -> Job:
            conversation = session.get(m.Conversation, 1)
            assert conversation is not None
            selected = latest_export_view(session, conversation=conversation)
            assert selected is not None
            view_id, mode = selected
            return Job(
                generation_id=1,
                request_id=1,
                artifact_id=1,
                conversation_id=1,
                requester=uuid4(),
                slug="export",
                token=uuid4(),
                format=m.ActivityExportFormat.xlsx,
                owner=True,
                include_votes=False,
                attempt=1,
                snapshot_id=view_id,
                disclosure_revision=0,
                input_mode=mode,
            )

        def result(job: Job):
            frame = served_frame(session, job=job)
            assert frame.total_participant_count == job.snapshot_id
            assert frame.total_vote_count == job.snapshot_id + 1
            assert frame.total_statement_count == frame.moderated_statement_count == 2
            return frame.analysis_snapshot_id, frame.input_mode, frame.survey_aggregate_snapshot_id

        assert result(pin()) == (3, "live", None)
        session.execute(
            update(m.Conversation).values(
                is_closed=True,
                closing_target_revision=1,
                closed_finalized_at=now,
            )
        )
        session.execute(
            insert(m.ConversationAnalysisClose).values(
                id=1,
                conversation_id=1,
                close_epoch=epoch,
                source_revision=1,
                finalized_at=now,
                selected_input_mode="closing",
                served_input_mode="closing",
                requested_result_revision=2,
            )
        )
        # A close without a bound Polis publication still serves the active Live view.
        assert result(pin()) == (3, "live", None)
        session.execute(
            insert(m.PolisAnalysisClose).values(
                close_id=1,
                conversation_id=1,
                opinion_group_spec_id=1,
                original_view_snapshot_id=1,
            )
        )
        session.execute(
            insert(m.PolisAnalysisCloseGeneration).values(
                conversation_id=1,
                close_id=1,
                data_generation=2,
            )
        )
        original = pin()
        assert result(original) == (1, "closing", 10)
        session.execute(update(m.PolisAnalysisCloseGeneration).values(published_at=now))
        session.execute(
            update(m.ConversationAnalysisClose).values(
                served_result_revision=2,
                selected_input_mode="live",
                requested_result_revision=3,
            )
        )
        replacement = pin()
        assert result(replacement) == (2, "closing", 10)
        session.execute(
            update(m.ConversationAnalysisClose).values(
                served_input_mode="live",
                served_result_revision=1,
            )
        )
        assert result(pin()) == (1, "live", 10)
        session.execute(update(m.Conversation).values(is_closed=False))
        assert result(pin()) == (3, "live", None)
        assert result(original) == (1, "closing", 10)
        assert result(replacement) == (2, "closing", 10)
