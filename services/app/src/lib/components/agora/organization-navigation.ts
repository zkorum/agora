import { z } from "zod";

import * as m from "#lib/paraglide/messages.js";
import { browser } from "$app/env";
import type { BeforeNavigate } from "$app/navigation";
import type { RouteId } from "$app/types";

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
  project: m.app_nav_back_project,
  projects: m.app_nav_projects,
  organizations: m.org_mine,
  membership: m.org_view,
  members: m.org_members,
  profile: m.org_profile,
  "organization-settings": m.org_settings,
  notifications: m.app_nav_notifications,
  review: m.org_review,
  home: m.nav_home,
} satisfies Record<OrganizationOrigin["source"], () => string>;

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
