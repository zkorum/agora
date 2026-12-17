import {
  type SupportedDisplayLanguageCodes,
  type SupportedSpokenLanguageCodes,
  ZodSupportedSpokenLanguageCodes,
} from "../../../../../shared/src/languages.js";

export function getSpokenLanguageItems(locale: string) {
  const names = new Intl.DisplayNames([locale], { type: "language" });
  return ZodSupportedSpokenLanguageCodes.options.map((value) => ({
    value,
    label: names.of(value) ?? value,
    searchText: value,
  }));
}

export interface SpokenLanguagePreferences {
  readonly userId: string;
  read: (input: {
    displayLanguage: SupportedDisplayLanguageCodes;
    signal: AbortSignal;
  }) =>
    | Promise<readonly SupportedSpokenLanguageCodes[]>
    | readonly SupportedSpokenLanguageCodes[];
  save: (input: {
    languages: SupportedSpokenLanguageCodes[];
    displayLanguage: SupportedDisplayLanguageCodes;
    signal: AbortSignal;
  }) => Promise<void> | void;
}
