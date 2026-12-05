import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ExportStatusPageTranslations {
  pageTitle: string;
  exportFeatureDisabled: string;
}

export const exportStatusPageTranslations: Record<
  SupportedDisplayLanguageCodes,
  ExportStatusPageTranslations
> = {
  en: {
    pageTitle: "Export status",
    exportFeatureDisabled: "Export feature is disabled",
  },
  de: {
    pageTitle: "Exportstatus",
    exportFeatureDisabled: "Exportfunktion ist deaktiviert",
  },
  hi: {
    pageTitle: "निर्यात की स्थिति",
    exportFeatureDisabled: "निर्यात सुविधा अक्षम है",
  },
  ar: {
    pageTitle: "حالة التصدير",
    exportFeatureDisabled: "ميزة التصدير معطلة",
  },
  es: {
    pageTitle: "Estado de la exportación",
    exportFeatureDisabled: "La función de exportación está deshabilitada",
  },
  fa: {
    pageTitle: "وضعیت خروجی",
    exportFeatureDisabled: "قابلیت خروجی غیرفعال است",
  },
  he: {
    pageTitle: "סטטוס ייצוא",
    exportFeatureDisabled: "תכונת הייצוא מושבתת",
  },
  fr: {
    pageTitle: "État de l’export",
    exportFeatureDisabled: "La fonction d’export est désactivée",
  },
  "zh-Hans": {
    pageTitle: "导出状态",
    exportFeatureDisabled: "导出功能已禁用",
  },
  "zh-Hant": {
    pageTitle: "匯出狀態",
    exportFeatureDisabled: "匯出功能已停用",
  },
  ja: {
    pageTitle: "エクスポートの状況",
    exportFeatureDisabled: "エクスポート機能は無効です",
  },
  ky: {
    pageTitle: "Экспорттун абалы",
    exportFeatureDisabled: "Экспорт функциясы өчүрүлгөн",
  },
  ru: {
    pageTitle: "Статус экспорта",
    exportFeatureDisabled: "Функция экспорта отключена",
  },
};
