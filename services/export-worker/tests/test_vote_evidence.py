import hashlib
from contextlib import closing
from datetime import datetime
from uuid import uuid4

import pytest
from sqlalchemy import insert
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, ServedFrame, verified_votes
from export_worker.tables import Capture


@pytest.mark.parametrize("current_revision, included", [(1, True), (2, False)])
def test_counted_revision_controls_both_votes_and_new_roster_members(
    tmp_path, current_revision, included, postgres_db
):
    source = postgres_db
    models = [m.AnalysisSnapshotOpinion, m.Vote, m.VoteContent, m.User]
    m.Base.metadata.create_all(source, tables=[model.__table__ for model in models])
    user_id = uuid4()
    now = datetime(2026, 1, 1)
    with source.begin() as conn:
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
                opinion_id=1,
                current_content_id=current_revision,
                created_at=now,
                updated_at=now,
            )
        )
        for revision in (1, 2):
            conn.execute(
                insert(m.VoteContent).values(
                    id=revision, vote_id=1, opinion_content_id=10, vote="agree", created_at=now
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
        analysis_snapshot_id=1,
        survey_aggregate_snapshot_id=None,
        result_id=1,
        variants_enabled=False,
        outcome=m.AnalysisResultOutcomeEnum.success,
        participant_count=1,
        vote_count=1,
        computed_at=now,
        vote_revision_digest=hashlib.sha256((1).to_bytes(4, "big")).hexdigest(),
    )
    with closing(Capture(tmp_path)) as spool, Session(source) as session:
        spool.include("participants")
        roster = Roster(out=spool, owner=True)
        verified_votes(session, out=spool, roster=roster, frame=frame, statement_ids={1: 0})
        assert ("effective-votes" in spool.resources) == included
        assert list(roster.ids) == ([user_id] if included else [])
    assert (tmp_path / "effective-votes").exists() == included
    assert [row["username"] for row in spool.rows("participants")] == (
        ["member"] if included else []
    )
    if included:
        assert [row["participant_id"] for row in spool.rows("effective-votes")] == [0]
