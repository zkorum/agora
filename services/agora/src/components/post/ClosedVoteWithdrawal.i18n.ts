import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

interface ClosedVoteWithdrawalTranslations {
  withdraw: string;
  title: string;
  message: string;
  cancel: string;
  failure: string;
}

export const closedVoteWithdrawalTranslations = {
  en: {
    withdraw: "Withdraw vote",
    title: "Withdraw this vote?",
    message:
      "Future Live calculations will exclude this vote. Closing results will stay the same. You can only vote again if the activity reopens.",
    cancel: "Cancel",
    failure: "Could not confirm withdrawal. Refresh and try again.",
  },
  de: {
    withdraw: "Stimme zurückziehen",
    title: "Diese Stimme zurückziehen?",
    message:
      "Künftige Live-Berechnungen berücksichtigen diese Stimme nicht mehr. Die Ergebnisse zum Abschluss bleiben unverändert. Sie können erst wieder abstimmen, wenn die Aktivität erneut geöffnet wird.",
    cancel: "Abbrechen",
    failure:
      "Die Rücknahme konnte nicht bestätigt werden. Aktualisieren Sie die Seite und versuchen Sie es erneut.",
  },
  hi: {
    withdraw: "वोट वापस लें",
    title: "यह वोट वापस लें?",
    message:
      "आगे की लाइव गणनाओं में यह वोट शामिल नहीं होगा। समापन के परिणाम नहीं बदलेंगे। गतिविधि फिर से खुलने पर ही आप दोबारा वोट दे सकेंगे।",
    cancel: "रद्द करें",
    failure:
      "वोट वापस लेने की पुष्टि नहीं हो सकी। पेज रीफ़्रेश करके फिर कोशिश करें।",
  },
  fr: {
    withdraw: "Retirer le vote",
    title: "Retirer ce vote ?",
    message:
      "Les prochains calculs sur les données actuelles excluront ce vote. Les résultats à la clôture ne changeront pas. Vous ne pourrez revoter que si l’activité est rouverte.",
    cancel: "Annuler",
    failure:
      "Impossible de confirmer le retrait. Actualisez la page et réessayez.",
  },
  es: {
    withdraw: "Retirar voto",
    title: "¿Retirar este voto?",
    message:
      "Los próximos cálculos con datos actuales excluirán este voto. Los resultados al cierre no cambiarán. Solo podrás volver a votar si se reabre la actividad.",
    cancel: "Cancelar",
    failure:
      "No se pudo confirmar la retirada. Actualiza la página e inténtalo de nuevo.",
  },
  ar: {
    withdraw: "سحب الصوت",
    title: "هل تريد سحب هذا الصوت؟",
    message:
      "سيُستبعد هذا الصوت من الحسابات المقبلة التي تستخدم المدخلات الحالية. لن تتأثر نتائج الإغلاق. لن تتمكن من التصويت مجددًا إلا إذا أُعيد فتح النشاط.",
    cancel: "إلغاء",
    failure: "تعذّر تأكيد السحب. حدّث الصفحة وحاول مجددًا.",
  },
  fa: {
    withdraw: "پس گرفتن رأی",
    title: "این رأی را پس می‌گیرید؟",
    message:
      "این رأی از محاسبات بعدی با داده‌های زنده کنار گذاشته می‌شود. نتایج زمان بسته‌شدن تغییری نمی‌کنند. فقط در صورت بازگشایی فعالیت می‌توانید دوباره رأی بدهید.",
    cancel: "انصراف",
    failure: "پس گرفتن رأی تأیید نشد. صفحه را تازه کنید و دوباره تلاش کنید.",
  },
  he: {
    withdraw: "משיכת הצבעה",
    title: "למשוך את ההצבעה הזו?",
    message:
      "ההצבעה הזו לא תיכלל בחישובים עתידיים על סמך הנתונים העדכניים. תוצאות הסגירה לא יושפעו. אפשר יהיה להצביע שוב רק אם הפעילות תיפתח מחדש.",
    cancel: "ביטול",
    failure: "לא ניתן היה לאשר את המשיכה. יש לרענן את הדף ולנסות שוב.",
  },
  ja: {
    withdraw: "投票を取り消す",
    title: "この投票を取り消しますか？",
    message:
      "最新のデータを使う今後の集計から、この投票が除外されます。終了時の結果は変わりません。活動が再開されるまで再投票はできません。",
    cancel: "キャンセル",
    failure:
      "取り消しを確認できませんでした。ページを更新して、もう一度お試しください。",
  },
  ky: {
    withdraw: "Добушту кайтарып алуу",
    title: "Бул добушту кайтарып аласызбы?",
    message:
      "Учурдагы маалыматтар боюнча кийинки эсептөөлөргө бул добуш кирбейт. Жабылгандагы жыйынтыктар өзгөрбөйт. Иш-чара кайра ачылганда гана добуш бере аласыз.",
    cancel: "Баш тартуу",
    failure:
      "Добушту кайтарып алуу ырасталган жок. Баракты жаңыртып, кайра аракет кылыңыз.",
  },
  ru: {
    withdraw: "Отозвать голос",
    title: "Отозвать этот голос?",
    message:
      "Этот голос не войдёт в следующие расчёты по текущим данным. Результаты на момент закрытия не изменятся. Проголосовать снова можно будет только после повторного открытия обсуждения.",
    cancel: "Отмена",
    failure:
      "Не удалось подтвердить отзыв голоса. Обновите страницу и попробуйте ещё раз.",
  },
  "zh-Hans": {
    withdraw: "撤回投票",
    title: "撤回这一票？",
    message:
      "今后的实时计算将不再计入这一票。结束时的结果不受影响。只有在活动重新开放后，您才能再次投票。",
    cancel: "取消",
    failure: "未能确认撤回。请刷新页面后重试。",
  },
  "zh-Hant": {
    withdraw: "撤回投票",
    title: "要撤回這一票嗎？",
    message:
      "今後的即時計算將不再計入這一票。結束時的結果不受影響。只有在活動重新開放後，您才能再次投票。",
    cancel: "取消",
    failure: "未能確認撤回。請重新整理頁面後再試一次。",
  },
} satisfies Record<
  SupportedDisplayLanguageCodes,
  ClosedVoteWithdrawalTranslations
>;
