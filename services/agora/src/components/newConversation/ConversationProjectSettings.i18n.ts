import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationProjectSettingsTranslations {
  projectLabel: string;
  noProjectLabel: string;
}

export const conversationProjectSettingsTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationProjectSettingsTranslations
> = {
  en: { projectLabel: "Project", noProjectLabel: "No project" },
  de: { projectLabel: "Projekt", noProjectLabel: "Kein Projekt" },
  hi: { projectLabel: "परियोजना", noProjectLabel: "कोई परियोजना नहीं" },
  es: { projectLabel: "Proyecto", noProjectLabel: "Sin proyecto" },
  fr: { projectLabel: "Projet", noProjectLabel: "Aucun projet" },
  "zh-Hant": { projectLabel: "專案", noProjectLabel: "無專案" },
  "zh-Hans": { projectLabel: "项目", noProjectLabel: "无项目" },
  ja: { projectLabel: "プロジェクト", noProjectLabel: "プロジェクトなし" },
  ar: { projectLabel: "المشروع", noProjectLabel: "بدون مشروع" },
  fa: { projectLabel: "پروژه", noProjectLabel: "بدون پروژه" },
  he: { projectLabel: "פרויקט", noProjectLabel: "ללא פרויקט" },
  ky: { projectLabel: "Долбоор", noProjectLabel: "Долбоор жок" },
  ru: { projectLabel: "Проект", noProjectLabel: "Без проекта" },
};
