from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

import pytest
from sqlalchemy import DefaultClause, MetaData, create_engine, func, select
from sqlalchemy.orm import Session

from agora_analysis_worker_shared.db import ClaimedWorkItem, persist_survey_aggregate_snapshots
from agora_analysis_worker_shared.generated_models import (
    AnalysisSnapshot,
    Base,
    SurveyAggregateOption,
    SurveyAggregateQuestion,
    SurveyAggregateResult,
    SurveyAggregateSnapshot,
    SurveyExportAnswer,
    SurveyQuestionType,
)
from agora_analysis_worker_shared.survey_aggregates import (
    SurveyAggregatePopulation,
    SurveyAnswerSnapshot,
    SurveyConfigSnapshot,
    SurveyOptionSnapshot,
    SurveyQuestionSnapshot,
    SurveyResponseSnapshot,
)


@pytest.mark.parametrize("scenario", ["selection", "empty", "no_options", "choice", "mixed"])
def test_survey_aggregates_commit_without_default_row_inserts(
    monkeypatch: pytest.MonkeyPatch,
    scenario: Literal["selection", "empty", "no_options", "choice", "mixed"],
) -> None:
    engine = create_engine("sqlite:///:memory:")
    metadata = MetaData()
    Base.metadata.tables["conversation_export_disclosure"].to_metadata(metadata)
    Base.metadata.tables["survey_export_answer"].to_metadata(metadata)
    for name in (
        "analysis_snapshot",
        "analysis_input_baseline",
        "conversation",
        "survey_choice_capture",
        "survey_choice_capture_source",
        "survey_aggregate_snapshot",
        "survey_aggregate_question",
        "survey_aggregate_option",
        "survey_aggregate_result",
    ):
        table = Base.metadata.tables[name].to_metadata(metadata)
        # Generated models omit PostgreSQL timestamp defaults; reproduce those in SQLite.
        if "created_at" in table.c:
            table.c.created_at.server_default = DefaultClause(func.current_timestamp())
    metadata.create_all(engine)

    choice_question = SurveyQuestionSnapshot(
        id=1,
        slug_id="question",
        display_order=1,
        question_type=SurveyQuestionType.choice,
        question_text="Pick one",
        is_required=False,
        is_public_aggregate_suppression_enabled=True,
        current_semantic_version=1,
        constraints={"type": "choice", "minSelections": 1, "maxSelections": 1},
        options=[
            SurveyOptionSnapshot(
                id=1, slug_id="option01", display_order=1, option_text="A", content_id=99
            )
        ],
    )
    config = SurveyConfigSnapshot(id=1, current_revision=1, questions=[])
    configs = {10: config}
    expected_questions = 0
    expected_options = 0
    if scenario == "selection":
        configs[10] = replace(config, questions=[choice_question])
        expected_questions = 1
        expected_options = 1
    elif scenario == "no_options":
        configs[10] = replace(config, questions=[replace(choice_question, options=[])])
        expected_questions = 1
    elif scenario == "choice":
        configs[10] = replace(config, questions=[choice_question])
        expected_questions = 1
        expected_options = 1
    elif scenario == "mixed":
        configs[20] = replace(config, id=2, questions=[choice_question])
        expected_questions = 1
        expected_options = 1

    def fetch_configs(
        _session: Session, *, conversation_ids: list[int]
    ) -> dict[int, SurveyConfigSnapshot]:
        return {conversation_id: configs[conversation_id] for conversation_id in conversation_ids}

    def fetch_responses(
        _session: Session, *, conversation_ids: list[int], population: tuple[tuple[int, UUID], ...]
    ) -> dict[int, list[SurveyResponseSnapshot]]:
        if scenario == "selection":
            return {
                10: [
                    SurveyResponseSnapshot(
                        participant_id=UUID(int=person),
                        response_id=person,
                        withdrawn=False,
                        answers_by_question_id={
                            1: SurveyAnswerSnapshot(
                                question_id=1,
                                answered_question_semantic_version=1,
                                answer_id=person,
                                option_slug_ids=["option01"],
                                selections={"option01": person},
                            )
                        },
                    )
                    for person in (1, 2)
                ]
            }
        return {}

    monkeypatch.setattr(
        "agora_analysis_worker_shared.db._fetch_active_survey_configs", fetch_configs
    )
    monkeypatch.setattr("agora_analysis_worker_shared.db._fetch_survey_responses", fetch_responses)
    claims = [
        ClaimedWorkItem(
            id=conversation_id,
            conversation_id=conversation_id,
            conversation_slug_id=f"test{conversation_id}",
            opinion_group_spec_id=1,
            data_generation=1,
            attempt_count=1,
            lease_token="test-lease",
            persisted_analysis_snapshot_id=None,
        )
        for conversation_id in configs
    ]
    with Session(engine) as session:
        for cid in configs:
            session.add(
                AnalysisSnapshot(
                    id=cid,
                    conversation_id=cid,
                    input_snapshot_id=cid,
                    data_generation=1,
                    computed_at=datetime.now(UTC),
                    created_at=datetime.now(UTC),
                )
            )
        session.flush()
        snapshot_ids = persist_survey_aggregate_snapshots(
            session,
            claims=claims,
            snapshot_id_by_conversation_id={cid: cid for cid in configs},
            populations_by_conversation_id={
                conversation_id: SurveyAggregatePopulation(
                    local_index_by_user_id={UUID(int=1): 0} if scenario == "selection" else {},
                    group_memberships=(),
                )
                for conversation_id in configs
            },
        )
        session.commit()

    with Session(engine) as session:
        if scenario == "selection":
            saved = session.scalars(select(SurveyExportAnswer)).one()
            assert saved.response_id == 1
            assert saved.option_content_id == 99
            assert saved.option_selection_id == 1
        assert set(snapshot_ids) == set(configs)
        assert session.scalar(select(func.count()).select_from(SurveyAggregateSnapshot)) == len(
            configs
        )
        assert session.scalar(select(func.count()).select_from(SurveyAggregateQuestion)) == (
            expected_questions
        )
        assert session.scalar(select(func.count()).select_from(SurveyAggregateOption)) == (
            expected_options
        )
        results = session.scalars(select(SurveyAggregateResult)).all()
        assert len(results) == expected_options
        for result in results:
            assert result.full_count == (1 if scenario == "selection" else 0)
            assert result.full_percentage == (100 if scenario == "selection" else None)
            assert result.candidate_id is None
            assert result.group_id is None
        for question in session.scalars(select(SurveyAggregateQuestion)):
            expected_conversation_id = 20 if scenario == "mixed" else 10
            aggregate = session.get_one(
                SurveyAggregateSnapshot, snapshot_ids[expected_conversation_id]
            )
            assert question.capture_id == aggregate.survey_choice_capture_id
    engine.dispose()
