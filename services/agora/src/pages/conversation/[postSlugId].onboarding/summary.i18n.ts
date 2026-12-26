import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationSurveySummaryTranslations {
  failedToLoadSurveyTitle: string;
  tryAgainLabel: string;
  reviewAnswersTitle: string;
  continueSurveyTitle: string;
  summaryDescriptionComplete: string;
  summaryDescriptionPending: string;
  questionStatusSaved: string;
  questionStatusPassed: string;
  questionStatusNeedsUpdate: string;
  questionStatusRequiredMissing: string;
  questionStatusNotAnswered: string;
  editAnswerLabel: string;
  withdrawProject: string;
  withdrawActivity: string;
  withdrawDialogCancelLabel: string;
  confirmProject: string;
  confirmActivity: string;
  withdrawalExports: string;
  failedToWithdrawMessage: string;
}

export const conversationSurveySummaryTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationSurveySummaryTranslations
> = {
  en: {
    failedToLoadSurveyTitle: "Failed to load survey",
    tryAgainLabel: "Try again",
    reviewAnswersTitle: "Review your answers",
    continueSurveyTitle: "Continue your survey",
    summaryDescriptionComplete:
      "Review or edit your survey answers before going back to the conversation.",
    summaryDescriptionPending:
      "Some questions still need attention before participation is fully unlocked.",
    questionStatusSaved: "Saved",
    questionStatusPassed: "Passed",
    questionStatusNeedsUpdate: "Needs update",
    questionStatusRequiredMissing: "Required",
    questionStatusNotAnswered: "Not answered",
    editAnswerLabel: "Edit",
    withdrawProject: "Withdraw project answers",
    withdrawActivity: "Withdraw activity answers",
    withdrawDialogCancelLabel: "Cancel",
    confirmProject:
      "Withdraw your project answers? Your votes won’t count in open or reopened activities across this project. Your activity answers and saved results will stay.",
    confirmActivity:
      "Withdraw your answers for this activity? Your votes here won’t count while the activity is open or if it reopens. Your project answers and saved results will stay.",
    withdrawalExports:
      "Exports that captured your answers before withdrawal may still include them. Downloaded copies can’t be recalled.",
    failedToWithdrawMessage: "Failed to withdraw your survey response.",
  },
  de: {
    failedToLoadSurveyTitle: "Umfrage konnte nicht geladen werden",
    tryAgainLabel: "Erneut versuchen",
    reviewAnswersTitle: "Ihre Antworten überprüfen",
    continueSurveyTitle: "Ihre Umfrage fortführen",
    summaryDescriptionComplete:
      "Überprüfen oder bearbeiten Sie Ihre Umfrageantworten, bevor Sie zur Diskussion zurückkehren.",
    summaryDescriptionPending:
      "Einige Fragen erfordern noch Aufmerksamkeit, bevor die Teilnahme vollständig freigeschaltet wird.",
    questionStatusSaved: "Gespeichert",
    questionStatusPassed: "Bestanden",
    questionStatusNeedsUpdate: "Benötigt Aktualisierung",
    questionStatusRequiredMissing: "Erforderlich",
    questionStatusNotAnswered: "Nicht beantwortet",
    editAnswerLabel: "Bearbeiten",
    withdrawProject: "Projektantworten zurückziehen",
    withdrawActivity: "Antworten zur Aktivität zurückziehen",
    withdrawDialogCancelLabel: "Abbrechen",
    confirmProject:
      "Projektantworten zurückziehen? Ihre Stimmen zählen dann in allen offenen oder wieder geöffneten Aktivitäten dieses Projekts nicht mehr. Ihre Antworten zu einzelnen Aktivitäten und gespeicherte Ergebnisse bleiben erhalten.",
    confirmActivity:
      "Antworten zu dieser Aktivität zurückziehen? Ihre Stimmen zählen hier nicht mehr, solange die Aktivität offen ist oder wenn sie wieder geöffnet wird. Ihre Projektantworten und gespeicherte Ergebnisse bleiben erhalten.",
    withdrawalExports:
      "Exporte können bereits ausgelesene Antworten weiterhin enthalten. Heruntergeladene Kopien lassen sich nicht zurückholen.",
    failedToWithdrawMessage:
      "Es ist fehlgeschlagen, Ihre Umfrageantwort zurückzuziehen.",
  },
  hi: {
    failedToLoadSurveyTitle: "सर्वेक्षण लोड करने में विफल",
    tryAgainLabel: "फिर से प्रयास करें",
    reviewAnswersTitle: "अपने उत्तरों की समीक्षा करें",
    continueSurveyTitle: "अपना सर्वेक्षण जारी रखें",
    summaryDescriptionComplete:
      "चर्चा पर वापस जाने से पहले अपने सर्वेक्षण उत्तरों की समीक्षा करें या संपादित करें।",
    summaryDescriptionPending:
      "पूरी भागीदारी अनलॉक होने से पहले कुछ प्रश्नों पर ध्यान देने की आवश्यकता है।",
    questionStatusSaved: "सहेजा गया",
    questionStatusPassed: "पारित",
    questionStatusNeedsUpdate: "अपडेट की आवश्यकता है",
    questionStatusRequiredMissing: "आवश्यक",
    questionStatusNotAnswered: "उत्तर नहीं दिया गया",
    editAnswerLabel: "संपादित करें",
    withdrawProject: "परियोजना के अपने उत्तर वापस लें",
    withdrawActivity: "गतिविधि के अपने उत्तर वापस लें",
    withdrawDialogCancelLabel: "रद्द करें",
    confirmProject:
      "परियोजना के अपने उत्तर वापस लें? इस परियोजना की जो गतिविधियाँ अभी खुली हैं या फिर से खुलेंगी, उनमें आपके वोट नहीं गिने जाएँगे। गतिविधियों के आपके उत्तर और सहेजे गए परिणाम बने रहेंगे।",
    confirmActivity:
      "इस गतिविधि के अपने उत्तर वापस लें? अगर यह गतिविधि अभी खुली है या फिर से खुलती है, तो यहाँ आपके वोट नहीं गिने जाएँगे। परियोजना के आपके उत्तर और सहेजे गए परिणाम बने रहेंगे।",
    withdrawalExports:
      "अगर निर्यात के लिए आपके उत्तर पहले ही पढ़ लिए गए हैं, तो वे फ़ाइल में शामिल हो सकते हैं। डाउनलोड की गई प्रतियाँ वापस नहीं ली जा सकतीं।",
    failedToWithdrawMessage: "आपके सर्वेक्षण उत्तर को वापस लेने में विफल रहा।",
  },
  ar: {
    failedToLoadSurveyTitle: "فشل تحميل الاستبيان",
    tryAgainLabel: "حاول مرة أخرى",
    reviewAnswersTitle: "راجع إجاباتك",
    continueSurveyTitle: "واصل استبيانك",
    summaryDescriptionComplete: "إجابات الاستبيان الخاصة بك محفوظة ومحدّثة.",
    summaryDescriptionPending:
      "لا تزال بعض الأسئلة تحتاج إلى انتباه قبل فتح المشاركة بالكامل.",
    questionStatusSaved: "محفوظ",
    questionStatusPassed: "تم التخطي",
    questionStatusNeedsUpdate: "يحتاج إلى تحديث",
    questionStatusRequiredMissing: "مطلوب",
    questionStatusNotAnswered: "غير مُجاب عليه",
    editAnswerLabel: "تعديل",
    withdrawProject: "سحب إجاباتي عن أسئلة المشروع",
    withdrawActivity: "سحب إجاباتي عن أسئلة النشاط",
    withdrawDialogCancelLabel: "إلغاء",
    confirmProject:
      "هل تريد سحب إجاباتك عن أسئلة المشروع؟ لن تُحتسب أصواتك في أيّ نشاط مفتوح أو يُعاد فتحه ضمن هذا المشروع. ستبقى إجاباتك الخاصة بكل نشاط والنتائج المحفوظة كما هي.",
    confirmActivity:
      "هل تريد سحب إجاباتك عن أسئلة هذا النشاط؟ لن تُحتسب أصواتك هنا ما دام النشاط مفتوحًا أو إذا أُعيد فتحه. ستبقى إجاباتك عن أسئلة المشروع والنتائج المحفوظة كما هي.",
    withdrawalExports:
      "قد تتضمن الملفات المصدّرة إجاباتك إذا قُرئت قبل السحب. ولا يمكن استرجاع النسخ التي نُزّلت.",
    failedToWithdrawMessage: "فشل سحب رد الاستبيان الخاص بك.",
  },
  es: {
    failedToLoadSurveyTitle: "No se pudo cargar la encuesta",
    tryAgainLabel: "Intentar de nuevo",
    reviewAnswersTitle: "Revise sus respuestas",
    continueSurveyTitle: "Continúe su encuesta",
    summaryDescriptionComplete:
      "Sus respuestas a la encuesta están guardadas y actualizadas.",
    summaryDescriptionPending:
      "Algunas preguntas aún requieren atención antes de desbloquear totalmente la participación.",
    questionStatusSaved: "Guardada",
    questionStatusPassed: "Omitida",
    questionStatusNeedsUpdate: "Necesita actualización",
    questionStatusRequiredMissing: "Obligatoria",
    questionStatusNotAnswered: "Sin responder",
    editAnswerLabel: "Editar",
    withdrawProject: "Retirar mis respuestas del proyecto",
    withdrawActivity: "Retirar mis respuestas de la actividad",
    withdrawDialogCancelLabel: "Cancelar",
    confirmProject:
      "¿Retirar tus respuestas del proyecto? Tus votos no contarán en las actividades abiertas de este proyecto ni en las que se reabran. Se conservarán tus respuestas de cada actividad y los resultados guardados.",
    confirmActivity:
      "¿Retirar tus respuestas de esta actividad? Tus votos en esta actividad no contarán mientras esté abierta ni si se reabre. Se conservarán tus respuestas del proyecto y los resultados guardados.",
    withdrawalExports:
      "Las exportaciones que ya hayan leído sus respuestas aún pueden incluirlas. No se pueden recuperar las copias descargadas.",
    failedToWithdrawMessage: "No se pudo retirar su respuesta de la encuesta.",
  },
  fa: {
    failedToLoadSurveyTitle: "بارگیری نظرسنجی انجام نشد",
    tryAgainLabel: "تلاش دوباره",
    reviewAnswersTitle: "پاسخ‌های خود را مرور کنید",
    continueSurveyTitle: "نظرسنجی خود را ادامه دهید",
    summaryDescriptionComplete:
      "پاسخ‌های نظرسنجی شما ذخیره شده و به‌روز هستند.",
    summaryDescriptionPending:
      "پیش از باز شدن کامل مشارکت، بعضی پرسش‌ها هنوز نیاز به توجه دارند.",
    questionStatusSaved: "ذخیره شده",
    questionStatusPassed: "صرف‌نظر شده",
    questionStatusNeedsUpdate: "نیاز به به‌روزرسانی دارد",
    questionStatusRequiredMissing: "الزامی",
    questionStatusNotAnswered: "پاسخ داده نشده",
    editAnswerLabel: "ویرایش",
    withdrawProject: "پس گرفتن پاسخ‌های نظرسنجی پروژه",
    withdrawActivity: "پس گرفتن پاسخ‌های نظرسنجی فعالیت",
    withdrawDialogCancelLabel: "لغو",
    confirmProject:
      "پاسخ‌هایتان به نظرسنجی پروژه را پس می‌گیرید؟ رأی‌هایتان در فعالیت‌های این پروژه که باز هستند یا دوباره باز می‌شوند، دیگر شمرده نمی‌شوند. پاسخ‌هایتان به نظرسنجی‌های فعالیت‌ها و نتایج ذخیره‌شده باقی می‌مانند.",
    confirmActivity:
      "پاسخ‌هایتان به نظرسنجی این فعالیت را پس می‌گیرید؟ اگر این فعالیت باز باشد یا دوباره باز شود، رأی‌هایتان در آن شمرده نمی‌شوند. پاسخ‌هایتان به نظرسنجی پروژه و نتایج ذخیره‌شده باقی می‌مانند.",
    withdrawalExports:
      "اگر هنگام تهیهٔ خروجی، پاسخ‌هایتان پیش‌تر خوانده شده باشند، ممکن است همچنان در فایل بیایند. نسخه‌های دانلودشده را نمی‌توان پس گرفت.",
    failedToWithdrawMessage: "پس گرفتن پاسخ نظرسنجی شما انجام نشد.",
  },
  fr: {
    failedToLoadSurveyTitle: "Impossible de charger le questionnaire",
    tryAgainLabel: "Réessayer",
    reviewAnswersTitle: "Vérifiez vos réponses",
    continueSurveyTitle: "Continuez votre questionnaire",
    summaryDescriptionComplete:
      "Vos réponses au questionnaire sont enregistrées et à jour.",
    summaryDescriptionPending:
      "Certaines questions demandent encore votre attention avant de débloquer complètement la participation.",
    questionStatusSaved: "Enregistré",
    questionStatusPassed: "Ignorée",
    questionStatusNeedsUpdate: "À mettre à jour",
    questionStatusRequiredMissing: "Requis",
    questionStatusNotAnswered: "Sans réponse",
    editAnswerLabel: "Modifier",
    withdrawProject: "Retirer mes réponses au questionnaire du projet",
    withdrawActivity: "Retirer mes réponses au questionnaire de l’activité",
    withdrawDialogCancelLabel: "Annuler",
    confirmProject:
      "Retirer vos réponses au questionnaire du projet ? Vos votes ne compteront plus dans les activités ouvertes ou rouvertes de ce projet. Vos réponses aux questionnaires des activités et les résultats enregistrés seront conservés.",
    confirmActivity:
      "Retirer vos réponses pour cette activité ? Vos votes ne compteront plus dans cette activité tant qu’elle est ouverte ou si elle est rouverte. Vos réponses au questionnaire du projet et les résultats enregistrés seront conservés.",
    withdrawalExports:
      "Les exports ayant déjà lu vos réponses peuvent encore les inclure. Nous ne pouvons pas récupérer les copies téléchargées.",
    failedToWithdrawMessage:
      "Impossible de retirer votre réponse au questionnaire.",
  },
  he: {
    failedToLoadSurveyTitle: "טעינת הסקר נכשלה",
    tryAgainLabel: "לנסות שוב",
    reviewAnswersTitle: "עברו על התשובות שלכם",
    continueSurveyTitle: "המשיכו את הסקר שלכם",
    summaryDescriptionComplete: "תשובות הסקר שלכם שמורות ומעודכנות.",
    summaryDescriptionPending:
      "כמה שאלות עדיין דורשות תשומת לב לפני שההשתתפות תיפתח במלואה.",
    questionStatusSaved: "נשמר",
    questionStatusPassed: "דולג",
    questionStatusNeedsUpdate: "דורש עדכון",
    questionStatusRequiredMissing: "נדרש",
    questionStatusNotAnswered: "לא נענה",
    editAnswerLabel: "עריכה",
    withdrawProject: "משיכת התשובות לסקר הפרויקט",
    withdrawActivity: "משיכת התשובות לסקר הפעילות",
    withdrawDialogCancelLabel: "ביטול",
    confirmProject:
      "למשוך את התשובות שלך לסקר הפרויקט? הקולות שלך לא ייספרו בפעילויות הפרויקט שפתוחות כעת או שייפתחו מחדש. התשובות לסקרי הפעילויות והתוצאות השמורות יישארו ללא שינוי.",
    confirmActivity:
      "למשוך את התשובות שלך לסקר הפעילות הזו? הקולות שלך כאן לא ייספרו כל עוד הפעילות פתוחה או אם היא תיפתח מחדש. התשובות לסקר הפרויקט והתוצאות השמורות יישארו ללא שינוי.",
    withdrawalExports:
      "אם התשובות שלכם כבר נקראו לצורך ייצוא, הן עדיין עשויות להיכלל בקובץ. אין באפשרותנו לקחת בחזרה עותקים שכבר הורדו.",
    failedToWithdrawMessage: "משיכת תגובת הסקר נכשלה.",
  },
  ja: {
    failedToLoadSurveyTitle: "アンケートを読み込めませんでした",
    tryAgainLabel: "もう一度試す",
    reviewAnswersTitle: "回答を確認してください",
    continueSurveyTitle: "アンケートを続けてください",
    summaryDescriptionComplete: "アンケートの回答は保存され、最新の状態です。",
    summaryDescriptionPending:
      "参加が完全に解放される前に、まだ確認が必要な質問があります。",
    questionStatusSaved: "保存済み",
    questionStatusPassed: "スキップ済み",
    questionStatusNeedsUpdate: "更新が必要",
    questionStatusRequiredMissing: "必須",
    questionStatusNotAnswered: "未回答",
    editAnswerLabel: "編集",
    withdrawProject: "プロジェクト共通の回答を取り下げる",
    withdrawActivity: "このアクティビティの回答を取り下げる",
    withdrawDialogCancelLabel: "キャンセル",
    confirmProject:
      "プロジェクト共通の回答を取り下げますか？ このプロジェクトで進行中のアクティビティや今後再開されるアクティビティでは、あなたの票は集計されません。各アクティビティの回答と保存済みの結果は残ります。",
    confirmActivity:
      "このアクティビティの回答を取り下げますか？ このアクティビティが進行中の場合も、今後再開された場合も、ここでのあなたの票は集計されません。プロジェクト共通の回答と保存済みの結果は残ります。",
    withdrawalExports:
      "エクスポート処理ですでに読み込まれた回答は、ファイルに含まれる場合があります。ダウンロード済みのコピーは回収できません。",
    failedToWithdrawMessage: "アンケート回答を取り下げられませんでした。",
  },
  ky: {
    failedToLoadSurveyTitle: "Сурамжылоону жүктөө ишке ашкан жок",
    tryAgainLabel: "Кайра аракет кылуу",
    reviewAnswersTitle: "Жоопторуңузду карап чыгыңыз",
    continueSurveyTitle: "Сурамжылоону улантыңыз",
    summaryDescriptionComplete:
      "Талкууга кайтардан мурун сурамжылоодогу жоопторуңузду карап чыгыңыз же түзөтүңүз.",
    summaryDescriptionPending:
      "Катышуу толук ачылышы үчүн айрым суроолор дагы эле көңүл бурууну талап кылат.",
    questionStatusSaved: "Сакталган",
    questionStatusPassed: "Өткөрүп жиберилген",
    questionStatusNeedsUpdate: "Жаңыртуу керек",
    questionStatusRequiredMissing: "Милдеттүү",
    questionStatusNotAnswered: "Жооп берилген эмес",
    editAnswerLabel: "Түзөтүү",
    withdrawProject: "Долбоор боюнча жоопторумду кайтарып алуу",
    withdrawActivity: "Иш-чара боюнча жоопторумду кайтарып алуу",
    withdrawDialogCancelLabel: "Жокко чыгаруу",
    confirmProject:
      "Долбоор боюнча жоопторуңузду кайтарып аласызбы? Бул долбоордогу ачык же кайра ачылган иш-чараларда добуштарыңыз эсептелбейт. Иш-чаралар боюнча жоопторуңуз жана сакталган жыйынтыктар өзгөрбөйт.",
    confirmActivity:
      "Бул иш-чара боюнча жоопторуңузду кайтарып аласызбы? Иш-чара ачык турганда да, кайра ачылса да, бул жердеги добуштарыңыз эсептелбейт. Долбоор боюнча жоопторуңуз жана сакталган жыйынтыктар өзгөрбөйт.",
    withdrawalExports:
      "Экспорт учурунда жоопторуңуз окулуп калган болсо, алар файлга кириши мүмкүн. Жүктөлүп алынган көчүрмөлөрдү кайтарып алуу мүмкүн эмес.",
    failedToWithdrawMessage:
      "Сурамжылоо жообуңузду кайтарып алуу ишке ашкан жок.",
  },
  ru: {
    failedToLoadSurveyTitle: "Не удалось загрузить опрос",
    tryAgainLabel: "Попробовать снова",
    reviewAnswersTitle: "Проверьте свои ответы",
    continueSurveyTitle: "Продолжите опрос",
    summaryDescriptionComplete:
      "Просмотрите или измените свои ответы на опрос, прежде чем вернуться к обсуждению.",
    summaryDescriptionPending:
      "Некоторые вопросы всё ещё требуют внимания, прежде чем участие будет полностью открыто.",
    questionStatusSaved: "Сохранено",
    questionStatusPassed: "Пропущено",
    questionStatusNeedsUpdate: "Требует обновления",
    questionStatusRequiredMissing: "Обязательно",
    questionStatusNotAnswered: "Без ответа",
    editAnswerLabel: "Изменить",
    withdrawProject: "Отозвать ответы на опрос проекта",
    withdrawActivity: "Отозвать ответы на опрос активности",
    withdrawDialogCancelLabel: "Отмена",
    confirmProject:
      "Отозвать ответы на опрос проекта? Ваши голоса не будут учитываться ни в одной активности проекта, которая открыта сейчас или которую откроют заново. Ответы на опросы отдельных активностей и сохранённые результаты останутся без изменений.",
    confirmActivity:
      "Отозвать ответы на опрос этой активности? Ваши голоса здесь не будут учитываться, пока активность открыта или если её откроют заново. Ответы на опрос проекта и сохранённые результаты останутся без изменений.",
    withdrawalExports:
      "Если при экспорте ваши ответы уже были считаны, они могут попасть в файл. Скачанные копии отозвать нельзя.",
    failedToWithdrawMessage: "Не удалось отозвать ваш ответ на опрос.",
  },
  "zh-Hans": {
    failedToLoadSurveyTitle: "无法加载问卷",
    tryAgainLabel: "重试",
    reviewAnswersTitle: "查看你的回答",
    continueSurveyTitle: "继续你的问卷",
    summaryDescriptionComplete: "你的问卷回答已保存并保持最新。",
    summaryDescriptionPending: "在完全解锁参与之前，仍有一些问题需要处理。",
    questionStatusSaved: "已保存",
    questionStatusPassed: "已跳过",
    questionStatusNeedsUpdate: "需要更新",
    questionStatusRequiredMissing: "必答",
    questionStatusNotAnswered: "未回答",
    editAnswerLabel: "编辑",
    withdrawProject: "撤回项目问卷回答",
    withdrawActivity: "撤回活动问卷回答",
    withdrawDialogCancelLabel: "取消",
    confirmProject:
      "要撤回项目问卷回答吗？本项目中当前开放或今后重新开放的活动都将不再统计你的投票。活动问卷回答和已保存的结果会保留。",
    confirmActivity:
      "要撤回本次活动的问卷回答吗？无论本次活动当前开放还是今后重新开放，你在这里的投票都将不再计入结果。项目问卷回答和已保存的结果会保留。",
    withdrawalExports:
      "如果导出时已读取你的回答，文件中仍可能包含这些回答。已下载的副本无法收回。",
    failedToWithdrawMessage: "无法撤回你的问卷回答。",
  },
  "zh-Hant": {
    failedToLoadSurveyTitle: "無法載入問卷",
    tryAgainLabel: "重試",
    reviewAnswersTitle: "查看你的回答",
    continueSurveyTitle: "繼續你的問卷",
    summaryDescriptionComplete: "你的問卷回答已儲存並保持最新。",
    summaryDescriptionPending: "在完全解鎖參與之前，仍有一些問題需要處理。",
    questionStatusSaved: "已儲存",
    questionStatusPassed: "已略過",
    questionStatusNeedsUpdate: "需要更新",
    questionStatusRequiredMissing: "必答",
    questionStatusNotAnswered: "未回答",
    editAnswerLabel: "編輯",
    withdrawProject: "撤回專案問卷回答",
    withdrawActivity: "撤回活動問卷回答",
    withdrawDialogCancelLabel: "取消",
    confirmProject:
      "要撤回專案問卷回答嗎？本專案中目前開放或日後重新開放的活動，都不再將你的投票計入結果。活動問卷回答和已儲存的結果會保留。",
    confirmActivity:
      "要撤回這項活動的問卷回答嗎？無論活動目前開放或日後重新開放，你在這項活動中的投票都不再計入結果。專案問卷回答和已儲存的結果會保留。",
    withdrawalExports:
      "若匯出時已讀取你的回答，檔案仍可能包含這些回答。已下載的副本無法收回。",
    failedToWithdrawMessage: "無法撤回你的問卷回答。",
  },
};
