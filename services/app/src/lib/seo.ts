import { type Locale, localizeUrl } from "#lib/paraglide/runtime.js";
import type { RouteId } from "$app/types";

export const SITE_ORIGIN = "https://www.agoracitizen.network";
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/thumbnail_2_1.png`;

export function isMarketingPage(id: RouteId | null) {
  return (
    id === "/contribute" ||
    id === "/use-cases/[slug]" ||
    id === "/" ||
    id === "/resources" ||
    id === "/resources/[slug]"
  );
}

export function publishedUrl({
  path,
  locale,
}: {
  path: string;
  locale: Locale;
}) {
  const url = localizeUrl(new URL(path, SITE_ORIGIN), { locale });
  // Kit serves localized homepages at /fr, not /fr/.
  if (url.pathname !== "/") url.pathname = url.pathname.replace(/\/$/, "");
  return url.href;
}

export interface SeoData {
  canonicalPath?: string;
  title: string;
  description: string;
  ogType: "website" | "article";
  ogImage?: string;
  ogImageType?: string;
  articleAuthor?: string;
}
