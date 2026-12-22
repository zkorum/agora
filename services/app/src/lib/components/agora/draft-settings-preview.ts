import type {
  DraftSettingsEdit,
  DraftSettingsSnapshot,
} from "$state/agora/draft-settings.js";

import { activitySurveyFromConfig } from "./activity-survey-config.js";

export function draftSettingsPreview({
  result,
  kept,
}: {
  result: DraftSettingsSnapshot;
  kept: DraftSettingsEdit | undefined;
}) {
  const choice = kept?.participation ?? result.settings.participation;
  const { conversationEmailUpdateEnabledOverride, shareWhenClosed } = {
    ...result.settings,
    ...kept?.preferences,
  };
  const { survey, displays } = activitySurveyFromConfig({
    source: kept?.survey ? kept.survey.submitted : result.settings.surveyConfig,
  });
  return {
    projectParticipationMode: result.projectParticipationMode,
    settings: {
      shareWhenClosed: shareWhenClosed ?? true,
      authentication:
        choice.participationModeSettingsSource === "conversation_override"
          ? choice.participationMode
          : undefined,
      emailUpdates:
        (conversationEmailUpdateEnabledOverride ??
        result.defaults.emailUpdatesEnabled)
          ? ("ask" as const)
          : ("off" as const),
      activitySurvey: survey,
    },
    displays,
    approval:
      kept?.approval === undefined
        ? result.settings.preModerationEnabledOverride
        : kept.approval,
  };
}
