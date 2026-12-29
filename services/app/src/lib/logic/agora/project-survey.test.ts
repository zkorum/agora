import { expect, test } from "vitest";

import {
  finalizeSurveyEdit,
  type ProjectSurveyQuestion,
  projectSurveySchema,
} from "../../../../../shared/src/projectSurvey.js";
import {
  isProjectSurveyAnswerComplete,
  projectSurveyEditImpact,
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
  expect(projectSurveyEditImpact({ previous, next: reduced })).toEqual({
    required: [],
    optional: [],
    removed: [removed.prompt],
    clearedWriteIns: [],
  });
  expect(
    projectSurveyEditImpact({
      previous: reduced,
      next: { questions: [question, removed] },
    }),
  ).toEqual({
    required: [],
    optional: [removed.prompt],
    removed: [],
    clearedWriteIns: [],
  });
  expect(
    projectSurveyEditImpact({
      previous: reduced,
      next: { questions: [{ ...question, required: true }] },
    }),
  ).toEqual({
    required: [question.prompt],
    optional: [],
    removed: [],
    clearedWriteIns: [],
  });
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
            { ...first, label: "Running", textChangeIsSemantic: true },
          ],
        },
      ],
    },
  });
  expect(staged.questions[0]?.semanticVersion).toBe(2);
  expect(staged.questions[0]?.textChangeIsSemantic).toBeUndefined();
  expect(staged.questions[0]?.options.at(-1)?.textChangeIsSemantic).toBe(true);
  expect(staged.questions[0]?.options[0]?.textChangeIsSemantic).toBeUndefined();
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
            options: [{ ...first, textChangeIsSemantic: true }, ...others],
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
  const replacement = {
    ...first,
    id: crypto.randomUUID(),
    textChangeIsSemantic: true,
  };
  const [existing, added] = finalizeSurveyEdit({
    confirmedSurvey: { questions: [question] },
    survey: {
      questions: [
        { ...question, options: [replacement, ...others] },
        {
          ...question,
          id: crypto.randomUUID(),
          semanticVersion: 9,
          textChangeIsSemantic: true,
          options: [replacement, ...others],
        },
      ],
    },
  }).questions;
  expect(existing.semanticVersion).toBe(2);
  expect(existing.options[0].textChangeIsSemantic).toBeUndefined();
  expect(added.semanticVersion).toBeUndefined();
  expect(added.textChangeIsSemantic).toBeUndefined();
  expect(added.options[0].textChangeIsSemantic).toBeUndefined();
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
