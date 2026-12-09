import type { BeforeNavigate } from "$app/navigation";
import { page } from "$app/state";
import {
  type ExploreOrigin,
  exploreSearchTab,
  newShelfPreviewSize,
  shelfForRoute,
} from "$logic/agora/participant-paths.js";

import {
  organizationOriginFor,
  organizationSource,
} from "./organization-navigation.js";

const organizationRoute = "/(agora)/explore/organizations/[organizationSlug]";

/** Only same-tab links carry origin. Copied and modified-click URLs stay portable;
 * native Back/Forward restores the state of the particular entry, not a global last search. */
export function exploreEntryState({
  navigation,
  top,
}: {
  navigation: BeforeNavigate;
  top: number;
}): App.PageState | undefined {
  const { from, to } = navigation;
  if (navigation.type !== "link" || navigation.willUnload || !from || !to)
    return;
  const fromExplore = from.route.id?.startsWith("/(agora)/explore") ?? false;
  const fromShelf = shelfForRoute(from.route.id);
  const toShelf = shelfForRoute(to.route.id);
  const previous = page.state.exploreOrigin;
  if (toShelf) {
    if (from.route.id === "/(agora)/explore")
      return {
        exploreShelf: { shelf: toShelf, pages: 1, top: 0, landingTop: top },
      };
    if (
      typeof previous === "object" &&
      "shelf" in previous &&
      previous.shelf === toShelf
    )
      return { exploreShelf: previous };
  }
  if (
    fromShelf &&
    to.route.id === "/(agora)/explore" &&
    page.state.exploreShelf?.landingTop !== undefined
  )
    return { exploreLandingTop: page.state.exploreShelf.landingTop };
  const toOrganization = to.route.id === organizationRoute;
  const followParticipantLink =
    to.route.id?.startsWith("/(agora)/participate/") &&
    (fromExplore || from.route.id?.startsWith("/(agora)/participate/"));
  if (!toOrganization && !followParticipantLink) return;
  const sourceUrl = page.shallow?.url ?? from.url;
  const exploreOrigin: ExploreOrigin | undefined = fromShelf
    ? {
        ...page.state.exploreShelf,
        shelf: fromShelf,
        pages: page.state.exploreShelf?.pages ?? 1,
        previewSize: newShelfPreviewSize(
          sourceUrl.searchParams.get("previews"),
        ),
        organizationQuery:
          fromShelf === "organizations"
            ? (sourceUrl.searchParams.get("q") ?? undefined)
            : undefined,
        top,
      }
    : from.route.id === "/(agora)/explore/search"
      ? {
          query: sourceUrl.searchParams.get("q") ?? "",
          tab: exploreSearchTab(sourceUrl.searchParams.get("tab")),
        }
      : (previous ?? (fromExplore ? "discovery" : undefined));
  if (toOrganization)
    return {
      organizationOrigin: organizationOriginFor({
        url: window.location,
        source:
          from.route.id === organizationRoute
            ? "other"
            : organizationSource(from.route.id),
      }),
      exploreOrigin,
    };
  return exploreOrigin ? { exploreOrigin } : undefined;
}
