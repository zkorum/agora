import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
import type { MappingDraftPreview } from "#lib/api/mapping-draft-preview.js";

import type { ParticipationMode } from "../../../../../shared/src/participationMode.js";
import type { ProjectSurvey } from "../../../../../shared/src/projectSurvey.js";
import { localSurveyId } from "./activity-survey-config.js";

export function practiceSurvey(
  survey: MappingDraftPreview["activitySurvey"],
): ProjectSurvey | undefined {
  if (!survey?.length) return undefined;
  let optionIndex = 0;
  return {
    questions: survey.map((question, index) => ({
      minSelections: 1 as const,
      ...question,
      id: localSurveyId({ kind: "question", index }),
      options: question.options.map(({ label, allowsText }) => ({
        id: localSurveyId({ kind: "option", index: optionIndex++ }),
        label,
        allowsText,
      })),
    })),
  };
}

export function practiceProject({
  project,
  authentication,
}: {
  project: Pick<
    MappingDraftPreview["project"],
    | "title"
    | "bannerGradient"
    | "bannerImageUrl"
    | "emailUpdatesEnabled"
    | "survey"
  >;
  authentication: ParticipationMode;
}): ParticipantProject {
  return {
    // The preview uses a local survey/preference key, never a project URL.
    projectSlug: "practice-preview",
    projectTitle: project.title,
    headerBackgroundImageSrc: project.bannerImageUrl,
    bannerGradient: project.bannerGradient,
    credits: [],
    authentication,
    emailUpdates: project.emailUpdatesEnabled ? "ask" : "off",
    survey: practiceSurvey(project.survey),
  };
}
