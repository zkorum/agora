import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface SurveyTabTranslations {
  surveyTitle: string;
  myAnswersTitle: string;
  surveyResultsTitle: string;
  surveySubtitle: string;
  frozenClosingSurvey: string;
  allGroups: string;
  overall: string;
  suppressed: string;
  myAnswersSavedMessage: string;
  myAnswersNeedUpdateMessage: string;
  myAnswersInProgressMessage: string;
  myAnswersOptionalMessage: string;
  myAnswersRequiredMessage: string;
  reviewMyAnswersLabel: string;
  updateMyAnswersLabel: string;
  continueSurveyLabel: string;
  answerSurveyLabel: string;
  noSurveyResultsMessage: string;
  noGroupResultsMessage: string;
  loadingSurvey: string;
  retryingSurvey: string;
  surveyErrorTitle: string;
  surveyErrorMessage: string;
  retrySurvey: string;
}

export const surveyTabTranslations: Record<
  SupportedDisplayLanguageCodes,
  SurveyTabTranslations
> = {
  en: {
    frozenClosingSurvey:
      "Overall survey results captured at closing. They do not describe the recalculated opinion groups.",
    surveyTitle: "Survey",
    myAnswersTitle: "My answers",
    surveyResultsTitle: "Survey results",
    surveySubtitle:
      "See how each survey question is answered overall or within each opinion group.",
    allGroups: "All groups",
    overall: "Overall",
    suppressed: "Suppressed",
    myAnswersSavedMessage: "Your answers are saved.",
    myAnswersNeedUpdateMessage: "The survey changed since you answered it.",
    myAnswersInProgressMessage: "Your answers are not complete yet.",
    myAnswersOptionalMessage: "You can answer this survey if you want.",
    myAnswersRequiredMessage:
      "Answer the survey to participate in this conversation.",
    reviewMyAnswersLabel: "Review",
    updateMyAnswersLabel: "Update answers",
    continueSurveyLabel: "Continue",
    answerSurveyLabel: "Answer survey",
    noSurveyResultsMessage: "No survey results are available yet.",
    noGroupResultsMessage: "No survey results are available for this group.",
    loadingSurvey: "Loading survey...",
    retryingSurvey: "Retrying survey...",
    surveyErrorTitle: "Failed to load survey",
    surveyErrorMessage: "Unable to load the survey analysis. Please try again.",
    retrySurvey: "Retry loading",
  },
  de: {
    frozenClosingSurvey:
      "Gesamtergebnis der Umfrage zum Zeitpunkt des Abschlusses. Es beschreibt nicht die neu berechneten Meinungsgruppen.",
    surveyTitle: "Umfrage",
    myAnswersTitle: "Meine Antworten",
    surveyResultsTitle: "Umfrageergebnisse",
    surveySubtitle:
      "Sehen Sie, wie jede Umfragefrage insgesamt oder innerhalb jeder Meinungsgruppe beantwortet wird.",
    allGroups: "Alle Gruppen",
    overall: "Gesamtbewertung",
    suppressed: "Ausgeblendet",
    myAnswersSavedMessage: "Ihre Antworten wurden gespeichert.",
    myAnswersNeedUpdateMessage:
      "Die Umfrage hat sich seit Ihrer Beantwortung geändert.",
    myAnswersInProgressMessage: "Ihre Antworten sind noch nicht vollständig.",
    myAnswersOptionalMessage:
      "Sie können diese Umfrage beantworten, wenn Sie möchten.",
    myAnswersRequiredMessage:
      "Beantworten Sie die Umfrage, um an dieser Diskussion teilzunehmen.",
    reviewMyAnswersLabel: "Überprüfen",
    updateMyAnswersLabel: "Antworten aktualisieren",
    continueSurveyLabel: "Weiter",
    answerSurveyLabel: "Umfrage beantworten",
    noSurveyResultsMessage: "Noch keine Umfrageergebnisse verfügbar.",
    noGroupResultsMessage:
      "Für diese Gruppe sind noch keine Umfrageergebnisse verfügbar.",
    loadingSurvey: "Umfrage wird geladen...",
    retryingSurvey: "Umfrage wird erneut geladen …",
    surveyErrorTitle: "Umfrage konnte nicht geladen werden",
    surveyErrorMessage:
      "Die Analyse der Umfrage konnte nicht geladen werden. Bitte versuchen Sie es erneut.",
    retrySurvey: "Neu laden",
  },
  hi: {
    frozenClosingSurvey:
      "ये समापन के समय दर्ज किए गए समग्र सर्वेक्षण परिणाम हैं। ये दोबारा गणना किए गए राय समूहों का विवरण नहीं हैं।",
    surveyTitle: "सर्वेक्षण",
    myAnswersTitle: "मेरे उत्तर",
    surveyResultsTitle: "सर्वेक्षण के नतीजे",
    surveySubtitle:
      "देखें कि प्रत्येक सर्वेक्षण प्रश्न का समग्र रूप से या प्रत्येक मत समूह के भीतर उत्तर कैसे दिया जाता है।",
    allGroups: "सभी समूह",
    overall: "कुल",
    suppressed: "छिपाया गया",
    myAnswersSavedMessage: "आपके उत्तर सहेजे गए हैं।",
    myAnswersNeedUpdateMessage: "आपके उत्तर देने के बाद सर्वेक्षण बदल गया है।",
    myAnswersInProgressMessage: "आपके उत्तर अभी पूरे नहीं हुए हैं।",
    myAnswersOptionalMessage: "आप चाहें तो इस सर्वेक्षण का उत्तर दे सकते हैं।",
    myAnswersRequiredMessage:
      "इस चर्चा में भाग लेने के लिए सर्वेक्षण का उत्तर दें।",
    reviewMyAnswersLabel: "समीक्षा करें",
    updateMyAnswersLabel: "उत्तर अपडेट करें",
    continueSurveyLabel: "जारी रखें",
    answerSurveyLabel: "सर्वेक्षण का उत्तर दें",
    noSurveyResultsMessage: "अभी कोई सर्वेक्षण परिणाम उपलब्ध नहीं है।",
    noGroupResultsMessage:
      "इस समूह के लिए कोई सर्वेक्षण परिणाम उपलब्ध नहीं है।",
    loadingSurvey: "सर्वेक्षण लोड हो रहा है...",
    retryingSurvey: "सर्वेक्षण फिर से लोड हो रहा है…",
    surveyErrorTitle: "सर्वेक्षण लोड करने में विफल",
    surveyErrorMessage:
      "सर्वेक्षण विश्लेषण लोड नहीं किया जा सका। कृपया पुनः प्रयास करें।",
    retrySurvey: "लोड करने का प्रयास करें",
  },
  ar: {
    frozenClosingSurvey:
      "هذه النتائج الإجمالية للاستبيان سُجّلت عند الإغلاق ولا تصف مجموعات الرأي بعد إعادة حسابها.",
    surveyTitle: "الاستبيان",
    myAnswersTitle: "إجاباتي",
    surveyResultsTitle: "نتائج الاستبيان",
    surveySubtitle:
      "اطّلع على إجابات كل سؤال في الاستبيان على مستوى الجميع أو داخل كل مجموعة رأي.",
    allGroups: "كل المجموعات",
    overall: "إجمالي",
    suppressed: "محجوب",
    myAnswersSavedMessage: "إجاباتك محفوظة.",
    myAnswersNeedUpdateMessage: "تغير الاستبيان منذ أن أجبت عليه.",
    myAnswersInProgressMessage: "إجاباتك غير مكتملة بعد.",
    myAnswersOptionalMessage: "يمكنك الإجابة على هذا الاستبيان إذا أردت.",
    myAnswersRequiredMessage: "أجب على الاستبيان للمشاركة في هذه المحادثة.",
    reviewMyAnswersLabel: "مراجعة",
    updateMyAnswersLabel: "تحديث الإجابات",
    continueSurveyLabel: "متابعة",
    answerSurveyLabel: "الإجابة على الاستبيان",
    noSurveyResultsMessage: "لا توجد نتائج استبيان متاحة بعد.",
    noGroupResultsMessage: "لا توجد نتائج استبيان متاحة لهذه المجموعة.",
    loadingSurvey: "جاري تحميل الاستبيان...",
    retryingSurvey: "جاري إعادة محاولة تحميل الاستبيان...",
    surveyErrorTitle: "فشل تحميل الاستبيان",
    surveyErrorMessage: "تعذر تحميل تحليل الاستبيان. يرجى المحاولة مرة أخرى.",
    retrySurvey: "إعادة التحميل",
  },
  es: {
    frozenClosingSurvey:
      "Resultados generales de la encuesta al cierre. No describen los grupos de opinión recalculados.",
    surveyTitle: "Encuesta",
    myAnswersTitle: "Mis respuestas",
    surveyResultsTitle: "Resultados de la encuesta",
    surveySubtitle:
      "Consulte cómo se responde cada pregunta de la encuesta en general o dentro de cada grupo de opinión.",
    allGroups: "Todos los grupos",
    overall: "General",
    suppressed: "Suprimido",
    myAnswersSavedMessage: "Sus respuestas están guardadas.",
    myAnswersNeedUpdateMessage: "La encuesta cambió desde que la respondió.",
    myAnswersInProgressMessage: "Sus respuestas aún no están completas.",
    myAnswersOptionalMessage: "Puede responder esta encuesta si quiere.",
    myAnswersRequiredMessage:
      "Responda la encuesta para participar en esta conversación.",
    reviewMyAnswersLabel: "Revisar",
    updateMyAnswersLabel: "Actualizar respuestas",
    continueSurveyLabel: "Continuar",
    answerSurveyLabel: "Responder encuesta",
    noSurveyResultsMessage:
      "Todavía no hay resultados de la encuesta disponibles.",
    noGroupResultsMessage:
      "No hay resultados de la encuesta disponibles para este grupo.",
    loadingSurvey: "Cargando encuesta...",
    retryingSurvey: "Reintentando cargar la encuesta...",
    surveyErrorTitle: "Error al cargar la encuesta",
    surveyErrorMessage:
      "No se pudo cargar el análisis de la encuesta. Inténtelo de nuevo.",
    retrySurvey: "Reintentar carga",
  },
  fa: {
    frozenClosingSurvey:
      "نتایج کلی نظرسنجی در زمان بسته‌شدن ثبت شده‌اند و گروه‌های نظرِ بازمحاسبه‌شده را توصیف نمی‌کنند.",
    surveyTitle: "نظرسنجی",
    myAnswersTitle: "پاسخ‌های من",
    surveyResultsTitle: "نتایج نظرسنجی",
    surveySubtitle:
      "ببینید هر پرسش نظرسنجی به صورت کلی یا درون هر گروه نظر چگونه پاسخ داده شده است.",
    allGroups: "همه گروه‌ها",
    overall: "کلی",
    suppressed: "پنهان‌شده",
    myAnswersSavedMessage: "پاسخ‌های شما ذخیره شده‌اند.",
    myAnswersNeedUpdateMessage:
      "این نظرسنجی از زمانی که به آن پاسخ داده‌اید تغییر کرده است.",
    myAnswersInProgressMessage: "پاسخ‌های شما هنوز کامل نیستند.",
    myAnswersOptionalMessage: "اگر بخواهید می‌توانید به این نظرسنجی پاسخ دهید.",
    myAnswersRequiredMessage: "برای مشارکت در این گفتگو، به نظرسنجی پاسخ دهید.",
    reviewMyAnswersLabel: "مرور",
    updateMyAnswersLabel: "به‌روزرسانی پاسخ‌ها",
    continueSurveyLabel: "ادامه",
    answerSurveyLabel: "پاسخ به نظرسنجی",
    noSurveyResultsMessage: "هنوز نتیجه‌ای از نظرسنجی در دسترس نیست.",
    noGroupResultsMessage: "برای این گروه نتیجه‌ای از نظرسنجی در دسترس نیست.",
    loadingSurvey: "در حال بارگذاری نظرسنجی...",
    retryingSurvey: "تلاش مجدد برای بارگذاری نظرسنجی...",
    surveyErrorTitle: "بارگذاری نظرسنجی ناموفق بود",
    surveyErrorMessage:
      "بارگذاری تحلیل نظرسنجی ممکن نیست. لطفا دوباره تلاش کنید.",
    retrySurvey: "تلاش مجدد",
  },
  fr: {
    frozenClosingSurvey:
      "Résultats globaux du questionnaire enregistrés à la clôture. Ils ne décrivent pas les groupes d’opinion recalculés.",
    surveyTitle: "Questionnaire",
    myAnswersTitle: "Mes réponses",
    surveyResultsTitle: "Résultats du questionnaire",
    surveySubtitle:
      "Voyez comment chaque question du questionnaire est répondue globalement ou dans chaque groupe d'opinion.",
    allGroups: "Tous les groupes",
    overall: "Global",
    suppressed: "Masqué",
    myAnswersSavedMessage: "Vos réponses sont enregistrées.",
    myAnswersNeedUpdateMessage:
      "Le questionnaire a changé depuis que vous y avez répondu.",
    myAnswersInProgressMessage: "Vos réponses ne sont pas encore complètes.",
    myAnswersOptionalMessage:
      "Vous pouvez répondre à ce questionnaire si vous le souhaitez.",
    myAnswersRequiredMessage:
      "Répondez au questionnaire pour participer à cette conversation.",
    reviewMyAnswersLabel: "Consulter",
    updateMyAnswersLabel: "Mettre à jour",
    continueSurveyLabel: "Continuer",
    answerSurveyLabel: "Répondre",
    noSurveyResultsMessage:
      "Aucun résultat de questionnaire n'est encore disponible.",
    noGroupResultsMessage:
      "Aucun résultat de questionnaire n'est disponible pour ce groupe.",
    loadingSurvey: "Chargement du questionnaire...",
    retryingSurvey: "Nouvelle tentative de chargement du questionnaire...",
    surveyErrorTitle: "Échec du chargement du questionnaire",
    surveyErrorMessage:
      "Impossible de charger l'analyse du questionnaire. Veuillez réessayer.",
    retrySurvey: "Réessayer le chargement",
  },
  he: {
    frozenClosingSurvey:
      "תוצאות הסקר הכוללות כפי שנשמרו בסגירה. הן אינן מתארות את קבוצות הדעה שחושבו מחדש.",
    surveyTitle: "סקר",
    myAnswersTitle: "התשובות שלי",
    surveyResultsTitle: "תוצאות הסקר",
    surveySubtitle:
      "ראו כיצד נענית כל שאלה בסקר בכלל המשתתפים או בתוך כל קבוצת דעה.",
    allGroups: "כל הקבוצות",
    overall: "כולל",
    suppressed: "מוסתר",
    myAnswersSavedMessage: "התשובות שלכם נשמרו.",
    myAnswersNeedUpdateMessage: "הסקר השתנה מאז שעניתם עליו.",
    myAnswersInProgressMessage: "התשובות שלכם עדיין לא מלאות.",
    myAnswersOptionalMessage: "אפשר לענות על הסקר אם תרצו.",
    myAnswersRequiredMessage: "ענו על הסקר כדי להשתתף בשיחה הזו.",
    reviewMyAnswersLabel: "עיון",
    updateMyAnswersLabel: "עדכון תשובות",
    continueSurveyLabel: "המשך",
    answerSurveyLabel: "מענה לסקר",
    noSurveyResultsMessage: "עדיין אין תוצאות סקר זמינות.",
    noGroupResultsMessage: "אין תוצאות סקר זמינות עבור הקבוצה הזו.",
    loadingSurvey: "טוען סקר...",
    retryingSurvey: "מנסה שוב לטעון את הסקר...",
    surveyErrorTitle: "טעינת הסקר נכשלה",
    surveyErrorMessage: "לא ניתן לטעון את ניתוח הסקר. אנא נסו שוב.",
    retrySurvey: "נסה שוב",
  },
  ja: {
    frozenClosingSurvey:
      "終了時点に記録されたアンケートの全体結果です。再計算された意見グループの結果ではありません。",
    surveyTitle: "アンケート",
    myAnswersTitle: "自分の回答",
    surveyResultsTitle: "アンケート結果",
    surveySubtitle:
      "各アンケート設問への回答が全体または各意見グループ内でどう分かれているかを確認できます。",
    allGroups: "すべてのグループ",
    overall: "全体",
    suppressed: "非表示",
    myAnswersSavedMessage: "回答は保存されています。",
    myAnswersNeedUpdateMessage: "回答後にアンケートが変更されました。",
    myAnswersInProgressMessage: "回答はまだ完了していません。",
    myAnswersOptionalMessage: "必要に応じてこのアンケートに回答できます。",
    myAnswersRequiredMessage:
      "この会話に参加するにはアンケートに回答してください。",
    reviewMyAnswersLabel: "確認",
    updateMyAnswersLabel: "回答を更新",
    continueSurveyLabel: "続ける",
    answerSurveyLabel: "回答する",
    noSurveyResultsMessage: "利用可能なアンケート結果はまだありません。",
    noGroupResultsMessage:
      "このグループで利用可能なアンケート結果はありません。",
    loadingSurvey: "アンケートを読み込み中...",
    retryingSurvey: "アンケートの読み込みを再試行中...",
    surveyErrorTitle: "アンケートの読み込みに失敗しました",
    surveyErrorMessage:
      "アンケート分析を読み込めませんでした。もう一度お試しください。",
    retrySurvey: "再試行",
  },
  ky: {
    frozenClosingSurvey:
      "Сурамжылоонун жабылган учурдагы жалпы жыйынтыктары. Алар кайра эсептелген пикир топторун сүрөттөбөйт.",
    surveyTitle: "Сурамжылоо",
    myAnswersTitle: "Менин жоопторум",
    surveyResultsTitle: "Сурамжылоонун жыйынтыктары",
    surveySubtitle:
      "Ар бир сурамжылоо суроосуна жооптор жалпы же ар бир пикир тобунун ичинде кандай бөлүнгөнүн көрүңүз.",
    allGroups: "Бардык топтор",
    overall: "Жалпы",
    suppressed: "Жашырылган",
    myAnswersSavedMessage: "Жоопторуңуз сакталды.",
    myAnswersNeedUpdateMessage: "Сиз жооп бергенден бери сурамжылоо өзгөрдү.",
    myAnswersInProgressMessage: "Жоопторуңуз али толук эмес.",
    myAnswersOptionalMessage: "Кааласаңыз бул сурамжылоого жооп бере аласыз.",
    myAnswersRequiredMessage:
      "Бул сүйлөшүүгө катышуу үчүн сурамжылоого жооп бериңиз.",
    reviewMyAnswersLabel: "Көрүү",
    updateMyAnswersLabel: "Жоопторду жаңыртуу",
    continueSurveyLabel: "Улантуу",
    answerSurveyLabel: "Жооп берүү",
    noSurveyResultsMessage:
      "Азырынча сурамжылоонун жыйынтыктары жеткиликтүү эмес.",
    noGroupResultsMessage:
      "Бул топ үчүн сурамжылоонун жыйынтыктары жеткиликтүү эмес.",
    loadingSurvey: "Сурамжылоо жүктөлүүдө...",
    retryingSurvey: "Сурамжылоону кайра жүктөө аракети...",
    surveyErrorTitle: "Сурамжылоону жүктөө ишке ашкан жок",
    surveyErrorMessage:
      "Сурамжылоонун анализин жүктөө мүмкүн болгон жок. Кайра аракет кылыңыз.",
    retrySurvey: "Кайра жүктөө",
  },
  ru: {
    frozenClosingSurvey:
      "Общие результаты опроса на момент закрытия. Они не описывают группы мнений после пересчёта.",
    surveyTitle: "Опрос",
    myAnswersTitle: "Мои ответы",
    surveyResultsTitle: "Результаты опроса",
    surveySubtitle:
      "Смотрите, как отвечают на каждый вопрос опроса в целом или внутри каждой группы мнений.",
    allGroups: "Все группы",
    overall: "Общее",
    suppressed: "Скрыто",
    myAnswersSavedMessage: "Ваши ответы сохранены.",
    myAnswersNeedUpdateMessage: "Опрос изменился после вашего ответа.",
    myAnswersInProgressMessage: "Ваши ответы ещё не заполнены.",
    myAnswersOptionalMessage: "Вы можете ответить на этот опрос, если хотите.",
    myAnswersRequiredMessage:
      "Ответьте на опрос, чтобы участвовать в этой беседе.",
    reviewMyAnswersLabel: "Посмотреть",
    updateMyAnswersLabel: "Обновить ответы",
    continueSurveyLabel: "Продолжить",
    answerSurveyLabel: "Ответить на опрос",
    noSurveyResultsMessage: "Результаты опроса пока недоступны.",
    noGroupResultsMessage: "Для этой группы результаты опроса недоступны.",
    loadingSurvey: "Загрузка опроса...",
    retryingSurvey: "Повторная загрузка опроса...",
    surveyErrorTitle: "Не удалось загрузить опрос",
    surveyErrorMessage:
      "Не удалось загрузить анализ опроса. Пожалуйста, попробуйте снова.",
    retrySurvey: "Повторить загрузку",
  },
  "zh-Hans": {
    frozenClosingSurvey:
      "这是关闭时记录的问卷总体结果，不代表重新计算后的意见群组。",
    surveyTitle: "问卷",
    myAnswersTitle: "我的回答",
    surveyResultsTitle: "问卷结果",
    surveySubtitle: "查看每个问卷问题在整体人群或各意见群组内的回答分布。",
    allGroups: "所有群组",
    overall: "总体",
    suppressed: "已隐藏",
    myAnswersSavedMessage: "你的回答已保存。",
    myAnswersNeedUpdateMessage: "问卷在你回答后发生了变化。",
    myAnswersInProgressMessage: "你的回答尚未完成。",
    myAnswersOptionalMessage: "如果愿意，你可以回答此问卷。",
    myAnswersRequiredMessage: "请先回答问卷，才能参与这场对话。",
    reviewMyAnswersLabel: "查看",
    updateMyAnswersLabel: "更新回答",
    continueSurveyLabel: "继续",
    answerSurveyLabel: "回答问卷",
    noSurveyResultsMessage: "暂时没有可用的问卷结果。",
    noGroupResultsMessage: "该群组暂无可用的问卷结果。",
    loadingSurvey: "正在加载问卷...",
    retryingSurvey: "正在重试加载问卷...",
    surveyErrorTitle: "问卷加载失败",
    surveyErrorMessage: "无法加载问卷分析。请重试。",
    retrySurvey: "重试加载",
  },
  "zh-Hant": {
    frozenClosingSurvey:
      "這是關閉時記錄的問卷整體結果，不代表重新計算後的意見群組。",
    surveyTitle: "問卷",
    myAnswersTitle: "我的回答",
    surveyResultsTitle: "問卷結果",
    surveySubtitle: "查看每個問卷問題在整體或各意見群組內的回答分布。",
    allGroups: "所有群組",
    overall: "整體",
    suppressed: "已隱藏",
    myAnswersSavedMessage: "你的回答已儲存。",
    myAnswersNeedUpdateMessage: "問卷在你回答後發生了變化。",
    myAnswersInProgressMessage: "你的回答尚未完成。",
    myAnswersOptionalMessage: "如果願意，你可以回答此問卷。",
    myAnswersRequiredMessage: "請先回答問卷，才能參與這場對話。",
    reviewMyAnswersLabel: "查看",
    updateMyAnswersLabel: "更新回答",
    continueSurveyLabel: "繼續",
    answerSurveyLabel: "回答問卷",
    noSurveyResultsMessage: "目前沒有可用的問卷結果。",
    noGroupResultsMessage: "此群組目前沒有可用的問卷結果。",
    loadingSurvey: "正在載入問卷...",
    retryingSurvey: "正在重試載入問卷...",
    surveyErrorTitle: "問卷載入失敗",
    surveyErrorMessage: "無法載入問卷分析。請重試。",
    retrySurvey: "重試載入",
  },
};
