import { expect, test } from "vitest";

import { projectSurveysMatch } from "$logic/agora/project-survey.js";

import {
  finalizeSurveyEdit,
  SurveyPrivacyProtectionError,
} from "../../../../../shared/src/projectSurvey.js";
import { surveyImpact } from "../../../../../shared/src/surveyChoice.js";
import { draftSurveyField } from "./activity-survey-config.js";

type Config = NonNullable<Parameters<typeof draftSurveyField>[0]["source"]>;
const protectedQuestion: Config["questions"][number] = {
  questionSlugId: "place",
  questionText: "Where?",
  questionType: "choice",
  choiceDisplay: "list",
  displayOrder: 0,
  isRequired: false,
  isPublicAggregateSuppressionEnabled: true,
  constraints: { type: "choice", minSelections: 1, maxSelections: 1 },
  options: [
    { optionSlugId: "north", displayOrder: 0, optionText: "North" },
    { optionSlugId: "south", displayOrder: 1, optionText: "South" },
  ],
};

test("applying an unchanged survey with write-ins disabled leaves it clean", () => {
  const field = draftSurveyField({
    source: {
      questions: [
        {
          ...protectedQuestion,
          options: protectedQuestion.options.map((option) => ({
            ...option,
            allowsText: false,
          })),
        },
      ],
    },
  });
  if (!field.survey) throw new Error("Missing survey");
  const survey = finalizeSurveyEdit({
    survey: field.survey,
    confirmedSurvey: field.confirmedSurvey,
  });
  expect(projectSurveysMatch({ from: field.confirmedSurvey, to: survey })).toBe(
    true,
  );
});

const questionWithWriteIns = {
  ...protectedQuestion,
  options: [
    { ...protectedQuestion.options[0], allowsText: true },
    protectedQuestion.options[1],
  ],
};

test("retiring a conversation survey preserves write-ins, removing a question clears them", () => {
  const previous = [questionWithWriteIns];
  const next = [{ ...protectedQuestion, questionSlugId: "other" }];
  expect(
    surveyImpact({ scope: "conversation", previous, next: [] }).clearedWriteIns,
  ).toEqual([]);
  expect(
    surveyImpact({ scope: "conversation", previous, next }).clearedWriteIns,
  ).toEqual(["Where? — North"]);
  expect(
    surveyImpact({ scope: "project", previous, next: [] }).clearedWriteIns,
  ).toEqual(["Where? — North"]);
});

test("disabling a saved write-in sends false and warns without invalidating selections", () => {
  const previous = [questionWithWriteIns];
  const field = draftSurveyField({ source: { questions: previous } });
  if (!field.survey) throw new Error("Missing survey");
  const edited = structuredClone(field.survey);
  edited.questions[0].options[0].allowsText = false;
  const survey = finalizeSurveyEdit({
    survey: edited,
    confirmedSurvey: field.confirmedSurvey,
  });
  const staged = field.stage({ survey, displays: field.displays });
  if (!staged?.submitted) throw new Error("Missing edit");
  expect(staged.submitted.questions[0].options[0].allowsText).toBe(false);
  expect(
    surveyImpact({
      scope: "conversation",
      previous,
      next: staged.submitted.questions,
    }),
  ).toEqual({
    clearedWriteIns: ["Where? — North"],
    required: [],
    optional: [],
    removed: [],
  });
});

test("switching a saved single choice to multiple does not carry over a limit of one", () => {
  const field = draftSurveyField({
    source: { questions: [protectedQuestion] },
  });
  if (!field.survey) throw new Error("Missing survey");
  const staged = field.stage({
    displays: field.displays,
    survey: { questions: [{ ...field.survey.questions[0], multiple: true }] },
  });
  expect(staged?.submitted?.questions[0].constraints).toEqual({
    type: "choice",
    minSelections: 1,
  });
});

test.each([undefined, "place"])(
  "reopening a reordered survey preserves privacy and allows undoing semantic edits (%s)",
  (questionSlugId) => {
    const source: Config = {
      questions: [
        { ...protectedQuestion, questionSlugId },
        {
          ...protectedQuestion,
          questionSlugId: "season",
          questionText: "When?",
          isPublicAggregateSuppressionEnabled: false,
          displayOrder: 1,
          options: [
            { displayOrder: 0, optionText: "Summer" },
            { displayOrder: 1, optionText: "Winter" },
          ],
        },
      ],
    };
    const field = draftSurveyField({ source });
    if (!field.survey) throw new Error("Missing survey");
    const [where, when] = field.survey.questions;
    const [north, south] = where.options;
    const staged = field.stage({
      displays: field.displays,
      survey: {
        questions: [
          when,
          {
            ...where,
            prompt: "Destination?",
            textChangeIsSemantic: true,
            options: [
              { ...south, label: "East", textChangeIsSemantic: true },
              north,
            ],
          },
        ],
      },
    });
    const reopened = draftSurveyField({ source, staged });
    if (!reopened.survey) throw new Error("Missing edited survey");
    const [season, destination] = reopened.survey.questions;
    expect(season.id).toBe(when.id);
    expect(destination).toMatchObject({
      id: where.id,
      textChangeIsSemantic: true,
      options: [{ id: south.id, textChangeIsSemantic: true }, { id: north.id }],
    });
    expect(() =>
      finalizeSurveyEdit({
        confirmedSurvey: reopened.confirmedSurvey,
        survey: {
          questions: [
            season,
            { ...destination, isPublicAggregateSuppressionEnabled: false },
          ],
        },
      }),
    ).toThrow(SurveyPrivacyProtectionError);
    destination.textChangeIsSemantic = undefined;
    destination.options[0].textChangeIsSemantic = undefined;
    const survey = finalizeSurveyEdit({
      survey: reopened.survey,
      confirmedSurvey: reopened.confirmedSurvey,
    });
    const next = reopened.stage({ survey, displays: reopened.displays });
    expect(next?.submitted?.questions[1]).toMatchObject({
      questionSlugId,
      textChangeIsSemantic: undefined,
      isPublicAggregateSuppressionEnabled: true,
      options: [
        { optionSlugId: "south", textChangeIsSemantic: undefined },
        { optionSlugId: "north" },
      ],
    });
  },
);
