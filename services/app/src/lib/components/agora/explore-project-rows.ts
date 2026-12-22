import type { ExploreProjectCard } from "#lib/api/explore-projects.js";
import * as m from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";
import { participantProjectHref } from "$logic/agora/participant-paths.js";

export const projectShelfTitle = {
  active: m.explore_active,
  newest: m.explore_new,
};

export function exploreProjectRows(
  pages: readonly ({ projects: ExploreProjectCard[] } | null)[] = [],
) {
  const cards = new Map<string, ExploreProjectCard>();
  for (const page of pages)
    for (const card of page?.projects ?? []) cards.set(card.publicSlug, card);
  const names = new Intl.ListFormat(getLocale());
  return [...cards.values()].map((card) => ({
    translation: card.translation,
    sourceVersion: card.sourceVersion,
    href: participantProjectHref(card.publicSlug),
    createdAt: card.createdAt,
    weeklyParticipantCount: card.weeklyParticipantCount,
    credits: card.credits.map((credit) => ({
      role: credit.role,
      name: credit.displayName,
      organizationHandle: credit.organizationHandle,
      organizationSlugId: credit.organizationSlugId,
      websiteUrl: credit.websiteUrl,
      image: credit.imageUrl,
    })),
    project: {
      id: card.publicSlug,
      title: card.title,
      description: card.description ?? "",
      organization: names.format(
        card.credits.map(({ displayName }) => displayName),
      ),
      coverImageSrc: card.imageUrl,
      bannerGradient: card.bannerGradient,
      conversationCount: card.conversationCount,
    },
  }));
}
