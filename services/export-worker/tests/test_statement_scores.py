from contextlib import closing
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import insert
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import ServedFrame, variant_statement_scores
from export_worker.tables import Capture


def test_export_ranks_use_participation_and_flags_use_raw_scores(postgres_db, tmp_path):
    models = [m.Opinion, m.AnalysisSnapshotOpinion, m.OpinionGroupCandidateOpinionMetrics]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime(2026, 1, 1)
    author = uuid4()
    # Put the raw maximum beyond the display query's 3,000-row cap.
    outlier_id = 3001
    ids = range(1, outlier_id + 1)
    # A snapshot-opinion FK alone does not enforce that its opinion belongs to this conversation.
    foreign_id = outlier_id + 1
    seeded_ids = range(1, foreign_id + 1)
    with postgres_db.begin() as conn:
        conn.execute(
            insert(m.Opinion),
            [
                {
                    "id": sid,
                    "slug_id": str(sid),
                    "author_id": author,
                    "conversation_id": 2 if sid == foreign_id else 1,
                    "created_at": now + timedelta(seconds=1) if sid == 2 else now,
                    "updated_at": now,
                    "last_reacted_at": now,
                }
                for sid in seeded_ids
            ],
        )
        conn.execute(
            insert(m.AnalysisSnapshotOpinion),
            [
                {
                    "id": sid,
                    "analysis_snapshot_id": 1,
                    "opinion_id": sid,
                    "local_opinion_index": sid - 1,
                    "num_passes": 30 if sid == outlier_id else 100,
                    "created_at": now,
                }
                for sid in seeded_ids
            ],
        )
        conn.execute(
            insert(m.OpinionGroupCandidateOpinionMetrics),
            [
                {
                    "candidate_id": 2,
                    "analysis_snapshot_opinion_id": sid,
                    "group_aware_consensus_agree": 0.9 if sid == outlier_id else 0.59,
                    "group_aware_consensus_disagree": 0.6 if sid == 1 else None,
                    "divisiveness": {2: 1.2, outlier_id: 2.0, foreign_id: 10.0}.get(sid, 1.0),
                    "created_at": now,
                }
                for sid in seeded_ids
            ],
        )
        conn.execute(
            insert(m.OpinionGroupCandidateOpinionMetrics),
            [
                {
                    "candidate_id": candidate,
                    "analysis_snapshot_opinion_id": sid,
                    "group_aware_consensus_agree": agreement,
                    "divisiveness": divisiveness,
                    "created_at": now,
                }
                for candidate, sid, agreement, divisiveness in (
                    (3, 1, None, 0.0),
                    (3, 2, 0.7, None),
                    (3, 3, None, None),
                    (4, 1, None, 0.0),
                )
            ],
        )

    frame = ServedFrame(
        conversation_id=1,
        analysis_snapshot_id=1,
        survey_aggregate_snapshot_id=None,
        result_id=1,
        outcome=m.AnalysisResultOutcomeEnum.success,
        total_participant_count=1200,
        total_vote_count=300030,
        total_statement_count=301,
        moderated_statement_count=0,
        participant_count=1000,
        vote_count=300030,
        input_id=1,
        computed_at=now,
        input_mode=m.AnalysisInputMode.live,
        ai_labeling_enabled=False,
    )
    with closing(Capture(tmp_path)) as spool, Session(postgres_db) as session:
        spool.include("variant-statement-scores")
        variant_statement_scores(
            session,
            out=spool,
            frame=frame,
            variant_ids={2: "k2", 3: "k3"},
            default_id=3,
        )
    default, partial, *scores = spool.rows("variant-statement-scores")
    assert default["variant_id"] == "k3"
    assert default["divisiveness_score"] == 0
    assert default["divisiveness_rank"] == 1
    assert default["divisive"] is False
    assert default["agreement_rank"] is None
    assert default["approved"] is None
    assert partial["variant_id"] == "k3"
    assert partial["divisiveness_rank"] is None
    assert partial["divisive"] is None
    assert len(scores) == len(ids)
    assert {row["variant_id"] for row in scores} == {"k2"}
    assert scores[0]["divisive"] is False
    assert scores[1]["divisive"] is True  # Exactly 60%.
    assert scores[0]["rejected"] is True
    assert scores[0]["approved"] is False
    assert scores[-1]["approved"] is True
    assert scores[-1]["divisive"] is True
    assert scores[-1]["divisiveness_rank"] == 3001
    assert scores[-1]["agreement_rank"] > scores[0]["agreement_rank"]
    assert scores[1]["agreement_rank"] == 1  # Newest among statements with equal weighted scores.
    assert scores[-2]["agreement_rank"] == 2  # Same timestamp; higher opinion ID wins.
