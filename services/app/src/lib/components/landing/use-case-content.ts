import { landingCopy } from "$components/landing/landing-copy.js";


export const useCases = [
  {
    slug: "organizations",
    label: () => landingCopy.landing_organizations_label,
    description: () => landingCopy.landing_organizations_description,
    resource: "/resources/ai-charter-workshop",
  },
  {
    slug: "communities-and-events",
    label: () => landingCopy.landing_events_label,
    description: () => landingCopy.landing_events_description,
  },
  {
    slug: "civic-engagement",
    label: () => landingCopy.landing_consultation_label,
    description: () => landingCopy.landing_consultation_description,
  },
  {
    slug: "policy-and-research",
    label: () => landingCopy.landing_policy_label,
    description: () => landingCopy.landing_policy_description,
  },
] as const;

export type UseCase = (typeof useCases)[number];
