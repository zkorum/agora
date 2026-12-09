import civicLogo from "#lib/assets/agora/project-creation/civic-tomorrow.svg";
import civicCompactLogo from "#lib/assets/agora/project-detail/civic-tomorrow-compact.svg";
import type { ProjectOrganization } from "$logic/agora/project-creation.js";

import type { ExploreOrganization } from "../explore.js";

export const civicTomorrowOrganization: ProjectOrganization = {
  organizationSlug: "civic-tomorrow",
  name: "Civic Tomorrow Collective",
  initials: "CTC",
  logo: { src: civicLogo, compactSrc: civicCompactLogo, tone: "coral" },
};
export const riversideTrustOrganization: ProjectOrganization = {
  organizationSlug: "riverside-trust",
  name: "Riverside Trust",
  initials: "RT",
};

export const riverside = {
  ...riversideTrustOrganization,
  about:
    "Residents and local groups working together on streets, parks and neighbourhood services.",
  website: "https://example.org/",
};
export const civic = {
  organizationSlug: civicTomorrowOrganization.organizationSlug,
  name: civicTomorrowOrganization.name,
  initials: civicTomorrowOrganization.initials,
  image: civicLogo,
  tone: "coral",
  about:
    "A civic association connecting residents, schools and community groups.",
} satisfies ExploreOrganization;
export const harbour = {
  organizationSlug: "harbour-energy",
  name: "Harbour Energy Co-op",
  initials: "HE",
  about:
    "A community-owned cooperative helping neighbourhoods shape their energy future.",
};
export const trail = {
  organizationSlug: "valley-trails",
  name: "Valley Trails Association",
  initials: "VT",
  about: "Community stewardship of local walking trails.",
};
