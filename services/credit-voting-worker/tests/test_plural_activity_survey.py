from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING
from uuid import uuid4

import pytest
from agora_analysis_worker_shared.generated_models import SurveyQuestionOptionContent
from sqlalchemy import insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from test_calculation import capture, claim, close
from test_plural_work import _mapping
from test_stats import seed

from credit_voting_worker.generated_models import (
    Conversation,
    ConversationLink,
    ConversationType,
    DirectoryVisibility,
    PrioritizationRankingOption,
    PrioritizationRankingSource,
    Project,
    QvInputBallotEligibility,
    SurveyAnswer,
    SurveyAnswerOption,
    SurveyConfig,
    SurveyQuestion,
    SurveyQuestionContent,
    SurveyQuestionOption,
    SurveyQuestionType,
    SurveyResponse,
)
from credit_voting_worker.plural_activity_survey import (
    SelectedActivityQuestion,
    resolve_activity_survey_matches,
)
from credit_voting_worker.plural_config import RankingChoice, save_ranking_configuration
from credit_voting_worker.work import InvalidInputError

if TYPE_CHECKING:
    from sqlalchemy import Engine


@pytest.mark.parametrize("linked", [False, True], ids=["this-activity", "linked-mapping"])
def test_current_activity_matches_do_not_recreate_withdrawn_or_detached_links(
    engine: Engine,
    linked: bool,
) -> None:
    fixture = seed(engine)
    close(engine=engine, conversation_id=fixture.conversation_id)
    snapshot = capture(engine=engine, work=claim(engine))
    with Session(engine) as session, session.begin():
        survey_owner = fixture.conversation_id
        if linked:
            project = session.scalars(
                select(Conversation.project_id).where(Conversation.id == fixture.conversation_id)
            ).one()
            survey_owner, _, _, _ = _mapping(session, project_id=project, user_id=fixture.user_id)
        config_id = session.scalar(
            insert(SurveyConfig)
            .values(conversation_id=survey_owner, is_optional=True)
            .returning(SurveyConfig.id)
        )
        question = session.scalars(
            insert(SurveyQuestion)
            .values(
                conversation_id=survey_owner,
                survey_config_id=config_id,
                slug_id=uuid4().hex[:8],
                question_type=SurveyQuestionType.choice,
                display_order=0,
                is_required=False,
            )
            .returning(SurveyQuestion)
        ).one()
        content = session.scalars(
            insert(SurveyQuestionContent)
            .values(
                survey_question_id=question.id,
                question_text="District?",
                constraints={"type": "choice", "minSelections": 1, "maxSelections": 1},
            )
            .returning(SurveyQuestionContent)
        ).one()
        question.current_content_id = content.id
        option = session.scalars(
            insert(SurveyQuestionOption)
            .values(
                survey_question_id=question.id,
                slug_id=uuid4().hex[:8],
                display_order=0,
            )
            .returning(SurveyQuestionOption)
        ).one()
        option.current_content_id = session.scalar(
            insert(SurveyQuestionOptionContent)
            .values(survey_question_option_id=option.id, option_text="North")
            .returning(SurveyQuestionOptionContent.id)
        )
        response = session.scalars(
            insert(SurveyResponse)
            .values(conversation_id=survey_owner, participant_id=fixture.user_id)
            .returning(SurveyResponse)
        ).one()
        answer = session.scalars(
            insert(SurveyAnswer)
            .values(
                conversation_id=survey_owner,
                survey_response_id=response.id,
                survey_question_id=question.id,
                answered_question_semantic_version=1,
            )
            .returning(SurveyAnswer)
        ).one()
        session.execute(
            insert(SurveyAnswerOption).values(
                survey_answer_id=answer.id,
                survey_question_id=question.id,
                survey_question_option_id=option.id,
            )
        )

        def resolve(version: int = 1):
            source = SelectedActivityQuestion(question.id, version)
            return resolve_activity_survey_matches(
                session=session,
                snapshot_id=snapshot,
                questions={source},
            ).get(source)

        current = SelectedActivityQuestion(question.id, 1)
        choice = RankingChoice(uuid4(), "District", (current,))

        def save():
            return save_ranking_configuration(
                session=session,
                conversation_id=fixture.conversation_id,
                expected_revision=0,
                choices=[choice],
                default_option_id=choice.option_id,
                enabled=True,
            )

        if linked:
            # A same-project Mapping alone is insufficient, even for direct SQL.
            assert resolve() is None
            with pytest.raises(InvalidInputError, match="unavailable"):
                save()
            with (
                pytest.raises(IntegrityError, match="outside the ranking activity"),
                session.begin_nested(),
            ):
                session.execute(
                    insert(PrioritizationRankingOption).values(
                        id=choice.option_id,
                        conversation_id=fixture.conversation_id,
                        ranking_rule="qv_cocm_v1",
                    )
                )
                session.execute(
                    insert(PrioritizationRankingSource).values(
                        option_id=choice.option_id,
                        conversation_id=fixture.conversation_id,
                        position=0,
                        activity_question_id=question.id,
                        semantic_version=1,
                    )
                )
            session.execute(
                insert(ConversationLink).values(
                    target_conversation_id=fixture.conversation_id,
                    source_conversation_id=survey_owner,
                    source_type_at_publish=ConversationType.polis,
                    source_title_at_publish="Mapping",
                )
            )
            # A link survives a project move; it must not grant cross-project access.
            with session.begin_nested() as move:
                other_project = session.scalars(
                    insert(Project)
                    .values(
                        slug=uuid4().hex[:8],
                        title="Other",
                        directory_visibility=DirectoryVisibility.listed,
                    )
                    .returning(Project.id)
                ).one()
                session.execute(
                    update(Conversation)
                    .where(Conversation.id == survey_owner)
                    .values(project_id=other_project)
                )
                assert resolve() is None
                with pytest.raises(InvalidInputError, match="unavailable"):
                    save()
                move.rollback()
        assert save() == 1
        matches = resolve()
        assert matches is not None
        assert matches.conversation_id == survey_owner
        assert matches.content_public_id == content.public_id
        assert matches.by_ballot == {0: option.id}
        assert resolve(version=2) is None
        assert resolve_activity_survey_matches(
            session=session,
            snapshot_id=snapshot,
            questions={
                current,
                SelectedActivityQuestion(question.id, 2),
                SelectedActivityQuestion(-1, 1),
            },
        ) == {current: matches}

        answer.answered_question_semantic_version = 2
        stale = resolve()
        assert stale is not None and not stale.by_ballot
        answer.answered_question_semantic_version = 1
        response.withdrawn_at = datetime.now()
        withdrawn = resolve()
        assert withdrawn is not None and not withdrawn.by_ballot
        response.withdrawn_at = None
        session.execute(
            update(QvInputBallotEligibility)
            .where(QvInputBallotEligibility.snapshot_id == snapshot)
            .values(user_id=None, is_account_hidden=True)
        )
        detached = resolve()
        assert detached is not None and not detached.by_ballot
        content.constraints = {"type": "choice", "minSelections": 1, "maxSelections": 2}
        assert resolve() is None
