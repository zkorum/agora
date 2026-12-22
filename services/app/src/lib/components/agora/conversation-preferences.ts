import { replaceEqualDeep } from "@tanstack/svelte-query";

import type { ParticipationSettings } from "#lib/api/published-mapping-setup.js";
import * as m from "#lib/paraglide/messages.js";
import { emailUpdateSettingsIssue } from "$logic/agora/draft-settings-review.js";

type Preferences = ParticipationSettings["preferences"];
export function closingExpandsVisibility({
  directoryVisibility,
  isIndexed,
  shareWhenClosed = true,
}: Partial<
  Pick<Preferences, "isIndexed" | "shareWhenClosed"> &
    Pick<ParticipationSettings["defaults"], "directoryVisibility">
>) {
  if (directoryVisibility === undefined || isIndexed === undefined) return;
  return shareWhenClosed && (directoryVisibility === "unlisted" || !isIndexed);
}

export function preferenceChanges({
  expected,
  changes,
}: {
  expected: Preferences;
  changes: Partial<Preferences>;
}) {
  const {
    language,
    isIndexed,
    shareWhenClosed,
    conversationEmailUpdateEnabledOverride: email,
  } = changes;
  return {
    ...(language &&
      replaceEqualDeep(expected.language, language) !== expected.language && {
        language,
      }),
    ...(isIndexed !== undefined &&
      isIndexed !== expected.isIndexed && { isIndexed }),
    ...(shareWhenClosed !== undefined &&
      shareWhenClosed !== (expected.shareWhenClosed ?? true) && {
        shareWhenClosed,
      }),
    ...(email !== undefined &&
      email !== expected.conversationEmailUpdateEnabledOverride && {
        conversationEmailUpdateEnabledOverride: email,
      }),
  };
}

export function conversationEmailIssue(
  input: Parameters<typeof emailUpdateSettingsIssue>[0],
) {
  const issue = emailUpdateSettingsIssue(input);
  if (issue === "email-verification")
    return m.email_updates_require_verification();
  if (issue === "contact") return m.conversation_settings_contact();
}

export function publishedEmailIssue({
  current,
  choice,
  changes,
}: {
  current: ParticipationSettings;
  choice: ParticipationSettings["choice"];
  changes: Partial<Preferences> | undefined;
}) {
  return conversationEmailIssue({
    current: { ...current.preferences, participation: current.choice },
    next: { ...current.preferences, ...changes, participation: choice },
    defaults: current.defaults,
    projectParticipationMode: current.projectParticipationMode,
  });
}
