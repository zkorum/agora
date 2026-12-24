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
    capture_geography,
    capture_individual_answers,
    capture_project_answers,
    capture_survey_aggregates,
)
from export_worker.tables import Capture


def test_frozen_answers_only_disclose_counted_nonwithdrawn_people(postgres_db, tmp_path):
    models = [
        m.SurveyGeographicChoice,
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
    snapshot = m.SurveyAggregateSnapshot(id=1, conversation_id=1, survey_config_id=1)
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
            for snapshot_id in (1, 2):
                conn.execute(
                    insert(m.SurveyExportAnswer).values(
                        snapshot_id=snapshot_id, response_id=index, completed=True
                    )
                )
                conn.execute(
                    insert(m.SurveyExportAnswer).values(
                        snapshot_id=snapshot_id,
                        question_content_id=snapshot_id,
                        response_id=index,
                        answer_id=index,
                        option_content_id=snapshot_id,
                        option_selection_id=index,
                        write_in_version=version,
                        completed=True,
                    )
                )
    with closing(Capture(tmp_path)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        roster = Roster(out=out, owner=True)
        roster.ids.update({counted: 4, withdrawn: 7})
        capture_individual_answers(session, out=out, roster=roster, snapshot=snapshot)
    [answer] = out.rows("survey-answers")
    assert answer["survey_scope"] == "activity"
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
        capture_individual_answers(session, out=out, roster=roster, snapshot=snapshot)
    [completion] = out.rows("survey-answers")
    assert completion["participant_id"] == 4 and completion["completion_recorded"]
    assert completion["question"] is None and completion["answer"] is None


def test_project_answers_require_the_counted_version_and_current_permission(postgres_db, tmp_path):
    models = [
        m.SurveyGeographicChoice,
        m.SurveyExportAnswer,
        m.SurveyResponse,
        m.SurveyQuestion,
        m.SurveyQuestionOption,
        m.SurveyAnswer,
        m.SurveyAnswerOption,
        m.SurveyAggregateSnapshot,
        m.SurveyConfig,
        m.SurveyChoiceCaptureSource,
        m.SurveyAggregateQuestion,
        m.SurveyAggregateOption,
        m.Conversation,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime.now()
    user, question, choice, version, other = (uuid4() for _ in range(5))
    dates = {"created_at": now, "updated_at": now}

    def answer(identity):
        return m.SurveyAnswer(
            id=identity,
            project_id=1,
            survey_response_id=1,
            survey_question_id=1,
            answered_question_semantic_version=1,
            **dates,
        )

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
                m.SurveyConfig(id=1, project_id=1, **dates),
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
                m.SurveyResponse(id=1, project_id=1, participant_id=user, **dates),
                m.SurveyQuestion(
                    id=1,
                    project_id=1,
                    survey_config_id=1,
                    project_question_id=question,
                    slug_id="question",
                    current_content_id=1,
                    question_type="choice",
                    choice_display="auto",
                    display_order=0,
                    is_required=False,
                    **dates,
                ),
                answer(1),
                m.SurveyAggregateOption(
                    id=2,
                    survey_aggregate_question_id=1,
                    project_option_id=other,
                    option_order=1,
                    option_text="Bike",
                    created_at=now,
                ),
                m.SurveyExportAnswer(
                    snapshot_id=1,
                    completed=True,
                    write_in_version=version,
                    response_id=1,
                    answer_id=1,
                    option_selection_id=1,
                ),
            ]
        )
        for i, identity in enumerate((choice, other), 1):
            session.add(
                m.SurveyQuestionOption(
                    id=i,
                    project_option_id=identity,
                    current_content_id=i,
                    survey_question_id=1,
                    slug_id=str(i),
                    display_order=i,
                    allows_text=i == 1,
                    **dates,
                )
            )
            session.add(
                m.SurveyAnswerOption(
                    id=i,
                    survey_answer_id=1,
                    survey_question_id=1,
                    survey_question_option_id=i,
                    write_in="Train" if i == 1 else None,
                    write_in_version=version if i == 1 else None,
                )
            )
        session.add(
            m.SurveyExportAnswer(
                snapshot_id=1, completed=True, response_id=1, answer_id=1, option_selection_id=2
            )
        )
        session.add(m.SurveyExportAnswer(snapshot_id=1, completed=True, response_id=1))
    with closing(Capture(tmp_path)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        roster = Roster(out=out, owner=True)
        roster.ids[user] = 3
        snapshot = session.get_one(m.SurveyAggregateSnapshot, 1)
        option = session.get_one(m.SurveyQuestionOption, 1)

        def capture():
            return capture_project_answers(session, out=out, roster=roster, snapshot=snapshot)

        activity = session.get_one(m.Conversation, 1)
        activity.project_id = 2
        assert capture() == "unavailable"
        activity.project_id = 1
        snapshot.survey_choice_capture_id = 2
        assert capture() == "no_project_survey"
        snapshot.survey_choice_capture_id = 1
        config = session.get_one(m.SurveyConfig, 1)
        config.deleted_at = now
        assert capture() == "unavailable"
        config.deleted_at = None
        assert capture() == "selections"
        option.allows_text = False
        capture()
        option.allows_text = True
        session.execute(
            update(m.SurveyAnswerOption)
            .where(m.SurveyAnswerOption.id == 1)
            .values(write_in_version=uuid4())
        )
        capture()
        session.execute(
            update(m.SurveyAnswerOption)
            .where(m.SurveyAnswerOption.id == 1)
            .values(deleted_at=now, write_in=None, write_in_version=None)
        )
        session.add(
            m.SurveyAnswerOption(
                id=3, survey_answer_id=1, survey_question_id=1, survey_question_option_id=1
            )
        )
        capture()
        session.execute(update(m.SurveyAnswer).values(deleted_at=now))
        session.add(answer(2))
        session.execute(
            insert(m.SurveyExportAnswer).values(
                snapshot_id=1, completed=True, response_id=1, answer_id=2
            )
        )
        capture()
        session.execute(update(m.SurveyAnswer).values(deleted_at=now))
        capture()
        session.execute(update(m.SurveyResponse).values(withdrawn_at=now))
        capture()
    rows = list(out.rows("survey-answers"))
    assert all(
        r["survey_scope"] == "project" and r["participant_id"] == 3 and r["completion_recorded"]
        for r in rows
    )
    expected = [("Other", "Train", False)]
    expected += [("Bike", None, False)]
    expected += [("Other", None, False), ("Bike", None, False)] * 2
    expected += [("Bike", None, False), (None, None, True), (None, None, None)]
    assert [(r["answer"], r["write_in"], r["skipped"]) for r in rows] == expected


@pytest.mark.parametrize(
    "scenario",
    [
        "reordered",
        "retired",
        "different",
        "missing",
        "extra_group",
        "replacement",
        "ambiguous",
        "direct",
        "residual",
        "geographic_residual",
        "threshold",
        "geographic",
    ],
)
def test_frozen_group_counts_require_the_same_complete_partition(postgres_db, tmp_path, scenario):
    geographic = scenario in {"geographic", "geographic_residual"}
    residual = scenario in {"residual", "geographic_residual"}
    models = [
        m.GeographicDataset,
        m.GeographicArea,
        m.Project,
        m.Conversation,
        m.SurveyQuestion,
        m.SurveyGeographicChoice,
        m.SurveyQuestionOptionContent,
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
    survey = m.SurveyAggregateSnapshot(
        id=1, conversation_id=1, analysis_snapshot_id=1, suppression_threshold=5
    )
    frame = ServedFrame(
        conversation_id=1,
        analysis_snapshot_id=2 if scenario == "replacement" else 1,
        survey_aggregate_snapshot_id=1,
        result_id=1,
        outcome=m.AnalysisResultOutcomeEnum.success,
        total_participant_count=4,
        total_vote_count=10,
        total_statement_count=3,
        moderated_statement_count=0,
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
                    is_public_aggregate_suppression_enabled=scenario != "retired",
                    created_at=now,
                ),
                m.SurveyAggregateOption(
                    id=1,
                    survey_aggregate_question_id=1,
                    option_slug_id="option01",
                    option_order=0,
                    option_text="Here",
                    survey_question_option_id=1 if geographic else None,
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
                respondent_count=count
                if residual or scenario == "threshold"
                else (2 if group_id else 4),
                created_at=now,
            )

        if residual or scenario == "threshold":
            session.add_all([result(None, 11 if residual else 15), result(20, 5), result(21, 5)])
        else:
            session.add_all([result(None, 3), result(40, 1, suppressed=True), result(41, 2)])
        if geographic:
            session.add(
                m.GeographicDataset(edition="b" * 64, revision=2, published_at=now, area_count=5)
            )
            for code, level, ancestors in [
                ("150", "region", []),
                ("FR", "country", ["150"]),
                ("FR:R:53", "subdivision", ["150", "FR"]),
                ("FR:D:29", "district", ["150", "FR", "FR:R:53"]),
                ("INSEE:29019", "municipality", ["150", "FR", "FR:R:53", "FR:D:29"]),
            ]:
                session.add(
                    m.GeographicArea(
                        edition="a" * 64,
                        valid_from=1,
                        code=code,
                        level=level,
                        ancestors=ancestors,
                        name="Brest, Brittany, France" if level == "municipality" else code,
                        localized_names=(
                            {"fr": "Brest, Bretagne, France"} if level == "municipality" else {}
                        ),
                        search=code,
                    )
                )
            session.add(
                m.SurveyGeographicChoice(
                    option_id=1,
                    question_content_id=1,
                    display_order=0,
                    edition="a" * 64,
                    survey_edition="b" * 64,
                    code="INSEE:29019",
                    outside=False,
                )
            )
        if scenario == "retired":
            session.add(
                m.SurveyQuestion(
                    id=1,
                    slug_id="question",
                    conversation_id=1,
                    survey_config_id=1,
                    question_type="choice",
                    choice_display="auto",
                    display_order=0,
                    current_content_id=None,
                    is_public_aggregate_suppression_enabled=True,
                    created_at=now,
                    updated_at=now,
                )
            )
        if scenario in {"reordered", "retired"}:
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
                    owner=owner,
                    groups={20: ("k2", 0), 21: ("k2", 1)},
                )
                capture_geography(session, out=out)
            if scenario == "geographic" and not owner:
                assert "survey-geography" not in out.resources
                assert not list(out.rows("survey-aggregates"))
                assert not list(out.rows("group-survey-aggregates"))
                continue
            [overall] = out.rows("survey-aggregates")
            if residual or scenario == "threshold":
                assert overall["count"] == (11 if residual else 15)
                groups = list(out.rows("group-survey-aggregates"))
                if geographic and not owner:
                    assert not groups
                    assert overall["geographic_code"] == "INSEE:29019"
                elif residual and not owner:
                    assert len(groups) == 2
                    for group in groups:
                        assert group["suppressed"]
                        assert group["count"] is group["respondents"] is group["percentage"] is None
                else:
                    assert [group["count"] for group in groups] == [5, 5]
                continue
            if scenario == "geographic":
                [place] = out.rows("survey-geography")
                assert place["geographic_name"] == "Brest, Brittany, France"
                assert (
                    place["country_code"],
                    place["regional_code"],
                    place["intermediate_code"],
                    place["local_code"],
                ) == ("FR", "FR:R:53", "FR:D:29", "INSEE:29019")
                assert overall["geographic_code"] == "INSEE:29019"
                assert [r["geographic_code"] for r in out.rows("group-survey-aggregates")] == [
                    "INSEE:29019",
                    "INSEE:29019",
                ]
                continue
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
            if scenario in {"reordered", "retired"}:
                hidden = (None, None, None, True)
                assert rows == [
                    ("k2", 0, "Here", *((2, 2, None, False) if owner else hidden)),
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
