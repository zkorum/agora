import type { SurveyGateStatus } from "src/shared/types/zod";

import type { ConversationRequirementBannerTranslations } from "./ConversationRequirementBanner.i18n";

export interface RequirementBannerCopyState {
  hasSurvey: boolean;
  needsAuth: boolean;
  surveyGateStatus: SurveyGateStatus;
}

export interface RequirementBannerCopyKeys {
  titleKey: keyof ConversationRequirementBannerTranslations;
  messageKey: keyof ConversationRequirementBannerTranslations;
  buttonKey: keyof ConversationRequirementBannerTranslations;
}

export function resolveRequirementBannerCopy({
  hasSurvey,
  needsAuth,
  surveyGateStatus,
}: RequirementBannerCopyState): RequirementBannerCopyKeys {
  if (needsAuth) {
    return {
      titleKey: "requiredAccessTitle",
      messageKey: "requiredAccessMessage",
      buttonKey: "continueLabel",
    };
  }

  if (!hasSurvey) {
    return {
      titleKey: "surveyUnavailableTitle",
      messageKey: "surveyUnavailableTitle",
      buttonKey: "openSurveyLabel",
    };
  }

  if (surveyGateStatus === "not_started") {
    return {
      titleKey: "requiredSurveyTitle",
      messageKey: "requiredSurveyMessage",
      buttonKey: "startSurveyLabel",
    };
  }

  switch (surveyGateStatus) {
    case "complete_valid":
      return {
        titleKey: "surveyCompleteTitle",
        messageKey: "surveyUpToDateMessage",
        buttonKey: "reviewAnswersLabel",
      };
    case "needs_update":
      return {
        titleKey: "surveyUpdateTitle",
        messageKey: "surveyChangedMessage",
        buttonKey: "updateAnswersLabel",
      };
    case "in_progress":
      return {
        titleKey: "surveyInProgressTitle",
        messageKey: "surveyInProgressRequiredMessage",
        buttonKey: "continueSurveyLabel",
      };
    case "no_survey":
      return {
        titleKey: "surveyUnavailableTitle",
        messageKey: "surveyUnavailableTitle",
        buttonKey: "openSurveyLabel",
      };
  }
}
