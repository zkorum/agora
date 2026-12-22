import * as m from "#lib/paraglide/messages.js";

import type { ConversationViewKind } from "./view-types.js";

export const conversationKinds = {
  gathering: {
    tileColor: "bg-yellow-base",
    label: m.project_detail_gathering,
    shortDescription: m.project_detail_gathering_description,
  },
  polis: {
    tileColor: "bg-primary-base",
    label: m.project_detail_polis,
    shortDescription: m.project_detail_polis_description,
  },
  prioritizing: {
    tileColor: "bg-green-base",
    label: m.project_detail_prioritization,
    shortDescription: m.project_detail_prioritization_description,
  },
} satisfies Record<
  ConversationViewKind,
  {
    tileColor: string;
    label: () => string;
    shortDescription: () => string;
  }
>;
