import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ClosingResultNoticeTranslations {
  pending: string;
  failed: string;
}

export const closingResultNoticeTranslations = {
  en: {
    pending: "Updating. Showing the last completed result.",
    failed: "Update failed. Showing the last completed result.",
  },
  de: {
    pending:
      "Aktualisierung läuft. Das zuletzt berechnete Ergebnis wird angezeigt.",
    failed:
      "Aktualisierung fehlgeschlagen. Das zuletzt berechnete Ergebnis wird angezeigt.",
  },
  hi: {
    pending: "अपडेट हो रहा है। पिछला पूरा परिणाम दिख रहा है।",
    failed: "अपडेट नहीं हो सका। पिछला पूरा परिणाम दिख रहा है।",
  },
  fr: {
    pending:
      "Mise à jour en cours. Le dernier résultat disponible est affiché.",
    failed:
      "Échec de la mise à jour. Le dernier résultat disponible est affiché.",
  },
  es: {
    pending:
      "Actualización en curso. Se muestra el último resultado completado.",
    failed:
      "La actualización falló. Se muestra el último resultado completado.",
  },
  ar: {
    pending: "جارٍ التحديث. آخر نتيجة مكتملة معروضة.",
    failed: "تعذّر التحديث. آخر نتيجة مكتملة معروضة.",
  },
  fa: {
    pending: "در حال به‌روزرسانی. آخرین نتیجهٔ کامل نمایش داده می‌شود.",
    failed: "به‌روزرسانی ناموفق بود. آخرین نتیجهٔ کامل نمایش داده می‌شود.",
  },
  he: {
    pending: "העדכון מתבצע. מוצגת התוצאה האחרונה שחישובה הושלם.",
    failed: "העדכון נכשל. מוצגת התוצאה האחרונה שחישובה הושלם.",
  },
  ja: {
    pending: "更新中です。最後に集計が完了した結果を表示しています。",
    failed: "更新できませんでした。最後に集計が完了した結果を表示しています。",
  },
  ky: {
    pending: "Жаңыртылууда. Акыркы толук эсептелген жыйынтык көрсөтүлүүдө.",
    failed:
      "Жаңыртуу ишке ашкан жок. Акыркы толук эсептелген жыйынтык көрсөтүлүүдө.",
  },
  ru: {
    pending: "Идёт обновление. Показан последний готовый результат.",
    failed: "Не удалось обновить. Показан последний готовый результат.",
  },
  "zh-Hans": {
    pending: "正在更新。当前显示上次计算完成的结果。",
    failed: "更新失败。当前显示上次计算完成的结果。",
  },
  "zh-Hant": {
    pending: "正在更新。目前顯示上次計算完成的結果。",
    failed: "更新失敗。目前顯示上次計算完成的結果。",
  },
} satisfies Record<
  SupportedDisplayLanguageCodes,
  ClosingResultNoticeTranslations
>;
