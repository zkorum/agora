import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface CooldownBannerTranslations {
  nextExport: string;
  cooldownEnded: string;
  viewLast: string;
}

export const cooldownBannerTranslations: Record<
  SupportedDisplayLanguageCodes,
  CooldownBannerTranslations
> = {
  en: {
    nextExport: "You can request another export {when}.",
    cooldownEnded: "You can now request another export.",
    viewLast: "View last export",
  },
  de: {
    nextExport: "Sie können {when} einen neuen Export anfordern.",
    cooldownEnded: "Sie können jetzt einen neuen Export anfordern.",
    viewLast: "Letzten Export ansehen",
  },
  hi: {
    nextExport: "आप {when} फिर से निर्यात का अनुरोध कर सकते हैं।",
    cooldownEnded: "अब आप फिर से निर्यात का अनुरोध कर सकते हैं।",
    viewLast: "पिछला निर्यात देखें",
  },
  ar: {
    nextExport: "يمكنك طلب تصدير جديد {when}.",
    cooldownEnded: "يمكنك الآن طلب تصدير جديد.",
    viewLast: "عرض آخر تصدير",
  },
  es: {
    nextExport: "Podrá solicitar otra exportación {when}.",
    cooldownEnded: "Ya puede solicitar otra exportación.",
    viewLast: "Ver la última exportación",
  },
  fa: {
    nextExport: "می‌توانید {when} خروجی تازه‌ای درخواست کنید.",
    cooldownEnded: "اکنون می‌توانید خروجی تازه‌ای درخواست کنید.",
    viewLast: "مشاهدهٔ آخرین خروجی",
  },
  fr: {
    nextExport: "Vous pourrez demander un nouvel export {when}.",
    cooldownEnded: "Vous pouvez maintenant demander un nouvel export.",
    viewLast: "Voir le dernier export",
  },
  "zh-Hans": {
    nextExport: "{when}可以再次导出。",
    cooldownEnded: "现在可以再次导出。",
    viewLast: "查看上次导出",
  },
  "zh-Hant": {
    nextExport: "{when}可以再次匯出。",
    cooldownEnded: "現在可以再次匯出。",
    viewLast: "查看上次匯出",
  },
  he: {
    nextExport: "אפשר לבקש ייצוא נוסף {when}.",
    cooldownEnded: "כעת אפשר לבקש ייצוא נוסף.",
    viewLast: "צפייה בייצוא האחרון",
  },
  ja: {
    nextExport: "次にエクスポートできるのは{when}です。",
    cooldownEnded: "新しいエクスポートを作成できます。",
    viewLast: "前回のエクスポートを表示",
  },
  ky: {
    nextExport: "{when} жаңы экспорт сурай аласыз.",
    cooldownEnded: "Эми жаңы экспорт сурай аласыз.",
    viewLast: "Акыркы экспортту көрүү",
  },
  ru: {
    nextExport: "Новый экспорт можно запросить {when}.",
    cooldownEnded: "Теперь можно запросить новый экспорт.",
    viewLast: "Посмотреть последний экспорт",
  },
};
