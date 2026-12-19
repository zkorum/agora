import type { SurveyConfig } from "src/shared/types/zod";
import { describe, expect, it } from "vitest";

import {
  areSurveyConfigsEqual,
  buildSurveyConfigForSave,
  summarizeSurveyConfigChanges,
  surveyConfigForUpdate,
} from "./config";

function createChoiceSurveyConfig(): SurveyConfig {
  return {
    questions: [
      {
        questionType: "choice",
        choiceDisplay: "auto",
        isPublicAggregateSuppressionEnabled: false,
        questionText: "Pick one",
        isRequired: true,
        displayOrder: 0,
        constraints: {
          type: "choice",
          minSelections: 1,
          maxSelections: 1,
        },
        options: [
          { optionText: "A", displayOrder: 0 },
          { optionText: "B", displayOrder: 1 },
        ],
      },
    ],
  };
}

describe("buildSurveyConfigForSave", () => {
  it("sends a checkbox-only edit on the existing option and leaves untouched settings alone", () => {
    const original = createChoiceSurveyConfig();
    original.questions[0].options = [
      {
        optionSlugId: "bike",
        optionText: "Bike",
        displayOrder: 0,
        allowsText: false,
      },
      { optionSlugId: "other", optionText: "Other", displayOrder: 1 },
    ];
    const edited = structuredClone(original);
    const other = edited.questions[0].options[1];
    other.allowsText = true;
    expect(areSurveyConfigsEqual({ left: original, right: edited })).toBe(
      false
    );
    expect(
      summarizeSurveyConfigChanges({
        previousSurveyConfig: original,
        nextSurveyConfig: edited,
      })
    ).toMatchObject({
      updatedOptionCount: 1,
      addedOptionCount: 0,
      removedOptionCount: 0,
    });
    const update = surveyConfigForUpdate({ original, edited });
    expect(update.questions[0].options).toEqual([
      { optionSlugId: "bike", optionText: "Bike", displayOrder: 0 },
      {
        optionSlugId: "other",
        optionText: "Other",
        displayOrder: 1,
        allowsText: true,
      },
    ]);
    other.allowsText = false;
    expect(areSurveyConfigsEqual({ left: original, right: edited })).toBe(true);
    expect(
      surveyConfigForUpdate({ original: update, edited }).questions[0]
        .options[1].allowsText
    ).toBe(false);
  });

  it("rejects an added empty question instead of dropping the survey", () => {
    const surveyConfig = createChoiceSurveyConfig();
    surveyConfig.questions[0].questionText = "";

    expect(buildSurveyConfigForSave({ surveyConfig })).toMatchObject({
      success: false,
    });
  });

  it("rejects empty choice options", () => {
    const surveyConfig = createChoiceSurveyConfig();
    if (surveyConfig.questions[0].questionType !== "choice") {
      throw new Error("Expected choice question");
    }
    surveyConfig.questions[0].options[1].optionText = "";

    expect(buildSurveyConfigForSave({ surveyConfig })).toMatchObject({
      success: false,
    });
  });

  it("clamps maximum selections to the number of options", () => {
    const surveyConfig = createChoiceSurveyConfig();
    if (surveyConfig.questions[0].questionType !== "choice") {
      throw new Error("Expected choice question");
    }
    surveyConfig.questions[0].constraints.maxSelections = 4;

    const result = buildSurveyConfigForSave({ surveyConfig });

    expect(result.success).toBe(true);
    if (!result.success || result.surveyConfig === null) {
      throw new Error("Expected valid survey config");
    }
    const question = result.surveyConfig.questions[0];
    if (question.questionType !== "choice") {
      throw new Error("Expected choice question");
    }
    expect(question.constraints.maxSelections).toBe(2);
  });
});
