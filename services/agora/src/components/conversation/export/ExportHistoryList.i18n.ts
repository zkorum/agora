import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ExportHistoryListTranslations {
  loadingExports: string;
  noExportsYet: string;
  errorLoadingExports: string;
}

export const exportHistoryListTranslations: Record<
  SupportedDisplayLanguageCodes,
  ExportHistoryListTranslations
> = {
  en: {
    loadingExports: "Loading exports...",
    noExportsYet: "No exports yet. Request your first export above!",
    errorLoadingExports: "Failed to load export history",
  },
  de: {
    loadingExports: "Exporte werden geladen...",
    noExportsYet:
      "Noch keine Exporte. Fordern Sie Ihren ersten Export oben an!",
    errorLoadingExports: "Fehler beim Laden der Exporthistorie",
  },
  hi: {
    loadingExports: "निर्यात लोड हो रहे हैं...",
    noExportsYet: "अभी कोई निर्यात नहीं है। ऊपर अपना पहला निर्यात मांगें!",
    errorLoadingExports: "निर्यात इतिहास लोड करने में विफल",
  },
  ar: {
    loadingExports: "جارٍ تحميل ملفات التصدير...",
    noExportsYet: "لا توجد ملفات تصدير بعد. يمكنك طلب ملفّك الأول من أعلى الصفحة.",
    errorLoadingExports: "فشل تحميل سجل التصدير",
  },
  es: {
    loadingExports: "Cargando exportaciones...",
    noExportsYet:
      "Aún no hay exportaciones. Solicite su primera exportación arriba.",
    errorLoadingExports: "Error al cargar el historial de exportaciones",
  },
  fa: {
    loadingExports: "در حال بارگذاری خروجی‌ها…",
    noExportsYet: "هنوز خروجی‌ای ندارید. می‌توانید اولین خروجی را از بالای صفحه درخواست کنید.",
    errorLoadingExports: "تاریخچهٔ خروجی‌ها بارگذاری نشد",
  },
  fr: {
    loadingExports: "Chargement des exports...",
    noExportsYet:
      "Aucun export pour le moment. Demandez votre premier export ci-dessus.",
    errorLoadingExports: "Échec du chargement de l'historique des exports",
  },
  "zh-Hans": {
    loadingExports: "正在加载导出...",
    noExportsYet: "还没有导出。在上面请求您的第一个导出。",
    errorLoadingExports: "加载导出历史失败",
  },
  "zh-Hant": {
    loadingExports: "正在載入匯出...",
    noExportsYet: "還沒有匯出。在上面請求您的第一個匯出。",
    errorLoadingExports: "載入匯出歷史失敗",
  },
  he: {
    loadingExports: "קובצי הייצוא נטענים…",
    noExportsYet: "עדיין אין קובצי ייצוא. תוכלו לבקש את הקובץ הראשון בראש העמוד.",
    errorLoadingExports: "טעינת היסטוריית הייצוא נכשלה",
  },
  ja: {
    loadingExports: "エクスポートを読み込んでいます...",
    noExportsYet:
      "まだエクスポートはありません。上で最初のエクスポートをリクエストしてください。",
    errorLoadingExports: "エクスポート履歴の読み込みに失敗しました",
  },
  ky: {
    loadingExports: "Экспорттор жүктөлүүдө...",
    noExportsYet: "Азырынча экспорттор жок. Жогорудан биринчи экспортуңузду сураңыз!",
    errorLoadingExports: "Экспорт тарыхын жүктөө ишке ашкан жок",
  },
  ru: {
    loadingExports: "Загрузка экспортов...",
    noExportsYet: "Экспортов пока нет. Запросите первый экспорт выше!",
    errorLoadingExports: "Не удалось загрузить историю экспортов",
  },
};
