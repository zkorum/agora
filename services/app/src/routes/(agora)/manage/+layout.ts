import { error } from "@sveltejs/kit";

import { manageRoute } from "$components/agora/management-navigation.js";

import {
  conversationLinkSlugIdSchema,
  projectSlugIdSchema,
} from "../../../../../shared/src/types/project-links.js";
import { shortSlugIdSchema } from "../../../../../shared/src/types/zod-slug-id.js";
import type { LayoutLoad } from "./$types.js";

export const load: LayoutLoad = ({ route, params }) => {
  // Reject malformed bookmarks before signing in or probing draft methods.
  if (
    (params.projectSlugId !== undefined &&
      !projectSlugIdSchema.safeParse(params.projectSlugId).success) ||
    (params.draftSlugId !== undefined &&
      !shortSlugIdSchema.safeParse(params.draftSlugId).success) ||
    (params.conversationSlugId !== undefined &&
      !conversationLinkSlugIdSchema.safeParse(params.conversationSlugId)
        .success)
  )
    error(404);
  return route.id === manageRoute ? {} : { requiredIdentity: "registered" };
};
