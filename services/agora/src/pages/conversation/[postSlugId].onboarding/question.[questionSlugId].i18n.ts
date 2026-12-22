import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationSurveyQuestionTranslations {
  failedToLoadSurveyTitle: string;
  tryAgainLabel: string;
  questionProgress: string;
  needsUpdateLabel: string;
  requiredLabel: string;
  optionalLabel: string;
  selectOptionLabel: string;
  previousLabel: string;
  finishLaterLabel: string;
  nextLabel: string;
  reviewAnswersLabel: string;
  multiChoiceBetweenDescription: string;
  multiChoiceAtLeastDescription: string;
  optionalMultiChoiceBetweenDescription: string;
  optionalMultiChoiceAtLeastDescription: string;
  chooseOneOptionDescription: string;
  chooseZeroOrOneOptionDescription: string;
  publicAggregateSuppressionNotice: string;
  exportNotice: string;
  projectScope: string;
  writeAnswerDescription: string;
  conversationClosedMessage: string;
  failedToSaveAnswerMessage: string;
  surveyChangedMessage: string;
}

export const conversationSurveyQuestionTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationSurveyQuestionTranslations
> = {
  en: {
    failedToLoadSurveyTitle: "Failed to load survey",
    tryAgainLabel: "Try again",
    questionProgress: "Question {current} of {total}",
    needsUpdateLabel: "Needs update",
    requiredLabel: "Required",
    optionalLabel: "Optional",
    selectOptionLabel: "Select an option",
    previousLabel: "Previous",
    finishLaterLabel: "Finish later",
    nextLabel: "Next",
    reviewAnswersLabel: "Review answers",
    multiChoiceBetweenDescription: "Choose between {min} and {max} options.",
    multiChoiceAtLeastDescription: "Choose at least {min} options.",
    optionalMultiChoiceBetweenDescription:
      "Leave blank or choose between {min} and {max} options.",
    optionalMultiChoiceAtLeastDescription:
      "Leave blank or choose at least {min} options.",
    chooseOneOptionDescription: "Choose one option.",
    chooseZeroOrOneOptionDescription: "Choose zero or one option.",
    publicAggregateSuppressionNotice:
      "Public results may hide very small groups to protect participants' privacy.",
    exportNotice:
      "If a Mapping report counts your vote, organizers with owner access can download your username alongside your answers and any text you add.",
    projectScope: "This answer applies across all activities in this project.",
    writeAnswerDescription: "Write your answer below.",
    conversationClosedMessage:
      "This conversation is no longer open for participation.",
    failedToSaveAnswerMessage: "Failed to save your answer.",
    surveyChangedMessage:
      "This survey changed. Please review the updated question.",
  },
  de: {
    failedToLoadSurveyTitle: "Umfrage konnte nicht geladen werden",
    tryAgainLabel: "Erneut versuchen",
    questionProgress: "Frage {current} von {total}",
    needsUpdateLabel: "Benötigt Aktualisierung",
    requiredLabel: "Erforderlich",
    optionalLabel: "Optional",
    selectOptionLabel: "Option auswählen",
    previousLabel: "Zurück",
    finishLaterLabel: "Später beenden",
    nextLabel: "Weiter",
    reviewAnswersLabel: "Antworten überprüfen",
    multiChoiceBetweenDescription:
      "Wählen Sie zwischen den Optionen {min} und {max}.",
    multiChoiceAtLeastDescription: "Wählen Sie mindestens {min} Optionen.",
    optionalMultiChoiceBetweenDescription:
      "Lassen Sie es leer oder wählen Sie zwischen den Optionen {min} und {max}.",
    optionalMultiChoiceAtLeastDescription:
      "Lassen Sie es leer oder wählen Sie mindestens {min} Optionen.",
    chooseOneOptionDescription: "Wählen Sie eine Option.",
    chooseZeroOrOneOptionDescription: "Wählen Sie null oder eine Option.",
    publicAggregateSuppressionNotice:
      "Öffentliche Ergebnisse können sehr kleine Gruppen aus Datenschutzgründen ausblenden.",
    exportNotice:
      "Wenn Ihre Stimme in einem Bericht zum Meinungsbild zählt, können Organisatoren mit Eigentümerrechten Ihren Benutzernamen zusammen mit Ihren Antworten und allen eingegebenen Texten herunterladen.",
    projectScope: "Diese Antwort gilt für alle Aktivitäten in diesem Projekt.",
    writeAnswerDescription: "Schreiben Sie Ihre Antwort unten.",
    conversationClosedMessage:
      "Diese Diskussion ist nicht mehr für die Teilnehmenden offen.",
    failedToSaveAnswerMessage:
      "Es ist fehlgeschlagen, Ihre Antwort zu speichern.",
    surveyChangedMessage:
      "Diese Umfrage wurde geändert. Bitte überprüfen Sie die aktualisierte Frage.",
  },
  hi: {
    failedToLoadSurveyTitle: "सर्वेक्षण लोड करने में विफल",
    tryAgainLabel: "फिर से प्रयास करें",
    questionProgress: "प्रश्न {current} में से {total}",
    needsUpdateLabel: "अपडेट की आवश्यकता है",
    requiredLabel: "आवश्यक",
    optionalLabel: "वैकल्पिक",
    selectOptionLabel: "एक विकल्प चुनें",
    previousLabel: "पिछला",
    finishLaterLabel: "बाद में समाप्त करें",
    nextLabel: "आगे बढ़ें",
    reviewAnswersLabel: "उत्तरों की समीक्षा करें",
    multiChoiceBetweenDescription: "{min} और {max} विकल्पों के बीच चुनें।",
    multiChoiceAtLeastDescription: "कम से कम {min} विकल्प चुनें।",
    optionalMultiChoiceBetweenDescription:
      "खाली छोड़ दें या {min} और {max} विकल्पों के बीच चुनें।",
    optionalMultiChoiceAtLeastDescription:
      "खाली छोड़ दें या कम से कम {min} विकल्प चुनें।",
    chooseOneOptionDescription: "एक विकल्प चुनें।",
    chooseZeroOrOneOptionDescription: "शून्य या एक विकल्प चुनें।",
    publicAggregateSuppressionNotice:
      "प्रतिभागियों की गोपनीयता की रक्षा के लिए सार्वजनिक परिणाम बहुत छोटे समूहों को छिपा सकते हैं।",
    exportNotice:
      "अगर राय के मानचित्रण की रिपोर्ट में आपका वोट गिना जाता है, तो स्वामी-स्तर की अनुमति वाले आयोजक आपके उत्तरों और आपके लिखे टेक्स्ट के साथ आपका उपयोगकर्ता नाम डाउनलोड कर सकते हैं।",
    projectScope: "यह उत्तर इस परियोजना की सभी गतिविधियों पर लागू होता है।",
    writeAnswerDescription: "अपना उत्तर नीचे लिखें।",
    conversationClosedMessage: "यह चर्चा अब भागीदारी के लिए खुली नहीं है।",
    failedToSaveAnswerMessage: "आपका उत्तर सहेजने में विफल रहा।",
    surveyChangedMessage:
      "इस सर्वेक्षण में बदलाव हुआ है। कृपया अद्यतन प्रश्न की समीक्षा करें।",
  },
  ar: {
    failedToLoadSurveyTitle: "فشل تحميل الاستبيان",
    tryAgainLabel: "حاول مرة أخرى",
    questionProgress: "السؤال {current} من {total}",
    needsUpdateLabel: "يحتاج إلى تحديث",
    requiredLabel: "مطلوب",
    optionalLabel: "اختياري",
    selectOptionLabel: "اختر خيارًا",
    previousLabel: "السابق",
    finishLaterLabel: "أكمل لاحقًا",
    nextLabel: "التالي",
    reviewAnswersLabel: "مراجعة الإجابات",
    multiChoiceBetweenDescription: "اختر بين {min} و {max} خيارات.",
    multiChoiceAtLeastDescription: "اختر {min} خيارات على الأقل.",
    optionalMultiChoiceBetweenDescription:
      "اتركه فارغًا أو اختر بين {min} و {max} خيارات.",
    optionalMultiChoiceAtLeastDescription:
      "اتركه فارغًا أو اختر {min} خيارات على الأقل.",
    chooseOneOptionDescription: "اختر خيارًا واحدًا.",
    chooseZeroOrOneOptionDescription: "اختر صفرًا أو خيارًا واحدًا.",
    publicAggregateSuppressionNotice:
      "قد تخفي النتائج العامة المجموعات الصغيرة جدًا لحماية خصوصية المشاركين.",
    exportNotice:
      "إذا احتُسب صوتك في تقرير رسم خريطة الآراء، يمكن للمنظّمين الذين لديهم صلاحيات المالك تنزيل اسم المستخدم الخاص بك مع إجاباتك وأي نص تضيفه.",
    projectScope: "تسري هذه الإجابة على جميع أنشطة هذا المشروع.",
    writeAnswerDescription: "اكتب إجابتك أدناه.",
    conversationClosedMessage: "لم تعد هذه المحادثة مفتوحة للمشاركة.",
    failedToSaveAnswerMessage: "فشل حفظ إجابتك.",
    surveyChangedMessage: "تم تغيير هذا الاستبيان. يرجى مراجعة السؤال المحدّث.",
  },
  es: {
    failedToLoadSurveyTitle: "No se pudo cargar la encuesta",
    tryAgainLabel: "Intentar de nuevo",
    questionProgress: "Pregunta {current} de {total}",
    needsUpdateLabel: "Necesita actualización",
    requiredLabel: "Obligatoria",
    optionalLabel: "Opcional",
    exportNotice:
      "Si un informe de Mapeo cuenta su voto, los organizadores con permisos de propietario pueden descargar su nombre de usuario junto con sus respuestas y cualquier texto que añada.",
    projectScope:
      "Esta respuesta se aplica a todas las actividades del proyecto.",
    selectOptionLabel: "Seleccione una opción",
    previousLabel: "Anterior",
    finishLaterLabel: "Terminar después",
    nextLabel: "Siguiente",
    reviewAnswersLabel: "Revisar respuestas",
    multiChoiceBetweenDescription: "Elija entre {min} y {max} opciones.",
    multiChoiceAtLeastDescription: "Elija al menos {min} opciones.",
    optionalMultiChoiceBetweenDescription:
      "Déjelo en blanco o elija entre {min} y {max} opciones.",
    optionalMultiChoiceAtLeastDescription:
      "Déjelo en blanco o elija al menos {min} opciones.",
    chooseOneOptionDescription: "Elija una opción.",
    chooseZeroOrOneOptionDescription: "Elija cero o una opción.",
    publicAggregateSuppressionNotice:
      "Los resultados públicos pueden ocultar grupos muy pequeños para proteger la privacidad de los participantes.",
    writeAnswerDescription: "Escriba su respuesta abajo.",
    conversationClosedMessage:
      "Esta conversación ya no está abierta para participar.",
    failedToSaveAnswerMessage: "No se pudo guardar su respuesta.",
    surveyChangedMessage:
      "Esta encuesta ha cambiado. Revise la pregunta actualizada.",
  },
  fa: {
    failedToLoadSurveyTitle: "بارگیری نظرسنجی انجام نشد",
    tryAgainLabel: "تلاش دوباره",
    questionProgress: "پرسش {current} از {total}",
    needsUpdateLabel: "نیاز به به‌روزرسانی دارد",
    requiredLabel: "الزامی",
    optionalLabel: "اختیاری",
    selectOptionLabel: "یک گزینه انتخاب کنید",
    previousLabel: "قبلی",
    finishLaterLabel: "بعداً ادامه می‌دهم",
    nextLabel: "بعدی",
    reviewAnswersLabel: "مرور پاسخ‌ها",
    multiChoiceBetweenDescription: "بین {min} تا {max} گزینه را انتخاب کنید.",
    multiChoiceAtLeastDescription: "حداقل {min} گزینه را انتخاب کنید.",
    optionalMultiChoiceBetweenDescription:
      "خالی بگذارید یا بین {min} تا {max} گزینه را انتخاب کنید.",
    optionalMultiChoiceAtLeastDescription:
      "خالی بگذارید یا حداقل {min} گزینه را انتخاب کنید.",
    chooseOneOptionDescription: "یک گزینه انتخاب کنید.",
    chooseZeroOrOneOptionDescription: "صفر یا یک گزینه را انتخاب کنید.",
    publicAggregateSuppressionNotice:
      "برای حفظ حریم خصوصی شرکت‌کنندگان، نتایج عمومی ممکن است گروه‌های بسیار کوچک را پنهان کند.",
    exportNotice:
      "اگر رأی شما در گزارش نقشه‌برداری شمرده شود، برگزارکنندگانی که دسترسی در سطح مالک دارند می‌توانند نام کاربری شما را همراه با پاسخ‌هایتان و هر متنی که می‌افزایید دانلود کنند.",
    projectScope: "این پاسخ برای همهٔ فعالیت‌های این پروژه به کار می‌رود.",
    writeAnswerDescription: "پاسخ خود را در پایین بنویسید.",
    conversationClosedMessage: "این گفتگو دیگر برای مشارکت باز نیست.",
    failedToSaveAnswerMessage: "ذخیره پاسخ شما انجام نشد.",
    surveyChangedMessage:
      "این نظرسنجی تغییر کرده است. لطفاً پرسش به‌روزشده را بررسی کنید.",
  },
  fr: {
    failedToLoadSurveyTitle: "Impossible de charger le questionnaire",
    tryAgainLabel: "Réessayer",
    questionProgress: "Question {current} sur {total}",
    needsUpdateLabel: "À mettre à jour",
    requiredLabel: "Requis",
    optionalLabel: "Facultatif",
    selectOptionLabel: "Choisissez une option",
    previousLabel: "Précédent",
    finishLaterLabel: "Terminer plus tard",
    nextLabel: "Suivant",
    reviewAnswersLabel: "Voir les réponses",
    multiChoiceBetweenDescription: "Choisissez entre {min} et {max} options.",
    multiChoiceAtLeastDescription: "Choisissez au moins {min} options.",
    optionalMultiChoiceBetweenDescription:
      "Laissez vide ou choisissez entre {min} et {max} options.",
    optionalMultiChoiceAtLeastDescription:
      "Laissez vide ou choisissez au moins {min} options.",
    chooseOneOptionDescription: "Choisissez une option.",
    chooseZeroOrOneOptionDescription: "Choisissez zéro ou une option.",
    publicAggregateSuppressionNotice:
      "Les résultats publics peuvent masquer les très petits groupes pour protéger la vie privée des participants.",
    exportNotice:
      "Si un rapport de cartographie comptabilise votre vote, les organisateurs disposant des droits de propriétaire peuvent télécharger votre nom d’utilisateur avec vos réponses et tout texte ajouté.",
    projectScope: "Cette réponse s’applique à toutes les activités du projet.",
    writeAnswerDescription: "Écrivez votre réponse ci-dessous.",
    conversationClosedMessage:
      "Cette conversation n'est plus ouverte à la participation.",
    failedToSaveAnswerMessage: "Impossible d'enregistrer votre réponse.",
    surveyChangedMessage:
      "Ce questionnaire a changé. Veuillez vérifier la question mise à jour.",
  },
  he: {
    failedToLoadSurveyTitle: "טעינת הסקר נכשלה",
    tryAgainLabel: "לנסות שוב",
    questionProgress: "שאלה {current} מתוך {total}",
    needsUpdateLabel: "דורש עדכון",
    requiredLabel: "נדרש",
    optionalLabel: "אופציונלי",
    selectOptionLabel: "בחרו אפשרות",
    previousLabel: "הקודם",
    finishLaterLabel: "לסיים אחר כך",
    nextLabel: "הבא",
    reviewAnswersLabel: "עיון בתשובות",
    multiChoiceBetweenDescription: "בחרו בין {min} ל-{max} אפשרויות.",
    multiChoiceAtLeastDescription: "בחרו לפחות {min} אפשרויות.",
    optionalMultiChoiceBetweenDescription:
      "השאירו ריק או בחרו בין {min} ל-{max} אפשרויות.",
    optionalMultiChoiceAtLeastDescription:
      "השאירו ריק או בחרו לפחות {min} אפשרויות.",
    chooseOneOptionDescription: "בחרו אפשרות אחת.",
    chooseZeroOrOneOptionDescription: "בחרו אפס או אפשרות אחת.",
    publicAggregateSuppressionNotice:
      "תוצאות ציבוריות עשויות להסתיר קבוצות קטנות מאוד כדי להגן על פרטיות המשתתפים.",
    exportNotice:
      "אם הקול שלכם נספר בדוח מיפוי, מארגנים עם הרשאות בעלים יכולים להוריד את שם המשתמש שלכם יחד עם התשובות שלכם וכל טקסט שהוספתם.",
    projectScope: "התשובה הזו חלה על כל הפעילויות בפרויקט הזה.",
    writeAnswerDescription: "כתבו את התשובה שלכם למטה.",
    conversationClosedMessage: "השיחה הזו כבר לא פתוחה להשתתפות.",
    failedToSaveAnswerMessage: "שמירת התשובה נכשלה.",
    surveyChangedMessage: "הסקר השתנה. בדקו את השאלה המעודכנת.",
  },
  ja: {
    failedToLoadSurveyTitle: "アンケートを読み込めませんでした",
    tryAgainLabel: "もう一度試す",
    questionProgress: "質問 {current} / {total}",
    needsUpdateLabel: "更新が必要",
    requiredLabel: "必須",
    optionalLabel: "任意",
    selectOptionLabel: "選択してください",
    previousLabel: "前へ",
    finishLaterLabel: "あとで続ける",
    nextLabel: "次へ",
    reviewAnswersLabel: "回答を確認",
    multiChoiceBetweenDescription:
      "{min} から {max} 個の選択肢を選んでください。",
    multiChoiceAtLeastDescription: "少なくとも {min} 個選んでください。",
    optionalMultiChoiceBetweenDescription:
      "空欄のままにするか、{min} から {max} 個の選択肢を選んでください。",
    optionalMultiChoiceAtLeastDescription:
      "空欄のままにするか、少なくとも {min} 個選んでください。",
    chooseOneOptionDescription: "1 つ選んでください。",
    chooseZeroOrOneOptionDescription:
      "0 個または 1 個の選択肢を選んでください。",
    publicAggregateSuppressionNotice:
      "参加者のプライバシーを守るため、公開結果では非常に小さなグループが非表示になる場合があります。",
    exportNotice:
      "マッピングのレポートであなたの票が集計されると、所有者権限を持つ主催者は、ユーザー名を回答や追記した文章と一緒にダウンロードできます。",
    projectScope:
      "この回答はプロジェクト内のすべてのアクティビティに適用されます。",
    writeAnswerDescription: "下に回答を入力してください。",
    conversationClosedMessage: "この会話はもう参加受付中ではありません。",
    failedToSaveAnswerMessage: "回答を保存できませんでした。",
    surveyChangedMessage:
      "アンケートが変更されました。更新された質問をご確認ください。",
  },
  ky: {
    failedToLoadSurveyTitle: "Сурамжылоону жүктөө ишке ашкан жок",
    tryAgainLabel: "Кайра аракет кылуу",
    questionProgress: "Суроо {current} / {total}",
    needsUpdateLabel: "Жаңыртуу керек",
    requiredLabel: "Милдеттүү",
    optionalLabel: "Ыктыярдуу",
    selectOptionLabel: "Бир вариант тандаңыз",
    previousLabel: "Мурунку",
    finishLaterLabel: "Кийин бүтүрөм",
    nextLabel: "Кийинки",
    reviewAnswersLabel: "Жоопторду көрүү",
    multiChoiceBetweenDescription:
      "{min} менен {max} ортосунда вариант тандаңыз.",
    multiChoiceAtLeastDescription: "Жок дегенде {min} вариант тандаңыз.",
    optionalMultiChoiceBetweenDescription:
      "Бош калтырыңыз же {min} менен {max} ортосунда вариант тандаңыз.",
    optionalMultiChoiceAtLeastDescription:
      "Бош калтырыңыз же жок дегенде {min} вариант тандаңыз.",
    chooseOneOptionDescription: "Бир вариант тандаңыз.",
    chooseZeroOrOneOptionDescription: "Нөл же бир вариант тандаңыз.",
    publicAggregateSuppressionNotice:
      "Катышуучулардын купуялуулугун коргоо үчүн коомдук жыйынтыктар өтө чакан топторду жашырышы мүмкүн.",
    exportNotice:
      "«Картага түшүрүү» отчётунда добушуңуз эсептелсе, ээсинин укуктары берилген уюштуруучулар колдонуучу атыңызды жоопторуңуз жана кошкон текстиңиз менен кошо жүктөп ала алышат.",
    projectScope: "Бул жооп долбоордун бардык иш-чараларына тиешелүү.",
    writeAnswerDescription: "Төмөндө жообуңузду жазыңыз.",
    conversationClosedMessage: "Бул сүйлөшүү мындан ары катышууга ачык эмес.",
    failedToSaveAnswerMessage: "Жообуңузду сактоо ишке ашкан жок.",
    surveyChangedMessage:
      "Бул сурамжылоо өзгөрдү. Жаңыртылган суроону карап чыгыңыз.",
  },
  ru: {
    failedToLoadSurveyTitle: "Не удалось загрузить опрос",
    tryAgainLabel: "Попробовать снова",
    questionProgress: "Вопрос {current} из {total}",
    needsUpdateLabel: "Требует обновления",
    requiredLabel: "Обязательный",
    optionalLabel: "Необязательный",
    selectOptionLabel: "Выберите вариант",
    previousLabel: "Назад",
    finishLaterLabel: "Закончить позже",
    nextLabel: "Далее",
    reviewAnswersLabel: "Просмотреть ответы",
    multiChoiceBetweenDescription: "Выберите от {min} до {max} вариантов.",
    multiChoiceAtLeastDescription: "Выберите как минимум {min} вариантов.",
    optionalMultiChoiceBetweenDescription:
      "Оставьте пустым или выберите от {min} до {max} вариантов.",
    optionalMultiChoiceAtLeastDescription:
      "Оставьте пустым или выберите как минимум {min} вариантов.",
    chooseOneOptionDescription: "Выберите один вариант.",
    chooseZeroOrOneOptionDescription: "Выберите ноль или один вариант.",
    publicAggregateSuppressionNotice:
      "В публичных результатах очень маленькие группы могут скрываться для защиты приватности участников.",
    exportNotice:
      "Если ваш голос учтён в отчёте по картированию, организаторы с правами владельца могут скачать ваше имя пользователя вместе с ответами и любым добавленным вами текстом.",
    projectScope: "Этот ответ относится ко всем активностям проекта.",
    writeAnswerDescription: "Напишите ваш ответ ниже.",
    conversationClosedMessage: "Эта беседа больше не открыта для участия.",
    failedToSaveAnswerMessage: "Не удалось сохранить ваш ответ.",
    surveyChangedMessage: "Опрос изменился. Проверьте обновлённый вопрос.",
  },
  "zh-Hans": {
    failedToLoadSurveyTitle: "无法加载问卷",
    tryAgainLabel: "重试",
    questionProgress: "第 {current} 题，共 {total} 题",
    needsUpdateLabel: "需要更新",
    requiredLabel: "必答",
    optionalLabel: "可选",
    selectOptionLabel: "请选择一个选项",
    previousLabel: "上一题",
    finishLaterLabel: "稍后继续",
    nextLabel: "下一题",
    reviewAnswersLabel: "查看回答",
    multiChoiceBetweenDescription: "请选择 {min} 到 {max} 个选项。",
    multiChoiceAtLeastDescription: "请至少选择 {min} 个选项。",
    optionalMultiChoiceBetweenDescription:
      "可留空，或选择 {min} 到 {max} 个选项。",
    optionalMultiChoiceAtLeastDescription: "可留空，或至少选择 {min} 个选项。",
    chooseOneOptionDescription: "请选择一个选项。",
    chooseZeroOrOneOptionDescription: "请选择零个或一个选项。",
    publicAggregateSuppressionNotice:
      "为保护参与者隐私，公开结果可能会隐藏非常小的群体。",
    exportNotice:
      "如果观点映射报告计入了你的投票，具有所有者权限的组织者可以一并下载你的用户名、问卷回答和你填写的所有文字。",
    projectScope: "此回答适用于本项目的所有活动。",
    writeAnswerDescription: "请在下方填写你的回答。",
    conversationClosedMessage: "这场对话已不再开放参与。",
    failedToSaveAnswerMessage: "无法保存你的回答。",
    surveyChangedMessage: "问卷已更改。请查看更新后的问题。",
  },
  "zh-Hant": {
    failedToLoadSurveyTitle: "無法載入問卷",
    tryAgainLabel: "重試",
    questionProgress: "第 {current} 題，共 {total} 題",
    needsUpdateLabel: "需要更新",
    requiredLabel: "必答",
    optionalLabel: "可選",
    selectOptionLabel: "請選擇一個選項",
    previousLabel: "上一題",
    finishLaterLabel: "稍後繼續",
    nextLabel: "下一題",
    reviewAnswersLabel: "查看回答",
    multiChoiceBetweenDescription: "請選擇 {min} 到 {max} 個選項。",
    multiChoiceAtLeastDescription: "請至少選擇 {min} 個選項。",
    optionalMultiChoiceBetweenDescription:
      "可留空，或選擇 {min} 到 {max} 個選項。",
    optionalMultiChoiceAtLeastDescription: "可留空，或至少選擇 {min} 個選項。",
    chooseOneOptionDescription: "請選擇一個選項。",
    chooseZeroOrOneOptionDescription: "請選擇零個或一個選項。",
    publicAggregateSuppressionNotice:
      "為保護參與者隱私，公開結果可能會隱藏非常小的群體。",
    exportNotice:
      "若觀點映射報告計入你的投票，具有擁有者權限的主辦者就能一併下載你的使用者名稱、問卷回答及你填寫的任何文字。",
    projectScope: "這個回答適用於本專案的所有活動。",
    writeAnswerDescription: "請在下方填寫你的回答。",
    conversationClosedMessage: "這場對話已不再開放參與。",
    failedToSaveAnswerMessage: "無法儲存你的回答。",
    surveyChangedMessage: "問卷已變更。請查看更新後的問題。",
  },
};
