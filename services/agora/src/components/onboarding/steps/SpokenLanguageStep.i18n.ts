import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface SpokenLanguageStepTranslations {
  title: string;
  closeButton: string;
}

export const spokenLanguageStepTranslations: Record<
  SupportedDisplayLanguageCodes,
  SpokenLanguageStepTranslations
> = {
  en: {
    title: "What languages do you speak?",
    closeButton: "Close",
  },
  de: {
    title: "Welche Sprachen sprechen Sie?",
    closeButton: "Schließen",
  },
  hi: {
    title: "आप कौन-कौन सी भाषाएँ बोलते हैं?",
    closeButton: "बंद करें",
  },
  ar: {
    title: "ما هي اللغات التي تتحدثها؟",
    closeButton: "إغلاق",
  },
  es: {
    title: "¿Qué idiomas habla?",
    closeButton: "Cerrar",
  },
  fa: {
    title: "شما به چه زبان‌هایی صحبت می‌کنید؟",
    closeButton: "بستن",
  },
  fr: {
    title: "Quelles langues parlez-vous ?",
    closeButton: "Fermer",
  },
  "zh-Hans": {
    title: "您会说哪些语言？",
    closeButton: "关闭",
  },
  "zh-Hant": {
    title: "您會說哪些語言？",
    closeButton: "關閉",
  },
  he: {
    title: "באילו שפות אתם מדברים?",
    closeButton: "סגור",
  },
  ja: {
    title: "あなたはどの言語を話しますか？",
    closeButton: "閉じる",
  },
  ky: {
    title: "Сиз кайсы тилдерде сүйлөйсүз?",
    closeButton: "Жабуу",
  },
  ru: {
    title: "На каких языках вы говорите?",
    closeButton: "Закрыть",
  },
};
