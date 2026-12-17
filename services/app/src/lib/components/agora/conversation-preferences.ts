import { replaceEqualDeep } from "@tanstack/svelte-query";

import type { ParticipationSettings } from "#lib/api/published-mapping-setup.js";

type Preferences = ParticipationSettings["preferences"];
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
    conversationEmailUpdateEnabledOverride: email,
  } = changes;
  return {
    ...(language &&
      replaceEqualDeep(expected.language, language) !== expected.language && {
        language,
      }),
    ...(isIndexed !== undefined &&
      isIndexed !== expected.isIndexed && { isIndexed }),
    ...(email !== undefined &&
      email !== expected.conversationEmailUpdateEnabledOverride && {
        conversationEmailUpdateEnabledOverride: email,
      }),
  };
}

export function missingContact({
  changes,
  defaults,
}: {
  changes: Partial<Preferences> | undefined;
  defaults: ParticipationSettings["defaults"];
}) {
  const email = changes?.conversationEmailUpdateEnabledOverride;
  return (
    email !== undefined &&
    (email ?? defaults.emailUpdatesEnabled) &&
    !defaults.hasContactEmail
  );
}
