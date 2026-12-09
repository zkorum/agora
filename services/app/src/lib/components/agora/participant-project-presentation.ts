import type { ParticipantProject } from "#lib/api/agora/participant-project.js";
import { getLocale } from "#lib/paraglide/runtime.js";

export function participantProjectContent(project: ParticipantProject) {
  const locale = getLocale().toLowerCase();
  const translation = project.contentLocalizations.find(
    (item) => item.languageCode.toLowerCase() === locale,
  );
  return {
    title: translation?.projectTitle.trim()
      ? translation.projectTitle
      : project.projectTitle,
    body: translation?.body.trim() ? translation.body : project.body,
  };
}
