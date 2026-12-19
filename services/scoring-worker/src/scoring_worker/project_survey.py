"""Project questions gate the same user's comparisons across activities in a project."""

from collections import Counter
from functools import cached_property
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import ARRAY, ColumnElement, Uuid, and_, any_, func, literal, or_, select
from sqlalchemy.orm import Session

from scoring_worker.generated_models import Conversation, ProjectSurveyAnswer, ProjectSurveyRevision


class ProjectOption(BaseModel):
    id: UUID


class ProjectQuestion(BaseModel):
    id: UUID
    required: bool
    multiple: bool
    version: int = Field(default=1, alias="semanticVersion", gt=0)
    minimum: int = Field(default=1, alias="minSelections", gt=0)
    maximum: int | None = Field(default=None, alias="maxSelections", gt=0)
    options: list[ProjectOption] = Field(min_length=2)

    @cached_property
    def option_ids(self) -> frozenset[str]:
        return frozenset(str(option.id) for option in self.options)

    def accepts(self, *, version: int, choices: list[str]) -> bool:
        # Unlike activity questions, even a project skip belongs to a specific version.
        if version != self.version:
            return False
        if not choices:
            return not self.required
        maximum = (self.maximum or len(self.options)) if self.multiple else 1
        return (
            self.minimum <= len(choices) <= maximum
            and len(set(choices)) == len(choices)
            and self.option_ids.issuperset(choices)
        )


class ProjectSurvey(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)
    questions: list[ProjectQuestion] = Field(min_length=1)


def project_survey_eligible_users(
    session: Session, *, candidates: dict[int, set[UUID]]
) -> dict[int, set[UUID]]:
    """Resolve project eligibility for every requested activity."""
    revision = ProjectSurveyRevision
    # Resolve removal (a null definition) before interpreting the latest revision.
    latest = (
        select(revision.definition)
        .where(revision.project_id == Conversation.project_id)
        .order_by(revision.revision.desc())
        .limit(1)
        .scalar_subquery()
    )
    projects = session.execute(
        select(
            Conversation.project_id,
            func.array_agg(Conversation.id).label("activities"),
            latest.label("definition"),
        )
        .where(Conversation.id.in_(candidates))
        .group_by(Conversation.project_id)
    )
    questions: dict[int, dict[UUID, ProjectQuestion]] = {}
    project_by_activity: dict[int, int] = {}
    eligible: dict[int, set[UUID]] = {}
    answer = ProjectSurveyAnswer
    filters: list[ColumnElement[bool]] = []
    for project_id, activities, definition in projects:
        if definition is None:
            for cid in activities:
                eligible[cid] = candidates[cid]
            continue
        survey = ProjectSurvey.model_validate(definition)
        questions[project_id] = {q.id: q for q in survey.questions}
        users: set[UUID] = set()
        for cid in activities:
            project_by_activity[cid] = project_id
            users.update(candidates[cid])
        if users:
            user_ids = literal(list(users), type_=ARRAY(Uuid()))
            filters.append(and_(answer.project_id == project_id, answer.user_id == any_(user_ids)))

    # One row per (project, user, question). Only current, valid answers count;
    # an absent row never counts as an explicit skip.
    completed: Counter[tuple[int, UUID]] = Counter()
    if filters:
        rows = session.execute(
            select(
                answer.project_id,
                answer.user_id,
                answer.question_id,
                answer.semantic_version,
                answer.selected_option_ids,
            )
            .where(or_(*filters), answer.deleted_at.is_(None))
            .execution_options(yield_per=2000)
        )
        for pid, user_id, question_id, version, choices in rows:
            question = questions[pid].get(question_id)
            if question and question.accepts(version=version, choices=choices):
                completed[pid, user_id] += 1
    for cid, pid in project_by_activity.items():
        eligible[cid] = {
            user for user in candidates[cid] if completed[pid, user] == len(questions[pid])
        }
    return eligible
