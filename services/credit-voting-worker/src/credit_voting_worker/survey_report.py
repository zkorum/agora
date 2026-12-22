from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Literal

from agora_analysis_worker_shared.survey_aggregates import prepare_survey_choice_answers

if TYPE_CHECKING:
    from collections.abc import Sequence
    from uuid import UUID

    from agora_analysis_worker_shared.survey_choice_capture import ProjectSurvey
    from agora_analysis_worker_shared.survey_responses import SurveyBatch

    from credit_voting_worker.inputs import ParticipationSurveys


@dataclass
class QuestionCounts:
    question_id: str
    question: str
    scope: Literal["project", "activity"]
    protected: bool
    options: list[tuple[str, str]]
    geographic: bool = False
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
                if not self.geographic or self.counts[key] > 0
            ],
        }


@dataclass
class SurveyReport:
    project: ProjectSurvey | None
    questions: dict[tuple[str, str], QuestionCounts]

    def add_ballots(self, batches: Sequence[SurveyBatch], *, account_ids: set[UUID]) -> None:
        for project_id, config, responses in batches:
            scope = "project" if project_id is not None else "activity"
            for answer in prepare_survey_choice_answers(
                config=config,
                responses=responses,
                participant_key_for=lambda user: user if user in account_ids else None,
            ):
                self.questions[scope, answer.question_slug_id].add(answer.option_slug_ids)

    def report(self) -> dict[str, object]:
        report: dict[str, object] = {
            "version": 1,
            "questions": [question.report() for question in self.questions.values()],
        }
        if self.project is not None:
            report["project"] = {
                "id": self.project.project_id,
                "revision": self.project.revision,
                "questionContentIds": [q.content_id for q in self.project.config.questions],
                "optionContentIds": [
                    o.content_id
                    for q in self.project.config.questions
                    for o in q.options
                    if "geography" not in q.constraints
                    or self.questions["project", q.slug_id].counts[o.slug_id] > 0
                ],
            }
        return report


def new_survey_report(surveys: ParticipationSurveys) -> SurveyReport:
    project, activity = surveys.project, surveys.activity
    questions: dict[tuple[str, str], QuestionCounts] = {}
    for scope, config in (("project", project.config if project else None), ("activity", activity)):
        if config is None:
            continue
        for q in config.questions:
            questions[scope, q.slug_id] = QuestionCounts(
                q.slug_id,
                q.question_text,
                "project" if scope == "project" else "activity",
                q.is_public_aggregate_suppression_enabled,
                [(o.slug_id, o.option_text) for o in q.options],
                geographic="geography" in q.constraints,
            )
    return SurveyReport(project, questions)
