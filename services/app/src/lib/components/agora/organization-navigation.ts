import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";
import { deLocalizeUrl } from "#lib/paraglide/runtime.js";
import { browser } from "$app/env";
import type { BeforeNavigate } from "$app/navigation";
import type { RouteId } from "$app/types";
import { exploreSearchQuery } from "$logic/agora/participant-paths.js";

import { previousWorkspaceEntryMatches } from "./workspace-history.js";

// Kit can restore page state written by a previous version of the app.
const organizationOriginSchema = z.object({
  href: z.string().startsWith("/"),
  source: z.enum([
    "history",
    "explore",
    "credits",
    "other",
    "project",
    "projects",
    "organizations",
    "membership",
    "members",
    "profile",
    "organization-settings",
    "notifications",
    "review",
    "home",
  ]),
});
export type OrganizationOrigin = z.infer<typeof organizationOriginSchema>;

const backLabels = {
  history: m.app_nav_history,
  explore: m.app_nav_explore,
  credits: m.project_create_credits,
  other: m.participant_activity_back,
  project: m.collection_project,
  projects: m.app_nav_projects,
  organizations: m.org_mine,
  membership: m.org_view,
  members: m.org_members,
  profile: m.org_profile_edit,
  "organization-settings": m.org_settings,
  notifications: m.app_nav_notifications,
  review: m.org_review,
  home: m.nav_home,
} satisfies Record<OrganizationOrigin["source"], () => string>;

// Describe the chosen link, not the current page. Origin categories are
// intentionally broad (e.g. all Explore pages share the same Back behavior).
export function workspaceDestinationTitle({
  url,
  observed,
  fallback,
}: {
  url: URL;
  observed: string | undefined;
  fallback: string;
}) {
  const { pathname, searchParams } = deLocalizeUrl(url);
  switch (pathname) {
    case "/explore":
      return m.app_nav_explore();
    case "/explore/search":
      return m.explore_results({ query: exploreSearchQuery(url) });
    case "/explore/active":
      return m.explore_active();
    case "/explore/new":
      return m.explore_new();
    case "/explore/organizations":
      return m.explore_organizations();
    case "/organizations":
      return searchParams.get("tab") === "invitations"
        ? m.org_invitations_tab()
        : m.org_mine();
    case "/manage":
      return m.app_nav_projects();
    case "/notifications":
      return m.app_nav_notifications();
    case "/history":
      return m.app_nav_history();
  }
  if (pathname.startsWith("/manage/project/")) {
    if (pathname.endsWith("/settings")) return m.project_detail_settings();
    if (pathname.endsWith("/email-updates/new")) return m.email_update_create();
    if (pathname.includes("/email-updates")) return m.email_update_sent();
    return observed ?? m.collection_project();
  }
  if (
    pathname.startsWith("/manage/conversation/") ||
    pathname.startsWith("/manage/draft/")
  ) {
    if (pathname.endsWith("/settings")) return m.conversation_settings_title();
    if (pathname.endsWith("/analysis")) return m.draft_preview_analysis();
    if (pathname.endsWith("/moderation")) return m.opinion_feed_title();
    return observed ?? m.collection_activity();
  }
  if (pathname.includes("/conversation/")) {
    return searchParams.get("tab") === "analysis"
      ? m.draft_preview_analysis()
      : (observed ?? m.collection_activity());
  }
  return observed ?? fallback;
}

export function organizationOriginFor({
  url,
  source,
}: {
  url: Pick<URL, "href" | "pathname">;
  source: OrganizationOrigin["source"];
}): OrganizationOrigin {
  // Back compares exact history entries; URL.search and URL.hash lose a bare "?" or "#".
  const suffix = url.href.search(/[?#]/);
  const href =
    suffix === -1 ? url.pathname : url.pathname + url.href.slice(suffix);
  return { href, source };
}

export function previousScreenState(route: RouteId | null): App.PageState {
  return {
    previousScreen: organizationOriginFor({
      url: location,
      source: organizationSource(route),
    }),
  };
}

export function isSameTabClick(event: MouseEvent) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function organizationBackLink({
  origin: savedOrigin,
  replace,
  observedPush = false,
}: {
  origin: OrganizationOrigin | undefined;
  replace: (href: string) => Promise<void>;
  observedPush?: boolean;
}) {
  if (!browser || !savedOrigin) return;
  const origin = organizationOriginSchema.safeParse(savedOrigin);
  if (!origin.success) return;
  // Keep the link on this origin even if a restored path starts with "//".
  const href = location.origin + origin.data.href;
  const canGoBack = previousWorkspaceEntryMatches({
    matches: (url) => url.href === href,
    fallback: observedPush,
  });
  // A restored tab can keep the origin but lose the corresponding history
  // entry. Without the Navigation API, return to its URL without jumping blind.
  if (!canGoBack && "navigation" in window) return;
  const follow = () => {
    if (canGoBack) history.back();
    else return replace(href);
  };
  const label = backLabels[origin.data.source]();
  return {
    href,
    label,
    destination: label,
    follow,
    onclick(event: MouseEvent) {
      if (!isSameTabClick(event)) return;
      event.preventDefault();
      void follow();
    },
  };
}

export function isOrganizationRoute(id: RouteId | null) {
  if (!id) return false;
  return (
    id === "/(agora)/organizations" ||
    id.startsWith("/(agora)/organizations/") ||
    id.startsWith("/(agora)/invitations/")
  );
}

export function privateOrganizationEntry(
  navigation: BeforeNavigate,
): App.PageState | undefined {
  const { from, to } = navigation;
  if (
    navigation.type !== "link" ||
    navigation.willUnload ||
    !from ||
    !to ||
    !isOrganizationRoute(to.route.id) ||
    from.url.href === to.url.href
  )
    return;
  return {
    // The address bar also includes shallow filters and hash-only navigation.
    organizationOrigin: organizationOriginFor({
      url: window.location,
      source: organizationSource(from.route.id),
    }),
  };
}

const organizationBackSources = new Map<RouteId, OrganizationOrigin["source"]>([
  ["/(agora)/history", "history"],
  ["/(agora)/project/[projectAddress]", "project"],
  ["/(agora)/manage", "projects"],
  ["/(agora)/home", "home"],
  ["/(agora)/notifications", "notifications"],
  ["/(agora)/organizations", "organizations"],
  ["/(agora)/organizations/[organizationSlug]", "membership"],
  ["/(agora)/organizations/[organizationSlug]/members", "members"],
  ["/(agora)/organizations/[organizationSlug]/profile", "profile"],
  [
    "/(agora)/organizations/[organizationSlug]/settings",
    "organization-settings",
  ],
  ["/(agora)/invitations/[invitationId]", "review"],
  ["/(agora)/invitations/project-ownership/[offerId]", "review"],
]);

export function organizationSource(
  route: RouteId | null,
): OrganizationOrigin["source"] {
  if (!route) return "other";
  if (route.startsWith("/(agora)/explore")) return "explore";
  if (route.startsWith("/(agora)/manage/project/")) return "project";
  return organizationBackSources.get(route) ?? "other";
}

/** A direct visit has no trusted previous workspace page. Replace it with
 * the canonical parent rather than pushing a child → parent → child loop. */
export function organizationParentLink({
  href,
  label,
  origin,
  replace,
  observedPush,
}: {
  href: string;
  label: string;
  origin: OrganizationOrigin | undefined;
  replace: (href: string) => Promise<void>;
  observedPush?: boolean;
}) {
  const previous = organizationBackLink({ origin, replace, observedPush });
  if (previous) return previous;
  const follow = () => replace(href);
  return { href, label, destination: label, follow };
}
