import { error } from "@sveltejs/kit";

import * as m from "#lib/paraglide/messages.js";

import type { PageLoad } from "./$types.js";

export const load = (async ({ parent }) => {
  const { conversation, status } = await parent();
  if (status === 404) error(404, m.participant_conversation_not_found());
  return { initial: conversation ?? { kind: "client-navigation" as const } };
}) satisfies PageLoad;
