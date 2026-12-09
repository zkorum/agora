import { localizeHref } from "#lib/paraglide/runtime.js";
import { resolve } from "$app/paths";

export type ParticipantDestination =
  { projectSlug: string } | { projectSlug: string; conversationId: string };

export function exploreHref() {
  return localizeHref(resolve("/(agora)/explore"));
}

export type ExploreSearchTab = "all" | "projects" | "organizations";
const shelfRoutes = {
  active: "/(agora)/explore/active",
  newest: "/(agora)/explore/new",
  organizations: "/(agora)/explore/organizations",
} as const;
export type ExploreShelf = keyof typeof shelfRoutes;
export const exploreShelves = [
  "active",
  "newest",
  "organizations",
] as const satisfies readonly ExploreShelf[];
export function shelfForRoute(id: string | null) {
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
}
export type ExploreOrigin =
  "discovery" | { query: string; tab: ExploreSearchTab } | ExploreShelfVisit;

export function exploreOriginHref(origin: ExploreOrigin | undefined) {
  return origin && origin !== "discovery"
    ? "shelf" in origin
      ? exploreShelfHref(origin)
      : exploreSearchHref(origin)
    : exploreHref();
}

export function exploreSearchTab(value: string | null): ExploreSearchTab {
  return value === "projects" || value === "organizations" ? value : "all";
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

export function historyHref() {
  return localizeHref(resolve("/(agora)/history"));
}

export function participantProjectHref(projectSlug: string) {
  return localizeHref(
    resolve("/(agora)/participate/[projectSlug]", { projectSlug }),
  );
}

export function participantConversationHref({
  projectSlug,
  conversationId,
}: {
  projectSlug: string;
  conversationId: string;
}) {
  return localizeHref(
    resolve("/(agora)/participate/[projectSlug]/activity/[conversationId]", {
      projectSlug,
      conversationId,
    }),
  );
}
