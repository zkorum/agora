from contextlib import closing
from datetime import datetime
from uuid import uuid4

import pytest
from sqlalchemy import insert, update
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import (
    Roster,
    ServedFrame,
    capture_individual_answers,
    capture_project_write_ins,
    capture_survey_aggregates,
)
from export_worker.tables import Capture


def test_frozen_answers_only_disclose_counted_nonwithdrawn_people(postgres_db, tmp_path):
    models = [
        m.SurveyExportAnswer,
        m.SurveyAnswerOption,
        m.SurveyResponse,
        m.SurveyQuestion,
        m.SurveyQuestionOption,
        m.SurveyQuestionContent,
        m.SurveyQuestionOptionContent,
    ]
    m.Base.metadata.create_all(
        postgres_db, tables=[m.Base.metadata.tables[t.__tablename__] for t in models]
    )
    now = datetime.now()
    counted, survey_only, withdrawn = uuid4(), uuid4(), uuid4()
    with postgres_db.begin() as conn:
        conn.execute(
            insert(m.SurveyQuestion).values(
                id=1,
                slug_id="question",
                survey_config_id=1,
                conversation_id=1,
                question_type="choice",
                choice_display="auto",
                is_required=False,
                current_content_id=2,
                display_order=1,
                created_at=now,
                updated_at=now,
            )
        )
        conn.execute(
            insert(m.SurveyQuestionOption).values(
                id=1,
                survey_question_id=1,
                slug_id="option01",
                allows_text=True,
                current_content_id=2,
                display_order=0,
                created_at=now,
                updated_at=now,
            )
        )
        for revision in (1, 2):
            conn.execute(
                insert(m.SurveyQuestionOptionContent).values(
                    id=revision,
                    survey_question_option_id=1,
                    option_text=f"Answer v{revision}",
                    created_at=now,
                )
            )
            conn.execute(
                insert(m.SurveyQuestionContent).values(
                    id=revision,
                    survey_question_id=1,
                    question_text=f"Question v{revision}",
                    constraints={},
                    created_at=now,
                )
            )
        for index, person in enumerate((counted, survey_only, withdrawn), start=1):
            version = uuid4()
            conn.execute(
                insert(m.SurveyAnswerOption).values(
                    id=index,
                    survey_answer_id=index,
                    survey_question_id=1,
                    survey_question_option_id=1,
                    write_in="Private",
                    write_in_version=version,
                )
            )
            conn.execute(
                insert(m.SurveyResponse).values(
                    id=index,
                    conversation_id=1,
                    participant_id=person,
                    withdrawn_at=now if person == withdrawn else None,
                    created_at=now,
                    updated_at=now,
                )
            )
            for snapshot in (1, 2):
                conn.execute(
                    insert(m.SurveyExportAnswer).values(
                        snapshot_id=snapshot, response_id=index, completed=True
                    )
                )
                conn.execute(
                    insert(m.SurveyExportAnswer).values(
                        snapshot_id=snapshot,
                        question_content_id=snapshot,
                        response_id=index,
                        answer_id=index,
                        option_content_id=snapshot,
                        option_selection_id=index,
                        write_in_version=version,
                        completed=True,
                    )
                )
    with closing(Capture(tmp_path)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        roster = Roster(out=out, owner=True)
        roster.ids.update({counted: 4, withdrawn: 7})
        capture_individual_answers(session, out=out, roster=roster, snapshot_id=1)
    [answer] = out.rows("survey-answers")
    assert answer["write_in"] == "Private"
    assert (answer["participant_id"], answer["question"], answer["answer"]) == (
        4,
        "Question v1",
        "Answer v1",
    )
    with postgres_db.begin() as conn:
        conn.execute(
            update(m.SurveyExportAnswer)
            .where(m.SurveyExportAnswer.answer_id == 1)
            .values(response_id=None, answer_id=None, option_selection_id=None)
        )
    cleared = tmp_path / "cleared"
    cleared.mkdir()
    with closing(Capture(cleared)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        capture_individual_answers(session, out=out, roster=roster, snapshot_id=1)
    [completion] = out.rows("survey-answers")
    assert completion["participant_id"] == 4 and completion["completion_recorded"]
    assert completion["question"] is None and completion["answer"] is None


def test_project_write_in_requires_the_counted_version_and_current_permission(
    postgres_db, tmp_path
):
    models = [
        m.SurveyExportAnswer,
        m.ProjectSurveyAnswer,
        m.SurveyAggregateSnapshot,
        m.SurveyChoiceCaptureSource,
        m.SurveyAggregateQuestion,
        m.SurveyAggregateOption,
        m.Conversation,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime.now()
    user, question, choice, version = (uuid4() for _ in range(4))
    with Session(postgres_db) as session, session.begin():
        session.add_all(
            [
                m.Conversation(
                    id=1,
                    project_id=1,
                    slug_id="activity",
                    conversation_type="polis",
                    participation_mode="guest",
                    language_settings_source="project_inherited",
                    created_at=now,
                    updated_at=now,
                    last_reacted_at=now,
                ),
                m.SurveyAggregateSnapshot(
                    id=1,
                    conversation_id=1,
                    analysis_snapshot_id=1,
                    survey_choice_capture_id=1,
                    suppression_threshold=5,
                    export_answers_captured=True,
                    created_at=now,
                ),
                m.SurveyChoiceCaptureSource(
                    id=1, capture_id=1, project_id=1, project_survey_revision=1
                ),
                m.SurveyAggregateQuestion(
                    id=1,
                    capture_id=1,
                    source_id=1,
                    project_question_id=question,
                    question_order=0,
                    question_type="choice",
                    question_text="How?",
                    is_required=False,
                    question_semantic_version=1,
                    created_at=now,
                ),
                m.SurveyAggregateOption(
                    id=1,
                    survey_aggregate_question_id=1,
                    project_option_id=choice,
                    option_order=0,
                    option_text="Other",
                    created_at=now,
                ),
                m.ProjectSurveyAnswer(
                    project_id=1,
                    user_id=user,
                    question_id=question,
                    semantic_version=1,
                    selected_option_ids=[str(choice)],
                    option_text_values={str(choice): "Train"},
                    write_in_version=version,
                ),
                m.SurveyExportAnswer(snapshot_id=1, completed=True, write_in_version=version),
            ]
        )
    with closing(Capture(tmp_path)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        roster = Roster(out=out, owner=True)
        roster.ids[user] = 3
        enabled = {(question, choice)}
        capture_project_write_ins(session, out=out, roster=roster, snapshot_id=1, enabled=set())
        capture_project_write_ins(session, out=out, roster=roster, snapshot_id=1, enabled=enabled)
        session.execute(update(m.ProjectSurveyAnswer).values(write_in_version=uuid4()))
        capture_project_write_ins(session, out=out, roster=roster, snapshot_id=1, enabled=enabled)
    [answer] = out.rows("survey-answers")
    assert (answer["participant_id"], answer["answer"], answer["write_in"]) == (3, "Other", "Train")


@pytest.mark.parametrize(
    "scenario",
    ["reordered", "different", "missing", "extra_group", "replacement", "ambiguous", "direct"],
)
def test_frozen_group_counts_require_the_same_complete_partition(postgres_db, tmp_path, scenario):
    models = [
        m.Project,
        m.Conversation,
        m.SurveyQuestion,
        m.SurveyChoiceCaptureSource,
        m.SurveyAggregateQuestion,
        m.SurveyAggregateOption,
        m.SurveyAggregateResult,
        m.OpinionGroupVariant,
        m.OpinionGroupCandidate,
        m.OpinionGroupCandidateAssessment,
        m.OpinionGroup,
        m.OpinionGroupUser,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime(2026, 1, 1)
    survey = m.SurveyAggregateSnapshot(id=1, conversation_id=1, analysis_snapshot_id=1)
    frame = ServedFrame(
        conversation_id=1,
        analysis_snapshot_id=2 if scenario == "replacement" else 1,
        survey_aggregate_snapshot_id=1,
        result_id=1,
        outcome=m.AnalysisResultOutcomeEnum.success,
        report_participant_count=4,
        participant_count=4,
        vote_count=10,
        input_id=1,
        computed_at=now,
        input_mode=m.AnalysisInputMode.closing,
        ai_labeling_enabled=False,
    )
    with Session(postgres_db) as session, session.begin():
        session.add_all(
            [
                m.Project(
                    id=1,
                    slug="survey",
                    title="Survey",
                    directory_visibility="listed",
                    participation_mode="guest",
                    created_at=now,
                    updated_at=now,
                ),
                m.Conversation(
                    id=1,
                    project_id=1,
                    slug_id="activity",
                    conversation_type="polis",
                    participation_mode="guest",
                    language_settings_source="project_inherited",
                    created_at=now,
                    updated_at=now,
                    last_reacted_at=now,
                ),
                m.SurveyAggregateQuestion(
                    id=1,
                    survey_aggregate_snapshot_id=1,
                    question_slug_id="question",
                    question_order=0,
                    question_type="choice",
                    question_text="Where?",
                    is_required=False,
                    question_semantic_version=1,
                    is_public_aggregate_suppression_enabled=True,
                    created_at=now,
                ),
                m.SurveyAggregateOption(
                    id=1,
                    survey_aggregate_question_id=1,
                    option_slug_id="option01",
                    option_order=0,
                    option_text="Here",
                    created_at=now,
                ),
            ]
        )
        # The saved k4 contained only two groups. The displayed k2 reverses
        # their numbering. One participant is no longer linked to an account.
        a, b, c, d = (uuid4() for _ in range(4))
        partitions = {4: [(a, b), (c, d)], 2: [(c, d), (a, b)]}
        if scenario == "ambiguous":
            partitions[3] = [(a, b), (c, d)]
        if scenario == "extra_group":
            partitions[4].append(())
        for k, members in partitions.items():
            session.add_all(
                [
                    m.OpinionGroupVariant(
                        id=k, opinion_group_spec_id=1, group_count=k, created_at=now
                    ),
                    m.OpinionGroupCandidate(
                        id=k,
                        snapshot_result_id=1,
                        opinion_group_variant_id=k,
                        scope_id=k,
                        outcome="success",
                        created_at=now,
                    ),
                    m.OpinionGroupCandidateAssessment(
                        candidate_id=k, selection_score=0.8, created_at=now
                    ),
                ]
            )
            for number, people in enumerate(members):
                group_id = k * 10 + number
                session.add(
                    m.OpinionGroup(
                        id=group_id,
                        candidate_id=k,
                        scope_id=k,
                        key=str(number),
                        external_id=number,
                        num_users=len(people),
                        created_at=now,
                    )
                )
                for person in people:
                    if k == 2 and person == d and scenario == "missing":
                        continue
                    detached = person == d
                    if detached and k == 2 and scenario == "different":
                        person = uuid4()
                    session.add(
                        m.OpinionGroupUser(
                            candidate_id=k,
                            group_id=group_id,
                            user_id=None if detached else person,
                            participant_id=person if detached else None,
                            created_at=now,
                        )
                    )

        def result(group_id, count, *, suppressed=False):
            return m.SurveyAggregateResult(
                survey_aggregate_snapshot_id=1,
                survey_aggregate_question_id=1,
                survey_aggregate_option_id=1,
                scope="opinion_group" if group_id else "overall",
                group_id=group_id,
                candidate_id=group_id // 10 if group_id else None,
                is_suppressed=suppressed,
                suppressed_count=None if suppressed else count,
                suppression_reason="count_below_threshold" if suppressed else None,
                full_count=count,
                respondent_count=2 if group_id else 4,
                created_at=now,
            )

        session.add_all([result(None, 3), result(40, 1, suppressed=True), result(41, 2)])
        if scenario == "reordered":
            # Legacy captures could mark just one option in a group as suppressed.
            session.add(
                m.SurveyAggregateOption(
                    id=2,
                    survey_aggregate_question_id=1,
                    option_slug_id="option02",
                    option_order=1,
                    option_text="There",
                    created_at=now,
                )
            )
            sibling = result(40, 1)
            sibling.survey_aggregate_option_id = 2
            sibling.full_percentage = sibling.suppressed_percentage = 50
            session.add(sibling)
        if scenario == "direct":
            session.add_all([result(20, 1), result(21, 2)])
        if scenario == "ambiguous":
            session.add_all([result(30, 2), result(31, 1)])

        for owner in [False, True]:
            path = tmp_path / ("owner" if owner else "redacted")
            path.mkdir()
            with closing(Capture(path)) as out:
                out.include("survey-aggregates")
                out.include("group-survey-aggregates")
                capture_survey_aggregates(
                    session,
                    out=out,
                    frame=frame,
                    survey=survey,
                    config_id=None,
                    owner=owner,
                    groups={20: ("k2", 0), 21: ("k2", 1)},
                    unprotected_project_questions=[],
                )
            [overall] = out.rows("survey-aggregates")
            assert overall["count"] == 3
            rows = [
                (
                    r["variant_id"],
                    r["group_id"],
                    r["answer"],
                    r["count"],
                    r["respondents"],
                    r["percentage"],
                    r["suppressed"],
                )
                for r in out.rows("group-survey-aggregates")
            ]
            if scenario == "reordered":
                hidden = (None, None, None, True)
                assert rows == [
                    ("k2", 0, "Here", 2, 2, None, False),
                    ("k2", 1, "Here", *((1, 2, None, False) if owner else hidden)),
                    ("k2", 1, "There", *((1, 2, 50, False) if owner else hidden)),
                ]
            elif scenario == "direct":
                assert rows == [
                    ("k2", 0, "Here", 1, 2, None, False),
                    ("k2", 1, "Here", 2, 2, None, False),
                ]
            else:
                assert rows == []
