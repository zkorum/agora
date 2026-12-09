import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationRequirementBannerTranslations {
  requiredAccessTitle: string;
  requiredAccessMessage: string;
  surveyCompleteTitle: string;
  surveyUpdateTitle: string;
  surveyWithdrawnTitle: string;
  surveyInProgressTitle: string;
  requiredSurveyTitle: string;
  surveyUnavailableTitle: string;
  surveyUpToDateMessage: string;
  surveyChangedMessage: string;
  surveyWithdrawnMessage: string;
  surveyInProgressRequiredMessage: string;
  requiredSurveyMessage: string;
  continueLabel: string;
  reviewAnswersLabel: string;
  updateAnswersLabel: string;
  resumeSurveyLabel: string;
  continueSurveyLabel: string;
  openSurveyLabel: string;
  startSurveyLabel: string;
}

export const conversationRequirementBannerTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationRequirementBannerTranslations
> = {
  en: {
    requiredAccessTitle: "Complete required steps",
    requiredAccessMessage:
      "Complete the required access steps, then continue to the survey.",
    surveyCompleteTitle: "Survey complete",
    surveyUpdateTitle: "Survey update needed",
    surveyWithdrawnTitle: "Survey response withdrawn",
    surveyInProgressTitle: "Survey in progress",
    requiredSurveyTitle: "Survey required",
    surveyUnavailableTitle: "Survey unavailable",
    surveyUpToDateMessage:
      "Your answers are up to date for this conversation.",
    surveyChangedMessage:
      "This survey changed. Update your answers to keep participating.",
    surveyWithdrawnMessage:
      "Resume the survey if you want to participate again.",
    surveyInProgressRequiredMessage:
      "Continue the survey to unlock participation in this conversation.",
    requiredSurveyMessage:
      "Complete the survey before you participate in this conversation.",
    continueLabel: "Continue",
    reviewAnswersLabel: "Review answers",
    updateAnswersLabel: "Update answers",
    resumeSurveyLabel: "Resume survey",
    continueSurveyLabel: "Continue survey",
    openSurveyLabel: "Open survey",
    startSurveyLabel: "Start survey",
  },
  de: {
    requiredAccessTitle: "Erforderliche Schritte abschließen",
    requiredAccessMessage:
      "Schließen Sie die erforderlichen Zugriffs-Schritte ab und fahren Sie dann mit der Umfrage fort.",
    surveyCompleteTitle: "Umfrage abgeschlossen",
    surveyUpdateTitle: "Umfrage-Update erforderlich",
    surveyWithdrawnTitle: "Antworten auf die Umfrage zurückgezogen",
    surveyInProgressTitle: "Umfrage läuft",
    requiredSurveyTitle: "Umfrage erforderlich",
    surveyUnavailableTitle: "Umfrage nicht verfügbar",
    surveyUpToDateMessage: "Ihre Antworten sind für diese Diskussion aktuell.",
    surveyChangedMessage:
      "Diese Umfrage wurde geändert. Aktualisieren Sie Ihre Antworten, um weiterhin teilzunehmen.",
    surveyWithdrawnMessage:
      "Setzen Sie die Umfrage fort, wenn Sie erneut teilnehmen möchten.",
    surveyInProgressRequiredMessage:
      "Fahren Sie mit der Umfrage fort, um die Teilnahme an dieser Diskussion zu ermöglichen.",
    requiredSurveyMessage:
      "Bitte schließen Sie die Umfrage ab, bevor Sie an dieser Diskussion teilnehmen.",
    continueLabel: "Weiter",
    reviewAnswersLabel: "Antworten überprüfen",
    updateAnswersLabel: "Antworten aktualisieren",
    resumeSurveyLabel: "Umfrage fortsetzen",
    continueSurveyLabel: "Umfrage fortsetzen",
    openSurveyLabel: "Umfrage öffnen",
    startSurveyLabel: "Umfrage starten",
  },
  hi: {
    requiredAccessTitle: "आवश्यक चरण पूरे करें",
    requiredAccessMessage:
      "आवश्यक पहुँच चरण पूरे करें, फिर सर्वेक्षण पर आगे बढ़ें।",
    surveyCompleteTitle: "सर्वेक्षण पूरा हुआ",
    surveyUpdateTitle: "सर्वेक्षण अपडेट की आवश्यकता है",
    surveyWithdrawnTitle: "सर्वेक्षण के जवाब वापस ले लिए गए हैं",
    surveyInProgressTitle: "सर्वेक्षण प्रगति पर है",
    requiredSurveyTitle: "सर्वेक्षण आवश्यक है",
    surveyUnavailableTitle: "सर्वेक्षण उपलब्ध नहीं है",
    surveyUpToDateMessage: "इस चर्चा के लिए आपके उत्तर अद्यतन हैं।",
    surveyChangedMessage:
      "इस सर्वेक्षण में बदलाव हुआ है। भाग लेने के लिए अपने उत्तर अपडेट करें।",
    surveyWithdrawnMessage:
      "यदि आप फिर से भाग लेना चाहते हैं तो सर्वेक्षण फिर से शुरू करें।",
    surveyInProgressRequiredMessage:
      "इस चर्चा में भाग लेने के लिए सर्वेक्षण जारी रखें।",
    requiredSurveyMessage: "इस चर्चा में भाग लेने से पहले सर्वेक्षण पूरा करें।",
    continueLabel: "जारी रखें",
    reviewAnswersLabel: "उत्तरों की समीक्षा करें",
    updateAnswersLabel: "उत्तर अपडेट करें",
    resumeSurveyLabel: "सर्वेक्षण फिर से शुरू करें",
    continueSurveyLabel: "सर्वेक्षण जारी रखें",
    openSurveyLabel: "सर्वेक्षण खोलें",
    startSurveyLabel: "सर्वेक्षण शुरू करें",
  },
  ar: {
    requiredAccessTitle: "أكمل الخطوات المطلوبة",
    requiredAccessMessage:
      "أكمل خطوات الوصول المطلوبة ثم تابع إلى الاستبيان.",
    surveyCompleteTitle: "الاستبيان مكتمل",
    surveyUpdateTitle: "يلزم تحديث الاستبيان",
    surveyWithdrawnTitle: "تم سحب رد الاستبيان",
    surveyInProgressTitle: "الاستبيان قيد التقدم",
    requiredSurveyTitle: "الاستبيان مطلوب",
    surveyUnavailableTitle: "الاستبيان غير متاح",
    surveyUpToDateMessage:
      "إجاباتك محدثة لهذه المحادثة.",
    surveyChangedMessage:
      "تغير هذا الاستبيان. حدّث إجاباتك لمواصلة المشاركة.",
    surveyWithdrawnMessage:
      "استأنف الاستبيان إذا أردت المشاركة مرة أخرى.",
    surveyInProgressRequiredMessage:
      "تابع الاستبيان لفتح المشاركة في هذه المحادثة.",
    requiredSurveyMessage:
      "أكمل الاستبيان قبل المشاركة في هذه المحادثة.",
    continueLabel: "متابعة",
    reviewAnswersLabel: "مراجعة الإجابات",
    updateAnswersLabel: "تحديث الإجابات",
    resumeSurveyLabel: "استئناف الاستبيان",
    continueSurveyLabel: "متابعة الاستبيان",
    openSurveyLabel: "فتح الاستبيان",
    startSurveyLabel: "بدء الاستبيان",
  },
  es: {
    requiredAccessTitle: "Complete los pasos requeridos",
    requiredAccessMessage:
      "Complete los pasos de acceso requeridos y luego continúe a la encuesta.",
    surveyCompleteTitle: "Encuesta completada",
    surveyUpdateTitle: "La encuesta necesita actualización",
    surveyWithdrawnTitle: "La respuesta de la encuesta fue retirada",
    surveyInProgressTitle: "Encuesta en progreso",
    requiredSurveyTitle: "Encuesta obligatoria",
    surveyUnavailableTitle: "Encuesta no disponible",
    surveyUpToDateMessage:
      "Sus respuestas están actualizadas para esta conversación.",
    surveyChangedMessage:
      "Esta encuesta cambió. Actualice sus respuestas para seguir participando.",
    surveyWithdrawnMessage:
      "Reanude la encuesta si quiere participar de nuevo.",
    surveyInProgressRequiredMessage:
      "Continúe la encuesta para desbloquear la participación en esta conversación.",
    requiredSurveyMessage:
      "Complete la encuesta antes de participar en esta conversación.",
    continueLabel: "Continuar",
    reviewAnswersLabel: "Revisar respuestas",
    updateAnswersLabel: "Actualizar respuestas",
    resumeSurveyLabel: "Reanudar encuesta",
    continueSurveyLabel: "Continuar encuesta",
    openSurveyLabel: "Abrir encuesta",
    startSurveyLabel: "Comenzar encuesta",
  },
  fa: {
    requiredAccessTitle: "مراحل لازم را کامل کنید",
    requiredAccessMessage:
      "مراحل لازم برای دسترسی را کامل کنید، سپس به نظرسنجی ادامه دهید.",
    surveyCompleteTitle: "نظرسنجی کامل شد",
    surveyUpdateTitle: "نظرسنجی نیاز به به‌روزرسانی دارد",
    surveyWithdrawnTitle: "پاسخ نظرسنجی پس گرفته شده است",
    surveyInProgressTitle: "نظرسنجی در حال انجام است",
    requiredSurveyTitle: "نظرسنجی الزامی است",
    surveyUnavailableTitle: "نظرسنجی در دسترس نیست",
    surveyUpToDateMessage:
      "پاسخ‌های شما برای این گفتگو به‌روز هستند.",
    surveyChangedMessage:
      "این نظرسنجی تغییر کرده است. برای ادامه مشارکت پاسخ‌های خود را به‌روزرسانی کنید.",
    surveyWithdrawnMessage:
      "اگر می‌خواهید دوباره مشارکت کنید، نظرسنجی را از سر بگیرید.",
    surveyInProgressRequiredMessage:
      "برای باز شدن امکان مشارکت در این گفتگو، نظرسنجی را ادامه دهید.",
    requiredSurveyMessage:
      "پیش از مشارکت در این گفتگو، نظرسنجی را کامل کنید.",
    continueLabel: "ادامه",
    reviewAnswersLabel: "بازبینی پاسخ‌ها",
    updateAnswersLabel: "به‌روزرسانی پاسخ‌ها",
    resumeSurveyLabel: "ادامه نظرسنجی",
    continueSurveyLabel: "ادامه نظرسنجی",
    openSurveyLabel: "باز کردن نظرسنجی",
    startSurveyLabel: "شروع نظرسنجی",
  },
  fr: {
    requiredAccessTitle: "Terminez les étapes requises",
    requiredAccessMessage:
      "Terminez les étapes d'accès requises, puis continuez vers le questionnaire.",
    surveyCompleteTitle: "Questionnaire terminé",
    surveyUpdateTitle: "Le questionnaire doit être mis à jour",
    surveyWithdrawnTitle: "La réponse au questionnaire a été retirée",
    surveyInProgressTitle: "Questionnaire en cours",
    requiredSurveyTitle: "Questionnaire requis",
    surveyUnavailableTitle: "Questionnaire indisponible",
    surveyUpToDateMessage:
      "Vos réponses sont à jour pour cette conversation.",
    surveyChangedMessage:
      "Ce questionnaire a changé. Mettez vos réponses à jour pour continuer à participer.",
    surveyWithdrawnMessage:
      "Reprenez le questionnaire si vous souhaitez participer à nouveau.",
    surveyInProgressRequiredMessage:
      "Continuez le questionnaire pour débloquer la participation à cette conversation.",
    requiredSurveyMessage:
      "Terminez le questionnaire avant de participer à cette conversation.",
    continueLabel: "Continuer",
    reviewAnswersLabel: "Voir les réponses",
    updateAnswersLabel: "Mettre à jour les réponses",
    resumeSurveyLabel: "Reprendre le questionnaire",
    continueSurveyLabel: "Continuer le questionnaire",
    openSurveyLabel: "Ouvrir le questionnaire",
    startSurveyLabel: "Commencer le questionnaire",
  },
  he: {
    requiredAccessTitle: "השלימו את השלבים הנדרשים",
    requiredAccessMessage:
      "השלימו את שלבי הגישה הנדרשים ואז המשיכו לסקר.",
    surveyCompleteTitle: "הסקר הושלם",
    surveyUpdateTitle: "צריך לעדכן את הסקר",
    surveyWithdrawnTitle: "תגובת הסקר נמשכה",
    surveyInProgressTitle: "הסקר בתהליך",
    requiredSurveyTitle: "הסקר נדרש",
    surveyUnavailableTitle: "הסקר לא זמין",
    surveyUpToDateMessage:
      "התשובות שלכם מעודכנות לשיחה הזו.",
    surveyChangedMessage:
      "הסקר הזה השתנה. עדכנו את התשובות שלכם כדי להמשיך להשתתף.",
    surveyWithdrawnMessage:
      "חזרו לסקר אם תרצו להשתתף שוב.",
    surveyInProgressRequiredMessage:
      "המשיכו את הסקר כדי לפתוח השתתפות בשיחה הזו.",
    requiredSurveyMessage:
      "השלימו את הסקר לפני שתשתתפו בשיחה הזו.",
    continueLabel: "המשך",
    reviewAnswersLabel: "עיון בתשובות",
    updateAnswersLabel: "עדכון תשובות",
    resumeSurveyLabel: "המשך הסקר",
    continueSurveyLabel: "המשך הסקר",
    openSurveyLabel: "פתיחת הסקר",
    startSurveyLabel: "התחלת הסקר",
  },
  ja: {
    requiredAccessTitle: "必要な手順を完了してください",
    requiredAccessMessage:
      "必要なアクセス手順を完了してからアンケートに進んでください。",
    surveyCompleteTitle: "アンケート完了",
    surveyUpdateTitle: "アンケートの更新が必要です",
    surveyWithdrawnTitle: "アンケート回答は取り下げられました",
    surveyInProgressTitle: "アンケート回答中",
    requiredSurveyTitle: "必須アンケート",
    surveyUnavailableTitle: "アンケートは利用できません",
    surveyUpToDateMessage:
      "この会話に対するあなたの回答は最新です。",
    surveyChangedMessage:
      "このアンケートは変更されました。参加を続けるには回答を更新してください。",
    surveyWithdrawnMessage:
      "もう一度参加したい場合はアンケートを再開してください。",
    surveyInProgressRequiredMessage:
      "この会話に参加するにはアンケートを続けてください。",
    requiredSurveyMessage:
      "この会話に参加する前にアンケートを完了してください。",
    continueLabel: "続ける",
    reviewAnswersLabel: "回答を確認",
    updateAnswersLabel: "回答を更新",
    resumeSurveyLabel: "アンケートを再開",
    continueSurveyLabel: "アンケートを続ける",
    openSurveyLabel: "アンケートを開く",
    startSurveyLabel: "アンケートを開始",
  },
  ky: {
    requiredAccessTitle: "Талап кылынган кадамдарды бүтүрүңүз",
    requiredAccessMessage:
      "Талап кылынган жетүү кадамдарын бүтүрүп, андан кийин сурамжылоого өтүңүз.",
    surveyCompleteTitle: "Сурамжылоо аяктады",
    surveyUpdateTitle: "Сурамжылоону жаңыртуу керек",
    surveyWithdrawnTitle: "Сурамжылоо жообу кайтарылып алынды",
    surveyInProgressTitle: "Сурамжылоо жүрүп жатат",
    requiredSurveyTitle: "Сурамжылоо милдеттүү",
    surveyUnavailableTitle: "Сурамжылоо жеткиликсиз",
    surveyUpToDateMessage:
      "Бул сүйлөшүү үчүн жоопторуңуз актуалдуу.",
    surveyChangedMessage:
      "Бул сурамжылоо өзгөрдү. Катышууну улантуу үчүн жоопторуңузду жаңыртыңыз.",
    surveyWithdrawnMessage:
      "Кайра катышкыңыз келсе, сурамжылоону улантыңыз.",
    surveyInProgressRequiredMessage:
      "Бул сүйлөшүүгө катышуу үчүн сурамжылоону улантыңыз.",
    requiredSurveyMessage:
      "Бул сүйлөшүүгө катышуудан мурун сурамжылоону толтуруңуз.",
    continueLabel: "Улантуу",
    reviewAnswersLabel: "Жоопторду көрүү",
    updateAnswersLabel: "Жоопторду жаңыртуу",
    resumeSurveyLabel: "Сурамжылоону улантуу",
    continueSurveyLabel: "Сурамжылоону улантуу",
    openSurveyLabel: "Сурамжылоону ачуу",
    startSurveyLabel: "Сурамжылоону баштоо",
  },
  ru: {
    requiredAccessTitle: "Выполните обязательные шаги",
    requiredAccessMessage:
      "Выполните обязательные шаги доступа, затем перейдите к опросу.",
    surveyCompleteTitle: "Опрос завершён",
    surveyUpdateTitle: "Опрос нужно обновить",
    surveyWithdrawnTitle: "Ответ на опрос отозван",
    surveyInProgressTitle: "Опрос в процессе",
    requiredSurveyTitle: "Опрос обязателен",
    surveyUnavailableTitle: "Опрос недоступен",
    surveyUpToDateMessage:
      "Ваши ответы для этой беседы актуальны.",
    surveyChangedMessage:
      "Этот опрос изменился. Обновите ответы, чтобы продолжить участие.",
    surveyWithdrawnMessage:
      "Возобновите опрос, если хотите снова участвовать.",
    surveyInProgressRequiredMessage:
      "Продолжите опрос, чтобы разблокировать участие в этой беседе.",
    requiredSurveyMessage:
      "Завершите опрос, прежде чем участвовать в этой беседе.",
    continueLabel: "Продолжить",
    reviewAnswersLabel: "Просмотреть ответы",
    updateAnswersLabel: "Обновить ответы",
    resumeSurveyLabel: "Возобновить опрос",
    continueSurveyLabel: "Продолжить опрос",
    openSurveyLabel: "Открыть опрос",
    startSurveyLabel: "Начать опрос",
  },
  "zh-Hans": {
    requiredAccessTitle: "请完成必需步骤",
    requiredAccessMessage:
      "请先完成所需的访问步骤，然后继续填写问卷。",
    surveyCompleteTitle: "问卷已完成",
    surveyUpdateTitle: "问卷需要更新",
    surveyWithdrawnTitle: "问卷回复已撤回",
    surveyInProgressTitle: "问卷进行中",
    requiredSurveyTitle: "必须完成问卷",
    surveyUnavailableTitle: "问卷不可用",
    surveyUpToDateMessage: "你对这场对话的回答已经是最新的。",
    surveyChangedMessage:
      "此问卷已更改。请更新你的回答以继续参与。",
    surveyWithdrawnMessage: "如果你想再次参与，请恢复填写问卷。",
    surveyInProgressRequiredMessage:
      "继续填写问卷后，才能参与这场对话。",
    requiredSurveyMessage: "请先完成问卷，再参与这场对话。",
    continueLabel: "继续",
    reviewAnswersLabel: "查看回答",
    updateAnswersLabel: "更新回答",
    resumeSurveyLabel: "继续问卷",
    continueSurveyLabel: "继续问卷",
    openSurveyLabel: "打开问卷",
    startSurveyLabel: "开始问卷",
  },
  "zh-Hant": {
    requiredAccessTitle: "請完成必要步驟",
    requiredAccessMessage:
      "請先完成所需的存取步驟，然後繼續填寫問卷。",
    surveyCompleteTitle: "問卷已完成",
    surveyUpdateTitle: "問卷需要更新",
    surveyWithdrawnTitle: "問卷回覆已撤回",
    surveyInProgressTitle: "問卷進行中",
    requiredSurveyTitle: "必須完成問卷",
    surveyUnavailableTitle: "問卷不可用",
    surveyUpToDateMessage: "你對這場對話的回答已是最新。",
    surveyChangedMessage:
      "此問卷已變更。請更新你的回答以繼續參與。",
    surveyWithdrawnMessage: "如果你想再次參與，請恢復填寫問卷。",
    surveyInProgressRequiredMessage:
      "繼續填寫問卷後，才能參與這場對話。",
    requiredSurveyMessage: "請先完成問卷，再參與這場對話。",
    continueLabel: "繼續",
    reviewAnswersLabel: "查看回答",
    updateAnswersLabel: "更新回答",
    resumeSurveyLabel: "繼續問卷",
    continueSurveyLabel: "繼續問卷",
    openSurveyLabel: "開啟問卷",
    startSurveyLabel: "開始問卷",
  },
};
