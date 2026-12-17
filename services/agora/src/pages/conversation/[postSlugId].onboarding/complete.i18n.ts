import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationEmailUpdateOnboardingTranslations {
  emailUpdateTitle: string;
  emailUpdateDescription: string;
  emailUpdateSummaryLoadError: string;
  emailUpdateConfirmationError: string;
  retryLabel: string;
  emailUpdatePreferenceSaveError: string;
}

export const conversationEmailUpdateOnboardingTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationEmailUpdateOnboardingTranslations
> = {
  en: {
    emailUpdateConfirmationError:
      "We couldn’t confirm whether your choice was saved. Try again to check.",
    emailUpdateTitle: "Stay up to date",
    emailUpdateDescription:
      "Get updates on new statements, progress, and consultation results.",
    emailUpdateSummaryLoadError: "Email Update choices could not be loaded.",
    retryLabel: "Try again",
    emailUpdatePreferenceSaveError:
      "Your Email Update choice could not be saved. Please try again.",
  },
  de: {
    emailUpdateConfirmationError:
      "Wir konnten nicht prüfen, ob Ihre Auswahl gespeichert wurde. Versuchen Sie die Prüfung erneut.",
    emailUpdateTitle: "Bleiben Sie auf dem Laufenden",
    emailUpdateDescription:
      "Erhalten Sie Updates zu neuen Aussagen, dem Fortschritt und den Ergebnissen der Konsultation.",
    emailUpdateSummaryLoadError:
      "Die Einstellungen für E-Mail-Updates konnten nicht geladen werden.",
    retryLabel: "Erneut versuchen",
    emailUpdatePreferenceSaveError:
      "Ihre Auswahl für den E-Mail-Update konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  },
  hi: {
    emailUpdateConfirmationError:
      "हम पुष्टि नहीं कर सके कि आपका विकल्प सहेजा गया है या नहीं। फिर से जाँचें।",
    emailUpdateTitle: "अपडेट से जुड़े रहें",
    emailUpdateDescription:
      "नए कथनों, प्रगति और परामर्श परिणामों पर अपडेट प्राप्त करें।",
    emailUpdateSummaryLoadError: "ईमेल अपडेट विकल्प लोड नहीं हो सके।",
    retryLabel: "फिर से प्रयास करें",
    emailUpdatePreferenceSaveError:
      "आपके ईमेल अपडेट विकल्प को सहेजा नहीं जा सका। कृपया पुनः प्रयास करें।",
  },
  ar: {
    emailUpdateConfirmationError:
      "تعذّر التأكد من حفظ اختيارك. حاول التحقق مرة أخرى.",
    emailUpdateTitle: "مرحبًا بك في المحادثة",
    emailUpdateDescription:
      "اختر تفضيلك لتحديثات البريد الإلكتروني قبل المتابعة.",
    emailUpdateSummaryLoadError: "تعذر تحميل خيارات تحديثات البريد الإلكتروني.",
    retryLabel: "حاول مرة أخرى",
    emailUpdatePreferenceSaveError:
      "تعذر حفظ اختيار تحديثات البريد الإلكتروني. يُرجى المحاولة مرة أخرى.",
  },
  es: {
    emailUpdateConfirmationError:
      "No pudimos confirmar si se guardó su elección. Vuelva a comprobarlo.",
    emailUpdateTitle: "Le damos la bienvenida a la conversación",
    emailUpdateDescription:
      "Elija su preferencia de seguimiento por correo antes de continuar.",
    emailUpdateSummaryLoadError:
      "No se pudo cargar su preferencia de seguimiento por correo.",
    retryLabel: "Intentar de nuevo",
    emailUpdatePreferenceSaveError:
      "No se pudo guardar su preferencia de seguimiento por correo. Inténtelo de nuevo.",
  },
  fa: {
    emailUpdateConfirmationError:
      "نتوانستیم تأیید کنیم که انتخاب شما ذخیره شده است. دوباره بررسی کنید.",
    emailUpdateTitle: "به گفت‌وگو خوش آمدید",
    emailUpdateDescription:
      "پیش از ادامه، ترجیح خود را برای به‌روزرسانی‌های ایمیلی انتخاب کنید.",
    emailUpdateSummaryLoadError: "گزینه‌های به‌روزرسانی ایمیلی بارگیری نشد.",
    retryLabel: "تلاش دوباره",
    emailUpdatePreferenceSaveError:
      "انتخاب به‌روزرسانی ایمیلی شما ذخیره نشد. دوباره تلاش کنید.",
  },
  fr: {
    emailUpdateConfirmationError:
      "Nous n’avons pas pu vérifier si votre choix a été enregistré. Relancez la vérification.",
    emailUpdateTitle: "Gardez le fil de la consultation",
    emailUpdateDescription:
      "Recevez les nouvelles propositions, les avancées et le bilan de la consultation.",
    emailUpdateSummaryLoadError:
      "Votre préférence de suivi par e-mail n’a pas pu être chargée.",
    retryLabel: "Réessayer",
    emailUpdatePreferenceSaveError:
      "Votre préférence de suivi par e-mail n’a pas pu être enregistrée. Veuillez réessayer.",
  },
  he: {
    emailUpdateConfirmationError:
      "לא ניתן היה לוודא אם הבחירה נשמרה. נסו לבדוק שוב.",
    emailUpdateTitle: "ברוכים הבאים לשיחה",
    emailUpdateDescription: "יש לבחור את העדפת העדכונים בדוא״ל לפני שממשיכים.",
    emailUpdateSummaryLoadError:
      "לא ניתן היה לטעון את אפשרויות העדכונים בדוא״ל.",
    retryLabel: "ניסיון נוסף",
    emailUpdatePreferenceSaveError:
      "לא ניתן היה לשמור את בחירת העדכונים בדוא״ל. נא לנסות שוב.",
  },
  ja: {
    emailUpdateConfirmationError:
      "選択が保存されたか確認できませんでした。もう一度確認してください。",
    emailUpdateTitle: "会話へようこそ",
    emailUpdateDescription:
      "続行する前に、メール更新の受信設定を選択してください。",
    emailUpdateSummaryLoadError: "メール更新の選択肢を読み込めませんでした。",
    retryLabel: "もう一度試す",
    emailUpdatePreferenceSaveError:
      "メール更新の選択を保存できませんでした。もう一度お試しください。",
  },
  ky: {
    emailUpdateConfirmationError:
      "Тандооңуз сакталганын ырастай алган жокпуз. Кайра текшериңиз.",
    emailUpdateTitle: "Талкууга кош келиңиз",
    emailUpdateDescription:
      "Улантуудан мурун электрондук кат жаңыртуулары боюнча тандооңузду белгилеңиз.",
    emailUpdateSummaryLoadError: "Электрондук кат тандоолору жүктөлгөн жок.",
    retryLabel: "Кайра аракет кылуу",
    emailUpdatePreferenceSaveError:
      "Электрондук кат тандооңуз сакталган жок. Кайра аракет кылыңыз.",
  },
  ru: {
    emailUpdateConfirmationError:
      "Не удалось проверить, сохранился ли ваш выбор. Повторите проверку.",
    emailUpdateTitle: "Добро пожаловать в обсуждение",
    emailUpdateDescription:
      "Перед продолжением выберите настройку почтовых обновлений.",
    emailUpdateSummaryLoadError:
      "Не удалось загрузить настройки почтовых обновлений.",
    retryLabel: "Повторить",
    emailUpdatePreferenceSaveError:
      "Не удалось сохранить выбор почтовых обновлений. Повторите попытку.",
  },
  "zh-Hans": {
    emailUpdateConfirmationError:
      "无法确认你的选择是否已保存。请重试以再次检查。",
    emailUpdateTitle: "欢迎加入对话",
    emailUpdateDescription: "继续前，请选择是否接收邮件动态。",
    emailUpdateSummaryLoadError: "无法加载邮件更新选项。",
    retryLabel: "重试",
    emailUpdatePreferenceSaveError: "无法保存你的邮件更新选择。请重试。",
  },
  "zh-Hant": {
    emailUpdateConfirmationError:
      "無法確認你的選擇是否已儲存。請重試以再次檢查。",
    emailUpdateTitle: "歡迎加入對話",
    emailUpdateDescription: "繼續前，請選擇是否接收電子郵件動態。",
    emailUpdateSummaryLoadError: "無法載入電子郵件更新選項。",
    retryLabel: "重試",
    emailUpdatePreferenceSaveError: "無法儲存你的電子郵件更新選擇。請重試。",
  },
};
