from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path
from typing import NotRequired, TypedDict
from uuid import UUID

import pytest

from agora_analysis_worker_shared.generated_models import (
    SurveyAggregateScopeEnum,
    SurveyAggregateSuppressionReasonEnum,
    SurveyQuestionType,
)
from agora_analysis_worker_shared.survey_aggregates import (
    SurveyAggregateBuildResult,
    SurveyAggregateGroupMembership,
    SurveyAnswerSnapshot,
    SurveyChoiceAnswer,
    SurveyConfigSnapshot,
    SurveyOptionSnapshot,
    SurveyQuestionSnapshot,
    SurveyResponseSnapshot,
    build_suppressed_survey_choice_aggregates,
    meets_survey_requirements,
    prepare_survey_choice_answers,
)

USER_1 = UUID("00000000-0000-0000-0000-000000000001")
USER_2 = UUID("00000000-0000-0000-0000-000000000002")
USER_3 = UUID("00000000-0000-0000-0000-000000000003")
USER_4 = UUID("00000000-0000-0000-0000-000000000004")
USER_5 = UUID("00000000-0000-0000-0000-000000000005")


def build_suppressed_survey_aggregates(
    *,
    config: SurveyConfigSnapshot,
    responses: list[SurveyResponseSnapshot],
    group_memberships: list[SurveyAggregateGroupMembership[UUID]],
) -> SurveyAggregateBuildResult:
    return build_suppressed_survey_choice_aggregates(
        questions=config.questions,
        answers=prepare_survey_choice_answers(
            config=config, responses=responses, participant_key_for=lambda user_id: user_id
        ),
        group_memberships=group_memberships,
    )


def _question(*, is_public_aggregate_suppression_enabled: bool = True) -> SurveyQuestionSnapshot:
    return SurveyQuestionSnapshot(
        id=100,
        slug_id="q1",
        display_order=1,
        question_type=SurveyQuestionType.choice,
        question_text="Pick one",
        is_required=True,
        is_public_aggregate_suppression_enabled=is_public_aggregate_suppression_enabled,
        current_semantic_version=2,
        constraints={"type": "choice", "minSelections": 1, "maxSelections": 1},
        options=[
            SurveyOptionSnapshot(id=200, slug_id="a", display_order=1, option_text="A"),
            SurveyOptionSnapshot(id=201, slug_id="b", display_order=2, option_text="B"),
        ],
    )


def _config(
    *,
    is_public_aggregate_suppression_enabled: bool = True,
) -> SurveyConfigSnapshot:
    return SurveyConfigSnapshot(
        id=1,
        current_revision=3,
        questions=[
            _question(
                is_public_aggregate_suppression_enabled=(is_public_aggregate_suppression_enabled)
            )
        ],
    )


def _response(
    *,
    participant_id: UUID,
    option_slug_ids: list[str],
    withdrawn: bool = False,
    semantic_version: int = 2,
) -> SurveyResponseSnapshot:
    return SurveyResponseSnapshot(
        participant_id=participant_id,
        withdrawn=withdrawn,
        answers_by_question_id={
            100: SurveyAnswerSnapshot(
                question_id=100,
                answered_question_semantic_version=semantic_version,
                option_slug_ids=option_slug_ids,
            )
        },
    )


class SavedAnswer(TypedDict):
    version: int
    choices: list[str]


class SurveyAnswerCase(TypedDict):
    required: bool
    min: NotRequired[int]
    max: NotRequired[int]
    answer: NotRequired[SavedAnswer]
    state: str
    eligible: bool


@pytest.mark.parametrize(
    "case",
    json.loads((Path(__file__).parents[2] / "shared/tests/survey-answers.json").read_text()),
)
def test_survey_answers(case: SurveyAnswerCase) -> None:
    question = replace(
        _question(),
        is_required=case["required"],
        constraints={
            "type": "choice",
            "minSelections": case.get("min", 1),
            "maxSelections": case.get("max", 1),
        },
    )
    config = replace(_config(), questions=[question])
    saved = case.get("answer")
    response = (
        _response(
            participant_id=USER_1,
            option_slug_ids=saved["choices"],
            semantic_version=saved["version"],
        )
        if saved
        else SurveyResponseSnapshot(
            participant_id=USER_1, withdrawn=False, answers_by_question_id={}
        )
    )
    if saved:
        assert question.evaluate(response.answers_by_question_id[question.id]) == case["state"]
    assert meets_survey_requirements(config=config, response=response) == case["eligible"]
    assert not meets_survey_requirements(config=config, response=replace(response, withdrawn=True))
    result = build_suppressed_survey_aggregates(
        config=config, responses=[response], group_memberships=[]
    )
    counted = saved["choices"] if saved and case["state"] == "answered" else []
    assert [row.full_count for row in result.results] == [int("a" in counted), int("b" in counted)]
    assert {row.respondent_count for row in result.results} == {int(bool(counted))}


def test_build_suppressed_survey_aggregates_suppresses_small_overall_counts() -> None:
    result = build_suppressed_survey_aggregates(
        config=_config(),
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"]),
            _response(participant_id=USER_2, option_slug_ids=["a"]),
            _response(participant_id=USER_3, option_slug_ids=["b"]),
        ],
        group_memberships=[],
    )

    assert len(result.questions) == 1
    assert len(result.options) == 2
    assert [record.suppressed_count for record in result.results] == [None, None]
    assert [record.full_count for record in result.results] == [2, 1]
    assert {record.is_suppressed for record in result.results} == {True}
    assert {record.suppression_reason for record in result.results} == {
        SurveyAggregateSuppressionReasonEnum.count_below_threshold
    }


def test_build_suppressed_survey_aggregates_suppresses_even_when_display_toggle_disabled() -> None:
    result = build_suppressed_survey_aggregates(
        config=_config(is_public_aggregate_suppression_enabled=False),
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"]),
            _response(participant_id=USER_2, option_slug_ids=["a"]),
            _response(participant_id=USER_3, option_slug_ids=["b"]),
        ],
        group_memberships=[],
    )

    suppressed_results = [
        (record.suppressed_count, record.suppressed_percentage) for record in result.results
    ]
    assert suppressed_results == [
        (None, None),
        (None, None),
    ]
    assert [(record.full_count, record.full_percentage) for record in result.results] == [
        (2, 66.67),
        (1, 33.33),
    ]
    assert {record.is_suppressed for record in result.results} == {True}


def test_build_suppressed_survey_aggregates_persists_unsuppressed_percentages() -> None:
    result = build_suppressed_survey_aggregates(
        config=_config(),
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"]),
            _response(participant_id=USER_2, option_slug_ids=["a"]),
            _response(participant_id=USER_3, option_slug_ids=["a"]),
            _response(participant_id=USER_4, option_slug_ids=["a"]),
            _response(participant_id=USER_5, option_slug_ids=["a"]),
        ],
        group_memberships=[],
    )

    suppressed_results = [
        (record.suppressed_count, record.suppressed_percentage) for record in result.results
    ]
    assert suppressed_results == [
        (5, 100.0),
        (0, 0.0),
    ]
    assert [(record.full_count, record.full_percentage) for record in result.results] == [
        (5, 100.0),
        (0, 0.0),
    ]


def test_build_suppressed_survey_aggregates_adds_group_scope_rows() -> None:
    result = build_suppressed_survey_aggregates(
        config=_config(),
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"]),
            _response(participant_id=USER_2, option_slug_ids=["a"]),
            _response(participant_id=USER_3, option_slug_ids=["a"]),
            _response(participant_id=USER_4, option_slug_ids=["a"]),
            _response(participant_id=USER_5, option_slug_ids=["a"]),
        ],
        group_memberships=[
            SurveyAggregateGroupMembership(
                candidate_id=10,
                group_id=20,
                participant_keys=frozenset({USER_1, USER_2}),
            )
        ],
    )

    group_rows = [
        record
        for record in result.results
        if record.scope == SurveyAggregateScopeEnum.opinion_group
    ]
    assert len(group_rows) == 2
    assert {record.candidate_id for record in group_rows} == {10}
    assert {record.group_id for record in group_rows} == {20}
    assert {record.suppression_reason for record in group_rows} == {
        SurveyAggregateSuppressionReasonEnum.cluster_deductive_disclosure
    }


def test_build_suppressed_survey_aggregates_excludes_withdrawn_and_stale_answers() -> None:
    result = build_suppressed_survey_aggregates(
        config=_config(),
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"], withdrawn=True),
            _response(participant_id=USER_2, option_slug_ids=["a"], semantic_version=1),
            _response(participant_id=USER_3, option_slug_ids=["b"]),
        ],
        group_memberships=[],
    )

    assert [record.suppressed_count for record in result.results] == [None, None]
    assert [record.full_count for record in result.results] == [0, 1]
    assert {record.is_suppressed for record in result.results} == {True}


def test_recounts_closing_choices_for_new_groups_without_account_ids() -> None:
    config = _config()
    answers = prepare_survey_choice_answers(
        config=config,
        responses=[
            _response(participant_id=USER_1, option_slug_ids=["a"]),
            _response(participant_id=USER_2, option_slug_ids=["b"]),
            _response(participant_id=USER_3, option_slug_ids=["a"], withdrawn=True),
            _response(participant_id=USER_4, option_slug_ids=["a"], semantic_version=1),
            _response(participant_id=USER_5, option_slug_ids=["b"]),
        ],
        participant_key_for={USER_1: 0, USER_2: 1, USER_3: 2, USER_4: 3}.get,
    )
    assert answers == [
        SurveyChoiceAnswer(participant_key=0, question_slug_id="q1", option_slug_ids=("a",)),
        SurveyChoiceAnswer(participant_key=1, question_slug_id="q1", option_slug_ids=("b",)),
    ]

    result = build_suppressed_survey_choice_aggregates(
        questions=config.questions,
        answers=answers,
        group_memberships=[
            SurveyAggregateGroupMembership(
                candidate_id=9, group_id=10, participant_keys=frozenset({0})
            ),
            SurveyAggregateGroupMembership(
                candidate_id=9, group_id=11, participant_keys=frozenset({1, 2, 3})
            ),
        ],
    )
    assert [(row.group_id, row.full_count, row.suppressed_count) for row in result.results] == [
        (None, 1, None),
        (None, 1, None),
        (10, 1, None),
        (10, 0, None),
        (11, 0, None),
        (11, 1, None),
    ]
