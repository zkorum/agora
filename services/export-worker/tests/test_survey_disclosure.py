from contextlib import closing
from dataclasses import replace
from datetime import datetime
from uuid import uuid4

from sqlalchemy import insert
from sqlalchemy.orm import Session

from export_worker import generated_models as m
from export_worker.capture import Roster, surveys
from export_worker.jobs import Job
from export_worker.tables import Capture


def test_owner_export_includes_current_answers_skips_and_recorded_completion_without_votes(
    postgres_db, tmp_path
):
    models = [
        m.User,
        m.SurveyConfig,
        m.SurveyQuestion,
        m.SurveyQuestionContent,
        m.SurveyQuestionOption,
        m.SurveyQuestionOptionContent,
        m.SurveyResponse,
        m.SurveyAnswer,
        m.SurveyAnswerOption,
    ]
    m.Base.metadata.create_all(postgres_db, tables=[model.__table__ for model in models])
    now = datetime.now()
    timestamps = {"created_at": now, "updated_at": now}
    people = {
        name: uuid4()
        for name in ("partial", "complete", "withdrawn", "deleted", "cleared", "completion_only")
    }
    with postgres_db.begin() as conn:
        conn.execute(
            insert(m.SurveyConfig).values(id=1, conversation_id=1, is_optional=True, **timestamps)
        )
        for i, (name, user_id) in enumerate(people.items(), start=1):
            conn.execute(
                insert(m.User).values(
                    id=user_id,
                    username=name,
                    polis_participant_id=i,
                    is_deleted=name == "deleted",
                    **timestamps,
                )
            )
            conn.execute(
                insert(m.SurveyResponse).values(
                    id=i,
                    participant_id=user_id,
                    conversation_id=1,
                    withdrawn_at=now if name == "withdrawn" else None,
                    completed_at=None if name == "partial" else now,
                    **timestamps,
                )
            )
        for i, kind in enumerate(("free_text", "choice", "free_text", "free_text"), start=1):
            conn.execute(
                insert(m.SurveyQuestion).values(
                    id=i,
                    slug_id=f"q{i}",
                    survey_config_id=1,
                    conversation_id=1,
                    question_type=kind,
                    choice_display="auto",
                    # In an optional survey even the required choice question can be skipped.
                    is_required=i == 2,
                    current_content_id=None if i == 3 else i,
                    display_order=i,
                    **timestamps,
                )
            )
            conn.execute(
                insert(m.SurveyQuestionContent).values(
                    id=i,
                    survey_question_id=i,
                    question_text=f"Question {i}",
                    constraints={},
                    created_at=now,
                )
            )
        for i in range(1, 5):
            conn.execute(
                insert(m.SurveyQuestionOption).values(
                    id=i,
                    slug_id=f"o{i}",
                    survey_question_id=2,
                    current_content_id=None if i == 3 else i,
                    display_order=i,
                    allows_text=i != 4,
                    **timestamps,
                )
            )
            conn.execute(
                insert(m.SurveyQuestionOptionContent).values(
                    id=i, survey_question_option_id=i, option_text=f"Choice {i}", created_at=now
                )
            )

        def answer(response, question, *, text=None, html=None, deleted=False, version=1):
            return conn.scalar(
                insert(m.SurveyAnswer)
                .values(
                    survey_response_id=response,
                    conversation_id=1,
                    survey_question_id=question,
                    answered_question_semantic_version=version,
                    text_value_plain_text=text,
                    text_value_html=html,
                    deleted_at=now if deleted else None,
                    **timestamps,
                )
                .returning(m.SurveyAnswer.id)
            )

        def select_option(answer_id, option, *, deleted=False):
            conn.execute(
                insert(m.SurveyAnswerOption).values(
                    survey_answer_id=answer_id,
                    survey_question_id=2,
                    survey_question_option_id=option,
                    text_value_plain_text=f"Note {option}",
                    deleted_at=now if deleted else None,
                )
            )

        answer(1, 1, html="<p>Still here</p>")  # Saved before plain-text columns were introduced.
        answer(1, 2)  # Continued past this choice but never finished the survey.
        choice = answer(2, 2)
        select_option(choice, 1)
        select_option(choice, 2, deleted=True)  # Participant deselected it.
        select_option(choice, 3)  # Organizer removed this option.
        select_option(choice, 4)  # Still selected, but no longer accepts a note.
        answer(3, 1, text="Withdrawn")
        answer(3, 2)  # Withdrawing also hides skips.
        answer(4, 1, text="Deleted account")
        answer(5, 1, text="Previous reply", deleted=True)
        answer(5, 1)  # Skipped or cleared optional free-text question.
        select_option(answer(5, 2), 1, deleted=True)  # Last remaining choice cleared.
        answer(5, 3, text="Removed question")
        answer(5, 4, text="Superseded question", version=0)

    job = Job(
        generation_id=1,
        request_id=1,
        artifact_id=1,
        conversation_id=1,
        requester=uuid4(),
        slug="example",
        token=uuid4(),
        format=m.ActivityExportFormat.xlsx,
        owner=True,
        include_votes=False,
        attempt=1,
    )
    with Session(postgres_db) as session, closing(Capture(tmp_path)) as capture:
        capture.include("participants")
        capture.include("survey-answers")
        surveys(
            session,
            job=job,
            out=capture,
            roster=Roster(out=capture, owner=True),
            frame=None,
            groups=None,
        )
    assert [(r["username"], r["participant_id"]) for r in capture.rows("participants")] == [
        ("partial", 0),
        ("complete", 1),
        ("cleared", 2),
        ("completion_only", 3),
    ]
    assert [
        (
            r["participant_id"],
            r["question_id"],
            r["answer"],
            r["other_text"],
            r["skipped"],
            r["completion_recorded"],
        )
        for r in capture.rows("survey-answers")
    ] == [
        (0, "q1", "Still here", None, False, False),
        (0, "q2", None, None, True, False),
        (1, "q2", "Choice 1", "Note 1", False, True),
        (1, "q2", "Choice 4", None, False, True),
        (2, "q1", None, None, True, True),
        (2, "q2", None, None, True, True),
        (3, None, None, None, None, True),
    ]

    with Session(postgres_db) as session, closing(Capture(tmp_path)) as public:
        public.include("participants")
        surveys(
            session,
            job=replace(job, owner=False),
            out=public,
            roster=Roster(out=public, owner=False),
            frame=None,
            groups=None,
        )
    assert "survey-answers" not in public.resources
    assert list(public.rows("participants")) == []
