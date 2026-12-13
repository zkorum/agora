import * as m from "#lib/paraglide/messages.js";

export function emailUpdateDescription(scope: "project" | "conversation") {
  return [
    scope === "project"
      ? m.participant_email_project()
      : m.participant_email_conversation(),
    m.participant_email_updates_optional(),
  ].join(" · ");
}
