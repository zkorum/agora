import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface PreferencesDialogTestTranslations {
  preferencesDialog: string;
  openPreferencesDialogButton: string;
}

export const preferencesDialogTestTranslations: Record<
  SupportedDisplayLanguageCodes,
  PreferencesDialogTestTranslations
> = {
  en: {
    preferencesDialog: "Preferences Dialog",
    openPreferencesDialogButton: "Open Preferences Dialog",
  },
  de: {
    preferencesDialog: "Einstellungen-Dialog",
    openPreferencesDialogButton: "Einstellungen-Dialog öffnen",
  },
  hi: {
    preferencesDialog: "प्राथमिकताएँ संवाद",
    openPreferencesDialogButton: "प्राथमिकताएँ संवाद खोलें",
  },
  ar: {
    preferencesDialog: "حوار التفضيلات",
    openPreferencesDialogButton: "فتح حوار التفضيلات",
  },
  es: {
    preferencesDialog: "Diálogo de preferencias",
    openPreferencesDialogButton: "Abrir diálogo de preferencias",
  },
  fa: {
    preferencesDialog: "پنجره تنظیمات",
    openPreferencesDialogButton: "باز کردن پنجره تنظیمات",
  },
  he: {
    preferencesDialog: "דו-שיח העדפות",
    openPreferencesDialogButton: "פתיחת דו-שיח העדפות",
  },
  fr: {
    preferencesDialog: "Dialogue des Préférences",
    openPreferencesDialogButton: "Ouvrir le Dialogue des Préférences",
  },
  "zh-Hans": {
    preferencesDialog: "偏好设置对话",
    openPreferencesDialogButton: "打开偏好设置对话框",
  },
  "zh-Hant": {
    preferencesDialog: "偏好設定對話框",
    openPreferencesDialogButton: "打開偏好設定對話框",
  },
  ja: {
    preferencesDialog: "設定ダイアログ",
    openPreferencesDialogButton: "設定ダイアログを開く",
  },
  ky: {
    preferencesDialog: "Тандоолор диалогу",
    openPreferencesDialogButton: "Тандоолор диалогун ачуу",
  },
  ru: {
    preferencesDialog: "Диалог настроек",
    openPreferencesDialogButton: "Открыть диалог настроек",
  },
};
