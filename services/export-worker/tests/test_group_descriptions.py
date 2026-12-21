from contextlib import closing
from datetime import datetime
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, ServedFrame, group_results
from export_worker.tables import Capture


@pytest.mark.parametrize("ai_labeling_enabled", [True, False])
def test_group_results_respect_visible_variants_and_ai_label_setting(
    postgres_db, tmp_path, ai_labeling_enabled
):
    models = [
        m.AnalysisSnapshotOpinion,
        m.Opinion,
        m.OpinionGroup,
        m.OpinionGroupCandidate,
        m.OpinionGroupCandidateAssessment,
        m.OpinionGroupCandidateOpinionMetrics,
        m.OpinionGroupDescription,
        m.OpinionGroupLineage,
        m.OpinionGroupOpinionStats,
        m.OpinionGroupVariant,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime(2026, 1, 1)
    with Session(postgres_db) as session, session.begin():
        session.add_all(
            [
                m.Opinion(
                    id=1,
                    conversation_id=1,
                    author_id=uuid4(),
                    slug_id="question",
                    created_at=now,
                    updated_at=now,
                    last_reacted_at=now,
                ),
                m.AnalysisSnapshotOpinion(
                    id=1,
                    analysis_snapshot_id=1,
                    opinion_id=1,
                    local_opinion_index=0,
                    num_disagrees=8,
                    created_at=now,
                ),
            ]
        )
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
        for count, score, description_ids in [
            (2, 0.9, [1, 2]),
            (3, 0.6, [1, None, 2]),
            # A historical score alone cannot make an incomplete variant exportable.
            (4, 0.8, [1, 2, None]),
        ]:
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
                    m.OpinionGroupCandidateOpinionMetrics(
                        candidate_id=count,
                        analysis_snapshot_opinion_id=1,
                        group_aware_consensus_disagree=0.8,
                        created_at=now,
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
        for group in session.scalars(select(m.OpinionGroup).where(m.OpinionGroup.external_id == 0)):
            session.add(
                m.OpinionGroupOpinionStats(
                    group_id=group.id,
                    analysis_snapshot_opinion_id=1,
                    num_disagrees=8,
                    representative_agreement_type=m.VoteEnumSimple.disagree,
                    representative_probability_agreement=0.8,
                    representative_number_agreement=8,
                    raw_repness={},
                    created_at=now,
                )
            )
    frame = ServedFrame(
        conversation_id=1,
        analysis_snapshot_id=1,
        survey_aggregate_snapshot_id=None,
        result_id=1,
        outcome=m.AnalysisResultOutcomeEnum.success,
        total_participant_count=20,
        total_vote_count=20,
        total_statement_count=1,
        moderated_statement_count=0,
        participant_count=20,
        vote_count=20,
        input_id=1,
        computed_at=now,
        input_mode=m.AnalysisInputMode.live,
        ai_labeling_enabled=ai_labeling_enabled,
    )
    with closing(Capture(tmp_path)) as spool, Session(postgres_db) as session:
        spool.include("groups")
        spool.include("variants")
        spool.include("variant-statement-scores")
        spool.include("group-statement-counts")
        group_results(
            session,
            out=spool,
            roster=Roster(out=spool, owner=False),
            frame=frame,
            preference=4,
            statement_ids={1: 0},
        )
    expected = {
        ("k2", 0): ("Shared priorities", "The original AI summary."),
        ("k2", 1): ("Different priorities", "The other AI summary."),
    }
    if not ai_labeling_enabled:
        expected = dict.fromkeys(expected, (None, None))
    expected.update({("k3", group): (None, None) for group in range(3)})
    assert {
        (row["variant_id"], row["group_id"]): (row["ai_label"], row["ai_summary"])
        for row in spool.rows("groups")
    } == expected
    visible_variants = {"k2", "k3"}
    assert {row["variant_id"] for row in spool.rows("variants")} == visible_variants
    assert {
        (row["variant_id"], row["group_id"], row["statement_id"]): (
            row["representative_stance"],
            row["representative_probability"],
        )
        for row in spool.rows("group-statement-counts")
    } == {(variant, 0, 0): ("disagree", 0.8) for variant in visible_variants}
    assert {
        (row["variant_id"], row["statement_id"]): row["rejected"]
        for row in spool.rows("variant-statement-scores")
    } == {(variant, 0): True for variant in visible_variants}
