import * as m from "#lib/paraglide/messages.js";
import type { ParticipantSurveyScope } from "$state/agora/participant-surveys.svelte.js";

export function participantSurveyHeading({
  scope,
  isFirstQuestion,
}: {
  scope: ParticipantSurveyScope;
  isFirstQuestion: boolean;
}) {
  if (isFirstQuestion)
    return {
      title: m.participant_survey_welcome_title(),
      intro: m.participant_survey_welcome_intro(),
    };
  return {
    title:
      scope === "project"
        ? m.participant_survey_project_questions()
        : m.participant_survey_activity_questions(),
  };
}
