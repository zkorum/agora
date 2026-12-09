import { describe, expect, it } from "vitest";

import { resolveRequirementBannerCopy } from "./conversationRequirementBannerLogic";

describe("resolveRequirementBannerCopy", () => {
  it("shows ordinary survey copy without retired ticket verification", () => {
    expect(
      resolveRequirementBannerCopy({
        hasSurvey: true,
        needsAuth: false,
        surveyGateStatus: "not_started",
      })
    ).toEqual({
      titleKey: "requiredSurveyTitle",
      messageKey: "requiredSurveyMessage",
      buttonKey: "startSurveyLabel",
    });
  });

  it("uses requirement-first copy when a survey also needs account verification", () => {
    expect(
      resolveRequirementBannerCopy({
        hasSurvey: true,
        needsAuth: true,
        surveyGateStatus: "not_started",
      })
    ).toEqual({
      titleKey: "requiredAccessTitle",
      messageKey: "requiredAccessMessage",
      buttonKey: "continueLabel",
    });
  });

  it("keeps account verification before the survey", () => {
    expect(
      resolveRequirementBannerCopy({
        hasSurvey: true,
        needsAuth: true,
        surveyGateStatus: "not_started",
      })
    ).toEqual({
      titleKey: "requiredAccessTitle",
      messageKey: "requiredAccessMessage",
      buttonKey: "continueLabel",
    });
  });

  it("requires the survey before participation", () => {
    expect(resolveRequirementBannerCopy({hasSurvey: true, needsAuth: false, surveyGateStatus: "not_started"})).toMatchObject({titleKey: "requiredSurveyTitle", buttonKey: "startSurveyLabel"});
  });
});
