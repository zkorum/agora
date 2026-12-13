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
    // A native fragment change can be newer than Kit's last shallow URL.
    const url = localizeUrl(window.location.href, { locale });
    window.location.assign(url.href);
  }
}
