import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ActiveExportBannerTranslations {
  message: string;
  viewStatus: string;
}

export const activeExportBannerTranslations: Record<
  SupportedDisplayLanguageCodes,
  ActiveExportBannerTranslations
> = {
  en: {
    message:
      "You have an export in progress. Please wait for it to complete before starting a new one.",
    viewStatus: "View export status",
  },
  de: {
    message:
      "Ein Export wird gerade erstellt. Bitte warten Sie, bis dieser abgeschlossen ist, bevor Sie einen neuen starten.",
    viewStatus: "Exportstatus ansehen",
  },
  hi: {
    message:
      "आपकी फ़ाइल तैयार हो रही है। नई फ़ाइल माँगने से पहले इसके तैयार होने तक प्रतीक्षा करें।",
    viewStatus: "निर्यात की स्थिति देखें",
  },
  ar: {
    message:
      "لديك عملية تصدير قيد التقدم. يرجى الانتظار حتى تكتمل قبل بدء عملية جديدة.",
    viewStatus: "عرض حالة التصدير",
  },
  es: {
    message:
      "Tiene una exportación en progreso. Espere a que se complete antes de iniciar una nueva.",
    viewStatus: "Ver el estado de la exportación",
  },
  fa: {
    message:
      "فایل خروجی شما در حال آماده‌سازی است. لطفاً پیش از درخواست خروجی تازه، صبر کنید تا آماده شود.",
    viewStatus: "مشاهدهٔ وضعیت خروجی",
  },
  fr: {
    message:
      "Vous avez un export en cours. Veuillez attendre qu'il soit terminé avant d'en démarrer un nouveau.",
    viewStatus: "Voir l’état de l’export",
  },
  "zh-Hans": {
    message: "您有一个正在进行的导出。请等待完成后再开始新的导出。",
    viewStatus: "查看导出状态",
  },
  "zh-Hant": {
    message: "您有一個正在進行的匯出。請等待完成後再開始新的匯出。",
    viewStatus: "查看匯出狀態",
  },
  he: {
    message:
      "קובץ הייצוא שלכם בהכנה. המתינו לסיום לפני שתבקשו קובץ נוסף.",
    viewStatus: "צפייה בסטטוס הייצוא",
  },
  ja: {
    message:
      "エクスポートが進行中です。新しいエクスポートを開始する前に完了するまでお待ちください。",
    viewStatus: "エクスポートの状況を確認",
  },
  ky: {
    message:
      "Экспорттоо жүрүп жатат. Жаңысын баштоодон мурун аяктаганын күтүңүз.",
    viewStatus: "Экспорттун абалын көрүү",
  },
  ru: {
    message:
      "У вас есть незавершённый экспорт. Пожалуйста, дождитесь его завершения перед запуском нового.",
    viewStatus: "Просмотреть статус экспорта",
  },
};
