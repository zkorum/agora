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
      "Withdrawing your choice won’t change the published results. If the activity reopens, this choice won’t count and you can vote again.",
    cancel: "Cancel",
    failure: "Could not confirm withdrawal. Refresh and try again.",
  },
  de: {
    withdraw: "Stimme zurückziehen",
    title: "Diese Stimme zurückziehen?",
    message:
      "Wenn Sie Ihre Auswahl zurückziehen, bleiben die veröffentlichten Ergebnisse unverändert. Wird die Aktivität wieder geöffnet, zählt diese Auswahl nicht mehr und Sie können erneut abstimmen.",
    cancel: "Abbrechen",
    failure:
      "Die Rücknahme konnte nicht bestätigt werden. Aktualisieren Sie die Seite und versuchen Sie es erneut.",
  },
  hi: {
    withdraw: "वोट वापस लें",
    title: "यह वोट वापस लें?",
    message:
      "अपनी पसंद वापस लेने से प्रकाशित परिणाम नहीं बदलेंगे। अगर गतिविधि फिर से खुलती है, तो यह पसंद नहीं गिनी जाएगी और आप दोबारा वोट दे सकेंगे।",
    cancel: "रद्द करें",
    failure:
      "वोट वापस लेने की पुष्टि नहीं हो सकी। पेज रीफ़्रेश करके फिर कोशिश करें।",
  },
  fr: {
    withdraw: "Retirer le vote",
    title: "Retirer ce vote ?",
    message:
      "Le retrait de votre choix ne modifiera pas les résultats publiés. Si l’activité est rouverte, ce choix ne comptera plus et vous pourrez à nouveau voter.",
    cancel: "Annuler",
    failure:
      "Impossible de confirmer le retrait. Actualisez la page et réessayez.",
  },
  es: {
    withdraw: "Retirar voto",
    title: "¿Retirar este voto?",
    message:
      "Si retiras tu elección, los resultados publicados no cambiarán. Si se reabre la actividad, esta elección no contará y podrás volver a votar.",
    cancel: "Cancelar",
    failure:
      "No se pudo confirmar la retirada. Actualiza la página e inténtalo de nuevo.",
  },
  ar: {
    withdraw: "سحب الصوت",
    title: "هل تريد سحب هذا الصوت؟",
    message:
      "لن يغيّر سحب اختيارك النتائج المنشورة. إذا أُعيد فتح النشاط، فلن يُحتسب هذا الاختيار وستتمكن من التصويت مجددًا.",
    cancel: "إلغاء",
    failure: "تعذّر تأكيد السحب. حدّث الصفحة وحاول مجددًا.",
  },
  fa: {
    withdraw: "پس گرفتن رأی",
    title: "این رأی را پس می‌گیرید؟",
    message:
      "با پس گرفتن انتخابتان، نتایج منتشرشده تغییری نمی‌کنند. اگر فعالیت دوباره باز شود، این انتخاب دیگر شمرده نمی‌شود و می‌توانید دوباره رأی دهید.",
    cancel: "انصراف",
    failure: "پس گرفتن رأی تأیید نشد. صفحه را تازه کنید و دوباره تلاش کنید.",
  },
  he: {
    withdraw: "משיכת הצבעה",
    title: "למשוך את ההצבעה הזו?",
    message:
      "ביטול הבחירה שלך לא ישנה את התוצאות שפורסמו. רק אם הפעילות תיפתח מחדש יהיה אפשר להצביע שוב, והבחירה שבוטלה לא תיספר.",
    cancel: "ביטול",
    failure: "לא ניתן היה לאשר את המשיכה. יש לרענן את הדף ולנסות שוב.",
  },
  ja: {
    withdraw: "投票を取り消す",
    title: "この投票を取り消しますか？",
    message:
      "今回の選択を取り消しても、公開済みの結果は変わりません。アクティビティが再開された場合、今回の選択は集計から除外され、再度投票できるようになります。",
    cancel: "キャンセル",
    failure:
      "取り消しを確認できませんでした。ページを更新して、もう一度お試しください。",
  },
  ky: {
    withdraw: "Добушту кайтарып алуу",
    title: "Бул добушту кайтарып аласызбы?",
    message:
      "Тандооңузду кайтарып алсаңыз, жарыяланган жыйынтыктар өзгөрбөйт. Иш-чара кайра ачылса, бул тандооңуз эске алынбайт. Ошондо гана кайра добуш бере аласыз.",
    cancel: "Баш тартуу",
    failure:
      "Добушту кайтарып алуу ырасталган жок. Баракты жаңыртып, кайра аракет кылыңыз.",
  },
  ru: {
    withdraw: "Отозвать голос",
    title: "Отозвать этот голос?",
    message:
      "Если вы отзовёте свой выбор, опубликованные результаты не изменятся. Если активность откроют заново, этот выбор не будет учитываться и вы сможете снова проголосовать.",
    cancel: "Отмена",
    failure:
      "Не удалось подтвердить отзыв голоса. Обновите страницу и попробуйте ещё раз.",
  },
  "zh-Hans": {
    withdraw: "撤回投票",
    title: "撤回这一票？",
    message:
      "撤回这次选择不会改变已发布的结果。如果活动重新开放，这次选择将不再计入结果，届时你才能重新投票。",
    cancel: "取消",
    failure: "未能确认撤回。请刷新页面后重试。",
  },
  "zh-Hant": {
    withdraw: "撤回投票",
    title: "要撤回這一票嗎？",
    message:
      "撤回這次選擇不會改變已發布的結果。若活動重新開放，這次選擇將不再計入結果，屆時你才能再次投票。",
    cancel: "取消",
    failure: "未能確認撤回。請重新整理頁面後再試一次。",
  },
} satisfies Record<
  SupportedDisplayLanguageCodes,
  ClosedVoteWithdrawalTranslations
>;
