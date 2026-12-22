import {
  baseLocale,
  extractLocaleFromUrl,
  type Locale,
  localizeUrl,
} from "#lib/paraglide/runtime.js";
import { browser } from "$app/env";
import { page } from "$app/state";

export function getDisplayLocale(): Locale {
  return extractLocaleFromUrl(page.url.href) ?? baseLocale;
}

export function changeDisplayLocale(locale: Locale) {
  if (!browser) return;
  try {
    localStorage.setItem("displayLanguage", locale);
  } catch {
    // The explicit locale URL still works when storage is unavailable.
  }
  if (locale !== getDisplayLocale()) {
    const url = localizeUrl(window.location.href, { locale });
    if (window.self !== window.top) {
      window.location.replace(url.href);
    } else {
      window.location.assign(url.href);
    }
  }
}
