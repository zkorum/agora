import type { Snippet } from "svelte";

import * as m from "#lib/paraglide/messages.js";
import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";

export type ConversationBadgeSnippet = Snippet<[kind: ConversationViewKind]>;

export const useCases = [
  {
    slug: "organizations",
    label: m.landing_organizations_label,
    description: m.landing_organizations_description,
    intro: m.landing_organizations_description,
    resource: "/resources/ai-charter-workshop",
  },
  {
    slug: "communities-and-events",
    label: m.landing_events_label,
    description: m.landing_events_description,
    intro: m.landing_events_intro,
  },
  {
    slug: "civic-engagement",
    label: m.landing_consultation_label,
    description: m.landing_consultation_description,
    intro: m.landing_civic_intro,
  },
  {
    slug: "policy-and-research",
    label: m.landing_policy_label,
    description: m.landing_policy_description,
    intro: m.landing_policy_intro,
  },
] as const;

export type UseCase = (typeof useCases)[number];
