from contextlib import closing
from datetime import datetime

import pytest
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, ServedFrame, group_results
from export_worker.tables import Capture


@pytest.mark.parametrize(
    ("ai_labeling_enabled", "variants_enabled"), [(True, True), (False, True), (True, False)]
)
def test_group_descriptions_are_complete_per_visible_variant(
    postgres_db, tmp_path, ai_labeling_enabled, variants_enabled
):
    models = [
        m.OpinionGroup,
        m.OpinionGroupCandidate,
        m.OpinionGroupCandidateAssessment,
        m.OpinionGroupDescription,
        m.OpinionGroupLineage,
        m.OpinionGroupOpinionStats,
        m.OpinionGroupVariant,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime(2026, 1, 1)
    with Session(postgres_db) as session, session.begin():
        for description_id, label, summary in (
            (1, "Shared priorities", "The original AI summary."),
            (2, "Different priorities", "The other AI summary."),
            (3, "Admin label", "The administrator's summary."),
        ):
            session.add(
                m.OpinionGroupDescription(
                    id=description_id, locale="en", label=label, summary=summary, created_at=now
                )
            )
        for count, score, description_ids in [(2, 0.9, [1, 2]), (3, 0.6, [1, None, 2])]:
            session.add_all(
                [
                    m.OpinionGroupVariant(
                        id=count, opinion_group_spec_id=1, group_count=count, created_at=now
                    ),
                    m.OpinionGroupCandidate(
                        id=count,
                        snapshot_result_id=1,
                        opinion_group_variant_id=count,
                        scope_id=count,
                        outcome="success",
                        created_at=now,
                    ),
                    m.OpinionGroupCandidateAssessment(
                        candidate_id=count, selection_score=score, created_at=now
                    ),
                ]
            )
            for number, description_id in enumerate(description_ids):
                lineage = m.OpinionGroupLineage(
                    scope_id=count,
                    system_description_id=description_id,
                    admin_description_id=3,
                    created_at=now,
                )
                session.add(lineage)
                session.flush()
                session.add(
                    m.OpinionGroup(
                        candidate_id=count,
                        scope_id=count,
                        lineage_id=lineage.id,
                        key=str(number),
                        external_id=number,
                        num_users=10,
                        created_at=now,
                    )
                )
    frame = ServedFrame(
        analysis_snapshot_id=1,
        survey_aggregate_snapshot_id=None,
        result_id=1,
        variants_enabled=variants_enabled,
        outcome=m.AnalysisResultOutcomeEnum.success,
        participant_count=20,
        vote_count=20,
        input_id=1,
        computed_at=now,
        ai_labeling_enabled=ai_labeling_enabled,
    )
    with closing(Capture(tmp_path)) as spool, Session(postgres_db) as session:
        spool.include("groups")
        spool.include("variants")
        group_results(
            session,
            out=spool,
            roster=Roster(out=spool, owner=False),
            frame=frame,
            preference=None,
            statement_ids={},
        )
    expected = {
        ("k2", 0): ("Shared priorities", "The original AI summary."),
        ("k2", 1): ("Different priorities", "The other AI summary."),
    }
    if not ai_labeling_enabled:
        expected = dict.fromkeys(expected, (None, None))
    if variants_enabled:
        expected.update({("k3", group): (None, None) for group in range(3)})
    assert {
        (row["variant_id"], row["group_id"]): (row["ai_label"], row["ai_summary"])
        for row in spool.rows("groups")
    } == expected
