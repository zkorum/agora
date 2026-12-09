import { expect, test } from "vitest";

import { participantSurveyVisibility } from "$logic/agora/polis-survey-visibility.js";
import type { SurveyAnalysisQuestion } from "$logic/agora/survey-analysis.js";
import { surveyObservations } from "$logic/agora/survey-observations.js";

import type { ProjectSurveyQuestion } from "../../../../../../shared/src/projectSurvey.js";

const question: ProjectSurveyQuestion = {
  id: "journey",
  prompt: "How do you travel?",
  options: [
    { id: "walk", label: "Walk" },
    { id: "cycle", label: "Cycle" },
  ],
  isPublicAggregateSuppressionEnabled: true,
  required: false,
  multiple: false,
  minSelections: 1,
};
const frame: SurveyAnalysisQuestion = {
  id: question.id,
  title: question.prompt,
  choices: ["Walk", "Cycle"],
  counts: [5, 6],
};

test("activity survey percentages count people when an answer can include multiple choices", () => {
  const [result] = surveyObservations({
    survey: [{ ...frame, counts: [3, 2], respondentCount: 4 }],
    group: undefined,
    visibility: () => "full",
  });
  expect(result).toMatchObject({
    kind: "available",
    total: 4,
    answers: [
      { label: "Walk", count: 3, percent: 75 },
      { label: "Cycle", count: 2, percent: 50 },
    ],
  });
});

test("a participant report omits unconfigured, ambiguous and mismatched frame questions", () => {
  const mismatched = { ...frame, choices: ["Cycle", "Walk"] };
  for (const [configured, observation] of [
    [[], frame],
    [[question, question], frame],
    [[question], mismatched],
    [[{ ...question, semanticVersion: 2 }], frame],
    [[question], { ...frame, id: "retired" }],
  ] as const) {
    expect(
      surveyObservations({
        visibility: participantSurveyVisibility(configured),
        survey: [observation],
        group: undefined,
      }),
    ).toEqual([]);
  }
});

test("small-count protection applies to the selected checkpoint and group, without disclosing a total", () => {
  const visibility = participantSurveyVisibility([question]);
  function read({
    counts,
    groupCounts,
  }: {
    counts: number[];
    groupCounts?: number[];
  }) {
    return surveyObservations({
      survey: [{ ...frame, counts }],
      visibility,
      group: groupCounts && { surveyCounts: { [frame.id]: groupCounts } },
    })[0];
  }
  const hidden = {
    id: frame.id,
    title: frame.title,
    kind: "suppressed",
  };
  expect(read({ counts: [20, 1] })).toEqual(hidden);
  expect(read({ counts: [20, 10], groupCounts: [5, 4] })).toEqual(hidden);
  expect(read({ counts: [20, 1], groupCounts: [5, 0] })).toMatchObject({
    kind: "available",
    total: 5,
  });
  expect(
    surveyObservations({
      survey: [{ ...frame, counts: [1, 0] }],
      group: undefined,
      visibility: participantSurveyVisibility([
        { ...question, isPublicAggregateSuppressionEnabled: false },
      ]),
    })[0],
  ).toMatchObject({ kind: "available", total: 1 });
});
