import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface CommunityResultsRestrictedTranslations {
  message: string;
}

export const communityResultsRestrictedTranslations: Record<
  SupportedDisplayLanguageCodes,
  CommunityResultsRestrictedTranslations
> = {
  en: { message: "Results for this conversation are not currently public." },
  ar: { message: "نتائج هذه المحادثة غير متاحة للعامة حاليًا." },
  de: {
    message: "Die Ergebnisse dieser Diskussion sind derzeit nicht öffentlich.",
  },
  es: {
    message:
      "Los resultados de esta conversación no son públicos por el momento.",
  },
  fa: { message: "نتایج این گفتگو در حال حاضر عمومی نیست." },
  fr: {
    message:
      "Les résultats de cette conversation ne sont pas publics pour le moment.",
  },
  he: { message: "תוצאות השיחה הזו אינן זמינות כרגע לציבור." },
  hi: { message: "इस चर्चा के नतीजे अभी सार्वजनिक नहीं हैं।" },
  ja: { message: "この会話の結果は現在公開されていません。" },
  ky: { message: "Бул талкуунун жыйынтыктары азырынча жалпыга ачык эмес." },
  ru: {
    message:
      "Результаты этого обсуждения сейчас недоступны для широкой публики.",
  },
  "zh-Hans": { message: "此对话的结果目前未公开。" },
  "zh-Hant": { message: "此對話的結果目前未公開。" },
};
