import { error, redirect } from "@sveltejs/kit";
import { z } from "zod";

import { participantConversationHref } from "$logic/agora/participant-paths.js";

import {
  conversationLinkSlugIdSchema,
  projectAddressSchema,
} from "../../../../../../../../shared/src/types/project-links.js";
import type { PageLoad } from "./$types.js";

const activity = z.object({
  conversationSlugId: conversationLinkSlugIdSchema,
  projectAddress: projectAddressSchema.optional(),
});

// Vue step URLs can outlive the original viewer, survey or verification.
// Start at the activity; the next participant action checks admission afresh.
export const load: PageLoad = ({ params }) => {
  const target = activity.safeParse(params);
  if (!target.success) error(404);
  redirect(
    307,
    participantConversationHref({
      conversationSlugId: target.data.conversationSlugId,
      publicSlug: target.data.projectAddress,
    }),
  );
};
