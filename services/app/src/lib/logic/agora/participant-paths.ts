import { type Locale, localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";
import type { PageRouteId, RouteId } from "$app/types";

const projectRoute = "/(agora)/project/[projectAddress]" satisfies PageRouteId;
const conversationRoute =
  "/(agora)/conversation/[conversationSlugId]" satisfies PageRouteId;
const brandedConversationRoute =
  "/(agora)/project/[projectAddress]/conversation/[conversationSlugId]" satisfies PageRouteId;
const embedRoute =
  "/(agora)/conversation/[conversationSlugId]/embed" satisfies PageRouteId;

export function isEmbedRoute(id: RouteId | null) {
  return id === embedRoute;
}

export function participantEmbedHref({
  conversationSlugId,
  locale,
}: {
  conversationSlugId: string;
  locale?: Locale;
}) {
  return localizeHref(resolve(embedRoute, { conversationSlugId }), { locale });
}

export function isParticipantRoute(id: RouteId | null) {
  return (
    isEmbedRoute(id) ||
    id === projectRoute ||
    id === brandedConversationRoute ||
    id === conversationRoute
  );
}

export function exploreHref() {
  return localizeHref(resolve("/(agora)/explore"));
}

export type ExploreSearchTab = "all" | "projects" | "organizations";
const shelfRoutes = {
  active: "/(agora)/explore/active",
  newest: "/(agora)/explore/new",
  organizations: "/(agora)/explore/organizations",
} as const satisfies Record<string, PageRouteId>;
export type ExploreShelf = keyof typeof shelfRoutes;
export const exploreShelves = [
  "active",
  "newest",
  "organizations",
] as const satisfies readonly ExploreShelf[];
export function shelfForRoute(id: RouteId | null) {
  return exploreShelves.find((shelf) => shelfRoutes[shelf] === id);
}
export type ExplorePreviewSize = 2 | 4;
export function newShelfPreviewSize(value: string | null): ExplorePreviewSize {
  return value === "2" ? 2 : 4;
}
export function exploreShelfHref({
  shelf,
  previewSize,
  organizationQuery,
}: {
  shelf: ExploreShelf;
  previewSize?: ExplorePreviewSize;
  organizationQuery?: string;
}) {
  const href = localizeHref(resolve(shelfRoutes[shelf]));
  if (shelf === "organizations" && organizationQuery)
    return `${href}?${new URLSearchParams({ q: organizationQuery })}`;
  return shelf === "newest" && previewSize === 2 ? `${href}?previews=2` : href;
}
export interface ExploreShelfVisit {
  shelf: ExploreShelf;
  pages: number;
  top: number;
  previewSize?: ExplorePreviewSize;
  organizationQuery?: string;
  landingTop?: number;
  start?: { locale: string; token: string };
}
export type ExploreOrigin =
  "discovery" | { query: string; tab: ExploreSearchTab } | ExploreShelfVisit;

export function exploreSearchTab(value: string | null): ExploreSearchTab {
  return value === "projects" || value === "organizations" ? value : "all";
}

export function exploreSearchQuery(url: {
  searchParams: Pick<URLSearchParams, "get">;
}) {
  return (url.searchParams.get("q") ?? "").slice(0, 200).trim();
}

export function exploreSearchHref({
  query,
  tab,
}: {
  query: string;
  tab: ExploreSearchTab;
}) {
  return `${localizeHref(resolve("/(agora)/explore/search"))}?${new URLSearchParams({ q: query, tab })}`;
}

export function exploreOrganizationHref(organizationSlug: string) {
  return localizeHref(
    resolve("/(agora)/explore/organizations/[organizationSlug]", {
      organizationSlug,
    }),
  );
}

type HistoryTab = "activities" | "projects";

export function historyHref(tab: HistoryTab = "activities") {
  const href = localizeHref(resolve("/(agora)/history"));
  return tab === "projects" ? `${href}?tab=projects` : href;
}

export function participantProjectHref(projectAddress: string) {
  return localizeHref(resolve(projectRoute, { projectAddress }));
}

export function participantConversationHref({
  publicSlug,
  conversationSlugId,
  locale,
}: {
  publicSlug?: string;
  conversationSlugId: string;
  locale?: Locale;
}) {
  return localizeHref(
    publicSlug
      ? resolve(brandedConversationRoute, {
          projectAddress: publicSlug,
          conversationSlugId,
        })
      : resolve(conversationRoute, { conversationSlugId }),
    { locale },
  );
}

export function participantHistoryTarget({
  conversationSlugId,
  projectAddress,
}: {
  conversationSlugId?: string;
  projectAddress?: string;
}): { tab: HistoryTab; href: string } | undefined {
  // Branded conversations also have a project address. History always
  // identifies the conversation by its standalone link.
  if (conversationSlugId)
    return {
      tab: "activities",
      href: participantConversationHref({ conversationSlugId }),
    };
  if (projectAddress)
    return { tab: "projects", href: participantProjectHref(projectAddress) };
}

export function participantOpinionHref({
  conversationSlugId,
  opinionSlugId,
  publicSlug,
}: {
  conversationSlugId: string;
  opinionSlugId: string;
  publicSlug?: string;
}) {
  const href = participantConversationHref({ conversationSlugId, publicSlug });
  return `${href}?${new URLSearchParams({ opinion: opinionSlugId })}`;
}
