import { isLocale, localizeUrl } from "#lib/paraglide/runtime.js";
import { SITE_ORIGIN } from "#lib/seo.js";
import type { RouteId } from "$app/types";

// Rebuild only published paths. Never forward a visitor's URL or route params.
export function publicPageviewUrl({
  origin,
  status,
  routeId,
  locale,
  post,
}: {
  origin: string;
  status: number;
  routeId: RouteId | null;
  locale: string;
  post: unknown;
}): string | undefined {
  if (
    (origin !== SITE_ORIGIN && origin !== "https://agoracitizen.network") ||
    status !== 200 ||
    !isLocale(locale)
  ) {
    return undefined;
  }

  if (routeId === "/" || routeId === "/resources") {
    return localizeUrl(new URL(routeId, origin), { locale }).href;
  }

  // The resource loader gets this slug from the published Markdown filename.
  if (
    routeId === "/resources/[slug]" &&
    typeof post === "object" &&
    post !== null &&
    "slug" in post &&
    typeof post.slug === "string" &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug)
  ) {
    return localizeUrl(new URL(`/resources/${post.slug}`, origin), { locale })
      .href;
  }
  return undefined;
}
