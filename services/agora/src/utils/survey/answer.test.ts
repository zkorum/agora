import type {
  SurveyAnswerDraft,
  SurveyQuestionFormItem,
} from "src/shared/types/zod";
import { describe, expect, it } from "vitest";

import {
  areSurveyAnswersEqual,
  isSurveyAnswerSubmittable,
  normalizeSurveyAnswer,
} from "./answer";

function createChoiceQuestion(
  maxSelections: number
): Extract<SurveyQuestionFormItem, { questionType: "choice" }> {
  return {
    questionType: "choice",
    choiceDisplay: "list",
    questionSlugId: "question1",
    questionText: "How do you travel?",
    isRequired: true,
    isPublicAggregateSuppressionEnabled: false,
    displayOrder: 0,
    constraints: { type: "choice", minSelections: 1, maxSelections },
    options: [
      {
        optionSlugId: "option-a",
        optionText: "Other",
        displayOrder: 0,
      },
      {
        optionSlugId: "option-b",
        optionText: "Bicycle",
        displayOrder: 1,
      },
    ],
    isPassed: false,
    isStale: false,
    isMissingRequired: true,
    isCurrentAnswerValid: false,
    currentSemanticVersion: 1,
  };
}

describe("choice submissions", () => {
  it("validates text only on enabled, selected options and keeps the selection when text is cleared", () => {
    const question = createChoiceQuestion(2);
    question.options[0].allowsText = true;
    const draft = (value: string) =>
      normalizeSurveyAnswer({
        question,
        selectedSingleOptionSlugId: null,
        selectedMultiOptionSlugIds: ["option-a", "option-b"],
        optionTextValues: {
          "option-a": value,
          "option-b": "disabled",
          removed: "hidden",
        },
      });
    expect(draft(" Train ")?.optionTextValues).toEqual({ "option-a": "Train" });
    expect(draft(" ")).toEqual({
      questionType: "choice",
      optionSlugIds: ["option-a", "option-b"],
      optionTextValues: {},
    });
    expect(
      isSurveyAnswerSubmittable({ question, answer: draft("x".repeat(500)) })
    ).toBe(true);
    for (const value of ["x".repeat(501), "Bad\u0000input"]) {
      expect(
        isSurveyAnswerSubmittable({ question, answer: draft(value) })
      ).toBe(false);
    }
  });

  it.each([1, 2])(
    "submits a choice with a %i-selection limit",
    (maxSelections) => {
      const question = createChoiceQuestion(maxSelections);
      const answer = normalizeSurveyAnswer({
        question,
        selectedSingleOptionSlugId: "option-a",
        selectedMultiOptionSlugIds: ["option-a"],
        optionTextValues: {},
      });
      expect(answer).toEqual({
        questionType: "choice",
        optionSlugIds: ["option-a"],
      });
      expect(isSurveyAnswerSubmittable({ question, answer })).toBe(true);
    }
  );
});

describe("areSurveyAnswersEqual", () => {
  it("treats multi-choice answers with the same selections as equal regardless of order", () => {
    const left: SurveyAnswerDraft = {
      questionType: "choice",
      optionSlugIds: ["option-b", "option-a"],
    };
    const right: SurveyAnswerDraft = {
      questionType: "choice",
      optionSlugIds: ["option-a", "option-b"],
    };

    expect(areSurveyAnswersEqual({ left, right })).toBe(true);
  });

  it("keeps single-choice answers order-sensitive through their single selected option", () => {
    const left: SurveyAnswerDraft = {
      questionType: "choice",
      optionSlugIds: ["option-a"],
    };
    const right: SurveyAnswerDraft = {
      questionType: "choice",
      optionSlugIds: ["option-b"],
    };

    expect(areSurveyAnswersEqual({ left, right })).toBe(false);
  });
});
