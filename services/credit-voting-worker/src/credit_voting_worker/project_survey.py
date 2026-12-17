"""The current project survey for ballot eligibility and Plural question sources."""

from __future__ import annotations

from typing import TYPE_CHECKING

from agora_analysis_worker_shared.survey_choice_capture import (
    ProjectSurvey,
    completed_project_answers,
    load_project_surveys,
)
from pydantic import ValidationError

from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from collections.abc import Collection
    from uuid import UUID

    from sqlalchemy.orm import Session


def load_project_survey(session: Session, project_id: int) -> ProjectSurvey | None:
    try:
        return load_project_surveys(session, [project_id]).get(project_id)
    except ValidationError:
        raise InvalidInputError("Invalid project survey definition") from None


def project_survey_eligible_accounts(
    *, session: Session, survey: ProjectSurvey, account_ids: Collection[UUID]
) -> set[UUID]:
    return set(completed_project_answers(session, survey, account_ids))
