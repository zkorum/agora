"""Aggregate survey answers for the ballots admitted to one QV capture."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal

from agora_analysis_worker_shared.activity_survey_catalogue import fetch_active_survey_configs
from agora_analysis_worker_shared.survey_aggregates import prepare_survey_choice_answers
from agora_analysis_worker_shared.survey_choice_capture import completed_project_answers

from credit_voting_worker.inputs import activity_survey_responses

if TYPE_CHECKING:
    from collections.abc import Collection, Sequence
    from uuid import UUID

    from agora_analysis_worker_shared.survey_aggregates import SurveyConfigSnapshot
    from agora_analysis_worker_shared.survey_choice_capture import ProjectSurvey
    from sqlalchemy.orm import Session


@dataclass
class QuestionCounts:
    question_id: str
    question: str
    scope: Literal["project", "activity"]
    protected: bool
    options: list[tuple[str, str]]
    respondents: int = 0
    counts: Counter[str] = field(default_factory=Counter)

    def add(self, choices: Sequence[str]) -> None:
        if choices:
            self.respondents += 1
            self.counts.update(choices)

    def report(self) -> dict[str, object]:
        return {
            "questionId": self.question_id,
            "question": self.question,
            "scope": self.scope,
            "protected": self.protected,
            "respondents": self.respondents,
            "options": [
                {"optionId": key, "option": label, "count": self.counts[key]}
                for key, label in self.options
            ],
        }


@dataclass
class SurveyReport:
    project: ProjectSurvey | None
    activity: SurveyConfigSnapshot | None
    questions: dict[tuple[str, str], QuestionCounts]

    def add_ballots(
        self, session: Session, *, conversation_id: int, account_ids: Collection[UUID]
    ) -> None:
        if self.project is not None:
            for answers in completed_project_answers(session, self.project, account_ids).values():
                for question_id, choices in answers.items():
                    self.questions["project", str(question_id)].add(choices)
        if self.activity is not None:
            responses = activity_survey_responses(
                session=session,
                conversation_id=conversation_id,
                config=self.activity,
                account_ids=account_ids,
            )
            for answer in prepare_survey_choice_answers(
                config=self.activity, responses=responses, participant_key_for=lambda user: user
            ):
                self.questions["activity", answer.question_slug_id].add(answer.option_slug_ids)

    def report(self) -> dict[str, object]:
        return {
            "version": 1,
            "questions": [question.report() for question in self.questions.values()],
        }


def new_survey_report(
    session: Session, *, conversation_id: int, project: ProjectSurvey | None
) -> SurveyReport:
    activity = fetch_active_survey_configs(session, conversation_ids=[conversation_id]).get(
        conversation_id
    )
    questions: dict[tuple[str, str], QuestionCounts] = {}
    if project is not None:
        for q in project.questions.values():
            questions["project", str(q.id)] = QuestionCounts(
                str(q.id),
                q.prompt,
                "project",
                q.protected,
                [(str(option.id), option.label) for option in q.options],
            )
    if activity is not None:
        for q in activity.questions:
            questions["activity", q.slug_id] = QuestionCounts(
                q.slug_id,
                q.question_text,
                "activity",
                q.is_public_aggregate_suppression_enabled,
                [(option.slug_id, option.option_text) for option in q.options],
            )
    return SurveyReport(project, activity, questions)
