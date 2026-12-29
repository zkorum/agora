import type { Locale } from "#lib/paraglide/runtime.js";
import { formatResourceDate } from "$logic/shared/resource-date.js";

export interface LegalUpdate {
  iso: string;
  english: string;
  translated: string;
}

export function legalUpdate({
  iso,
  locale,
}: {
  iso: string;
  locale: Locale;
}): LegalUpdate {
  const date = new Date(iso);
  return {
    iso,
    english: formatResourceDate({ date, locale: "en" }),
    translated: formatResourceDate({ date, locale }),
  };
}

export const legalUpdateLabels: Record<Locale, string> = {
  en: "Last updated on",
  de: "Zuletzt aktualisiert am",
  hi: "अंतिम बार अपडेट किया गया:",
  ar: "تاريخ آخر تحديث:",
  es: "Última actualización:",
  fa: "آخرین به‌روزرسانی:",
  fr: "Dernière mise à jour le",
  he: "עודכן לאחרונה בתאריך",
  ja: "最終更新日：",
  ky: "Акыркы жаңыртылган күнү:",
  ru: "Дата последнего обновления:",
  "zh-hans": "最后更新日期：",
  "zh-hant": "最後更新日期：",
};
