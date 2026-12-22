import json
from contextlib import closing
from datetime import datetime
from uuid import uuid4

import pyarrow as pa
import pytest
from sqlalchemy import insert
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, ServedFrame, checkpoint_votes
from export_worker.tables import Capture


@pytest.mark.parametrize("current_revision, linked", [(1, True), (2, True), (2, False)])
@pytest.mark.parametrize("schema_version", [1, 2])
def test_counted_revision_controls_both_votes_and_new_roster_members(
    tmp_path, current_revision, linked, schema_version, postgres_db
):
    source = postgres_db
    models = [
        m.AnalysisSnapshotOpinion,
        m.AnalysisInputSnapshot,
        m.AnalysisExportVoteSource,
        m.ConversationParticipant,
        m.Vote,
        m.VoteContent,
        m.User,
    ]
    m.Base.metadata.create_all(source, tables=[model.__table__ for model in models])
    user_id = uuid4()
    participant_id = uuid4()
    now = datetime(2026, 1, 1)
    with source.begin() as conn:
        matrix = {
            "schema_version": schema_version,
            "votes": [{"participant_index": 0, "opinion_index": 0, "vote": 1}],
        }
        conn.execute(
            insert(m.AnalysisInputSnapshot).values(
                id=1,
                conversation_id=1,
                data_generation=1,
                input_hash="x",
                opinion_count=1,
                participant_count=1,
                vote_count=1,
                compression="zstd",
                payload=pa.compress(json.dumps(matrix).encode(), codec="zstd").to_pybytes(),
                created_at=now,
            )
        )
        conn.execute(
            insert(m.AnalysisExportVoteSource).values(
                input_snapshot_id=1, participant_index=0, opinion_index=0, revision_id=1
            )
        )
        conn.execute(
            insert(m.ConversationParticipant).values(
                id=participant_id,
                user_id=user_id if linked else None,
                conversation_id=1,
                created_at=now,
            )
        )
        conn.execute(
            insert(m.User).values(
                id=user_id,
                username="member",
                polis_participant_id=1,
                created_at=now,
                updated_at=now,
            )
        )
        conn.execute(
            insert(m.Vote).values(
                id=1,
                author_id=user_id,
                participant_id=participant_id,
                opinion_id=1,
                current_content_id=current_revision,
                created_at=now,
                updated_at=now,
            )
        )
        for revision in (1, 2):
            conn.execute(
                insert(m.VoteContent).values(
                    id=revision,
                    vote_id=1,
                    opinion_content_id=10,
                    vote="agree" if revision == 1 else "disagree",
                    created_at=now,
                )
            )
        # Analysis counts the effective vote even when the statement has since been edited.
        conn.execute(
            insert(m.AnalysisSnapshotOpinion).values(
                id=1,
                analysis_snapshot_id=1,
                opinion_id=1,
                opinion_content_id=11,
                local_opinion_index=0,
                created_at=now,
            )
        )
    frame = ServedFrame(
        conversation_id=1,
        analysis_snapshot_id=1,
        survey_aggregate_snapshot_id=None,
        result_id=1,
        input_mode=m.AnalysisInputMode.live,
        outcome=m.AnalysisResultOutcomeEnum.success,
        total_participant_count=1,
        total_vote_count=1,
        total_statement_count=1,
        moderated_statement_count=0,
        participant_count=1,
        vote_count=1,
        computed_at=now,
        input_id=1,
        ai_labeling_enabled=False,
    )
    with closing(Capture(tmp_path)) as spool, Session(source) as session:
        spool.include("participants")
        roster = Roster(out=spool, owner=True)
        roster.load(session, frame=frame)
        checkpoint_votes(session, out=spool, frame=frame, statement_ids={1: 0})
    assert [row["username"] for row in spool.rows("participants")] == ["member" if linked else None]
    [vote] = spool.rows("effective-votes")
    assert vote["participant_id"] == 0
    assert vote["choice"] == "agree"
    assert (vote["recorded_at"] is not None) == linked
