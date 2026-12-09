import type { Locale } from "#lib/paraglide/runtime.js";

import type { SupportedDisplayLanguageCodes } from "../../../../../shared/src/languages.js";

// Standalone UI labels keep their native capitalization. Search also accepts
// the language code and English or alternative names.
export const displayLanguages = {
  en: { label: "English", searchText: "en English" },
  ar: { label: "العربية", searchText: "ar Arabic" },
  "zh-Hans": { label: "简体中文", searchText: "zh-Hans Chinese simplified" },
  "zh-Hant": { label: "繁體中文", searchText: "zh-Hant Chinese traditional" },
  fr: { label: "Français", searchText: "fr French" },
  de: { label: "Deutsch", searchText: "de German" },
  he: { label: "עברית", searchText: "he Hebrew" },
  hi: { label: "हिन्दी", searchText: "hi Hindi हिंदी" },
  ja: { label: "日本語", searchText: "ja Japanese" },
  ky: { label: "Кыргызча", searchText: "ky Kyrgyz" },
  fa: { label: "فارسی", searchText: "fa Persian Farsi" },
  ru: { label: "Русский", searchText: "ru Russian" },
  es: { label: "Español", searchText: "es Spanish" },
} satisfies Record<
  SupportedDisplayLanguageCodes,
  { label: string; searchText: string }
>;

// Paraglide uses lowercase script subtags in the URL.
export function displayLanguageCode(
  locale: Locale | SupportedDisplayLanguageCodes,
): SupportedDisplayLanguageCodes {
  if (locale === "zh-hans") return "zh-Hans";
  if (locale === "zh-hant") return "zh-Hant";
  return locale;
}

export function getDisplayLanguageItems<
  Code extends Locale | SupportedDisplayLanguageCodes,
>({ codes, displayLocale }: { codes: readonly Code[]; displayLocale: Locale }) {
  const localized = new Intl.DisplayNames([displayLocale], {
    type: "language",
  });
  return codes.map((code) => {
    const { label, searchText } = displayLanguages[displayLanguageCode(code)];
    return {
      value: code,
      label,
      searchText: `${searchText} ${localized.of(code) ?? ""}`,
    };
  });
}
