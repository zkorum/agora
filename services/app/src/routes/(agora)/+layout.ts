import { baseLocale, extractLocaleFromUrl } from "#lib/paraglide/runtime.js";
import { browser } from "$app/env";
import { page } from "$app/state";

import type { LayoutLoad } from "./$types.js";

// Render the product shell on first request, then retain client-side navigation.
// Authenticated/browser-only data does not require disabling SSR for the route.
export const prerender = false;
export const ssr = true;
export const csr = true;

export const load: LayoutLoad = ({ data, url }) => {
  // Reading the destination URL reruns this universal load on navigation.
  // Once Kit has a current route, even Back must use the live browser cache,
  // never reseed a removed or changed listing from the original document.
  const locale = extractLocaleFromUrl(url.href) ?? baseLocale;
  const document =
    browser && page.route.id !== null ? undefined : data.document;
  return { locale, ...document };
};
