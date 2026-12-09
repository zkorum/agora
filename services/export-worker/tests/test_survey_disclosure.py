from contextlib import closing
from datetime import datetime
from uuid import uuid4

from sqlalchemy import insert, update
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, capture_individual_answers
from export_worker.tables import Capture


def test_frozen_answers_only_disclose_counted_nonwithdrawn_people(postgres_db, tmp_path):
    models = [
        m.SurveyExportAnswer,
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
                        completed=True,
                    )
                )
    with closing(Capture(tmp_path)) as out, Session(postgres_db) as session:
        out.include("survey-answers")
        roster = Roster(out=out, owner=True)
        roster.ids.update({counted: 4, withdrawn: 7})
        capture_individual_answers(session, out=out, roster=roster, snapshot_id=1)
    [answer] = out.rows("survey-answers")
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
