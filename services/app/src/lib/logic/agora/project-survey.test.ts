import { expect, test } from "vitest";

import {
  finalizeSurveyEdit,
  type ProjectSurveyQuestion,
  projectSurveySchema,
} from "../../../../../shared/src/projectSurvey.js";
import {
  isProjectSurveyAnswerComplete,
  retainsSurveyCompletion,
} from "./project-survey.js";

const question = {
  id: crypto.randomUUID(),
  prompt: "Which activities interest you?",
  options: ["Reading", "Cycling", "Cooking", "Walking"].map((label) => ({
    id: crypto.randomUUID(),
    label,
  })),
  required: false,
  multiple: true,
  minSelections: 2,
  maxSelections: 3,
  isPublicAggregateSuppressionEnabled: true,
} satisfies ProjectSurveyQuestion;

test("saved options must have distinct IDs and labels, ignoring surrounding whitespace and case", () => {
  const [first, second, ...rest] = question.options;
  for (const duplicate of [
    { ...second, id: first.id },
    { ...second, label: ` ${first.label.toUpperCase()} ` },
  ]) {
    const result = projectSurveySchema.safeParse({
      questions: [{ ...question, options: [first, duplicate, ...rest] }],
    });
    expect(result.success).toBe(false);
  }
});

test("dropping a question or making it optional does not require another walkthrough; adding it back does", () => {
  const removed = { ...question, id: crypto.randomUUID() };
  const previous = { questions: [{ ...question, required: true }, removed] };
  const reduced = { questions: [question] };
  expect(retainsSurveyCompletion({ previous, next: reduced })).toBe(true);
  expect(
    retainsSurveyCompletion({
      previous: reduced,
      next: { questions: [question, removed] },
    }),
  ).toBe(false);
  expect(
    retainsSurveyCompletion({
      previous: reduced,
      next: { questions: [{ ...question, required: true }] },
    }),
  ).toBe(false);
});

test("staged option invalidation advances the question once, and reverting the wording clears it", () => {
  const [first, ...others] = question.options;
  const confirmedSurvey = { questions: [question] };
  const staged = finalizeSurveyEdit({
    confirmedSurvey,
    survey: {
      questions: [
        {
          ...question,
          options: [
            ...others,
            { ...first, label: "Running", semanticVersion: 2 },
          ],
        },
      ],
    },
  });
  expect(staged.questions[0]?.semanticVersion).toBe(2);
  expect(staged.questions[0]?.promptSemanticVersion).toBeUndefined();
  expect(staged.questions[0]?.options.at(-1)?.semanticVersion).toBe(2);
  expect(staged.questions[0]?.options[0]?.semanticVersion).toBeUndefined();
  expect(finalizeSurveyEdit({ confirmedSurvey, survey: staged })).toEqual(
    staged,
  );
  expect(
    finalizeSurveyEdit({
      confirmedSurvey,
      survey: {
        questions: [
          {
            ...question,
            options: [{ ...first, semanticVersion: 2 }, ...others],
          },
        ],
      },
    }),
  ).toEqual(confirmedSurvey);
});

test("changing selection limits invalidates a question without a wording change", () => {
  const updated = finalizeSurveyEdit({
    confirmedSurvey: { questions: [question] },
    survey: { questions: [{ ...question, maxSelections: 2 }] },
  });
  expect(updated.questions[0]?.semanticVersion).toBe(2);
});

test("new questions and options start without borrowed revision history", () => {
  const [first, ...others] = question.options;
  const replacement = { ...first, id: crypto.randomUUID(), semanticVersion: 8 };
  const [existing, added] = finalizeSurveyEdit({
    confirmedSurvey: { questions: [question] },
    survey: {
      questions: [
        { ...question, options: [replacement, ...others] },
        {
          ...question,
          id: crypto.randomUUID(),
          semanticVersion: 9,
          promptSemanticVersion: 6,
          options: [replacement, ...others],
        },
      ],
    },
  }).questions;
  expect(existing.semanticVersion).toBe(2);
  expect(existing.options[0].semanticVersion).toBeUndefined();
  expect(added.semanticVersion).toBeUndefined();
  expect(added.promptSemanticVersion).toBeUndefined();
  expect(added.options[0].semanticVersion).toBeUndefined();
});

test("an optional question can be unanswered, but any answer must respect both selection limits", () => {
  expect(
    [0, 1, 2, 3, 4].map((count) =>
      isProjectSurveyAnswerComplete({
        question,
        selectedOptionIds: question.options.slice(0, count).map(({ id }) => id),
      }),
    ),
  ).toEqual([true, false, true, true, false]);
  expect(
    isProjectSurveyAnswerComplete({
      question: { ...question, required: true },
      selectedOptionIds: [],
    }),
  ).toBe(false);
});

test.each([
  { minSelections: 0 },
  { minSelections: 1.5 },
  { maxSelections: 1 },
  { maxSelections: 5 },
  { multiple: false },
])("restricts saved selection limits to possible answers: %o", (overrides) => {
  expect(
    projectSurveySchema.safeParse({
      questions: [{ ...question, ...overrides }],
    }).success,
  ).toBe(false);
});
