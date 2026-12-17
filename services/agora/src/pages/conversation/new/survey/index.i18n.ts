import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationSurveyStepTranslations {
  publishButton: string;
  addQuestionButton: string;
  pageTitle: string;
  pageDescription: string;
  surveyParticipationHint: string;
  noQuestionsTitle: string;
  noQuestionsDescription: string;
  questionLabel: string;
  requiredLabel: string;
  optionalLabel: string;
  questionPromptLabel: string;
  removeQuestionLabel: string;
  optionLabel: string;
  addOptionLabel: string;
  minSelectionsLabel: string;
  maxSelectionsLabel: string;
  choiceDisplayLabel: string;
  choiceDisplayAuto: string;
  choiceDisplayList: string;
  choiceDisplayDropdown: string;
  surveyValidationError: string;
  publishError: string;
  largeOptionCountWarning: string;
  confirmRemoveQuestionMessage: string;
  confirmRemoveOptionMessage: string;
  confirmRemoveQuestionButtonLabel: string;
  confirmRemoveOptionButtonLabel: string;
  cancelLabel: string;
}

export const conversationSurveyStepTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationSurveyStepTranslations
> = {
  en: {
    publishButton: "Publish",
    addQuestionButton: "Add question",
    pageTitle: "Conversation survey",
    pageDescription:
      "Configure the survey step shown before participants can vote on or create statements.",
    surveyParticipationHint:
      "When a survey exists, the survey step is required. Participants must pass through it before voting or creating statements, even if some or all questions are optional. Only votes from participants who complete this step are included in analysis.",
    noQuestionsTitle: "No survey yet",
    noQuestionsDescription:
      "Leave this empty to publish without a survey, or add questions now.",
    questionLabel: "Question {number}",
    requiredLabel: "Required",
    optionalLabel: "Optional",
    questionPromptLabel: "Question prompt",
    removeQuestionLabel: "Remove",
    optionLabel: "Option {number}",
    addOptionLabel: "Add option",
    minSelectionsLabel: "Minimum selections",
    maxSelectionsLabel: "Maximum selections",
    choiceDisplayLabel: "Display",
    choiceDisplayAuto: "Auto",
    choiceDisplayList: "List",
    choiceDisplayDropdown: "Searchable dropdown",
    surveyValidationError:
      "Please complete all survey questions before publishing.",
    publishError: "Error while trying to create a new conversation",
    largeOptionCountWarning:
      "This question is set to List and has {count} options. Consider Auto or Searchable dropdown so participants can scan answers faster.",
    confirmRemoveQuestionMessage: "Remove this question from the survey?",
    confirmRemoveOptionMessage: "Remove this option from the question?",
    confirmRemoveQuestionButtonLabel: "Remove question",
    confirmRemoveOptionButtonLabel: "Remove option",
    cancelLabel: "Cancel",
  },
  de: {
    publishButton: "Veröffentlichen",
    addQuestionButton: "Frage hinzufügen",
    pageTitle: "Umfrage zur Diskussion",
    pageDescription:
      "Konfigurieren Sie den Umfrageschritt, der angezeigt wird, bevor Teilnehmende über Aussagen abstimmen oder diese erstellen können.",
    surveyParticipationHint:
      "Wenn eine Umfrage existiert, ist der Umfrageabschnitt erforderlich. Teilnehmende müssen ihn durchlaufen, bevor sie abstimmen oder Aussagen erstellen, auch wenn einige oder alle Fragen optional sind. Nur Stimmen von Teilnehmenden, die diesen Schritt abschließen, werden in die Analyse einbezogen.",
    noQuestionsTitle: "Noch keine Umfrage",
    noQuestionsDescription:
      "Lassen Sie dieses Feld leer, um ohne Umfrage zu veröffentlichen, oder fügen Sie jetzt Fragen hinzu.",
    questionLabel: "Frage {number}",
    requiredLabel: "Erforderlich",
    optionalLabel: "Optional",
    questionPromptLabel: "Frageaufforderung",
    removeQuestionLabel: "Entfernen",
    optionLabel: "Option {number}",
    addOptionLabel: "Option hinzufügen",
    minSelectionsLabel: "Mindestauswahl",
    maxSelectionsLabel: "Höchste Auswahl",
    choiceDisplayLabel: "Anzeigen",
    choiceDisplayAuto: "Automatisch",
    choiceDisplayList: "Liste",
    choiceDisplayDropdown: "Suchfähiges Dropdown",
    surveyValidationError:
      "Vervollständigen Sie vor der Veröffentlichung alle Fragen der Umfrage.",
    publishError: "Fehler beim Versuch, eine neue Diskussion zu erstellen",
    largeOptionCountWarning:
      "Diese Frage ist auf Liste eingestellt und hat {count} Optionen. Ziehen Sie ein Auto- oder Suchfähiges Dropdown in Betracht, damit Teilnehmende Antworten schneller durchsehen können.",
    confirmRemoveQuestionMessage: "Diese Frage aus der Umfrage entfernen?",
    confirmRemoveOptionMessage: "Diese Option aus der Frage entfernen?",
    confirmRemoveQuestionButtonLabel: "Frage entfernen",
    confirmRemoveOptionButtonLabel: "Option entfernen",
    cancelLabel: "Abbrechen",
  },
  hi: {
    publishButton: "प्रकाशित करें",
    addQuestionButton: "प्रश्न जोड़ें",
    pageTitle: "चर्चा सर्वेक्षण",
    pageDescription:
      "प्रतिभागियों के वोट करने या कथन बनाने से पहले दिखाए जाने वाले सर्वेक्षण चरण को कॉन्फ़िगर करें।",
    surveyParticipationHint:
      "जब कोई सर्वेक्षण मौजूद होता है, तो सर्वेक्षण चरण आवश्यक होता है। प्रतिभागी को वोट करने या कथन बनाने से पहले इससे गुजरना होगा, भले ही कुछ या सभी प्रश्न वैकल्पिक हों। केवल उन प्रतिभागियों के मत शामिल होते हैं जो इस चरण को पूरा करते हैं।",
    noQuestionsTitle: "अभी कोई सर्वेक्षण नहीं",
    noQuestionsDescription:
      "सर्वेक्षण के बिना प्रकाशित करने के लिए इसे खाली छोड़ दें, या अभी प्रश्न जोड़ें।",
    questionLabel: "प्रश्न {number}",
    requiredLabel: "आवश्यक",
    optionalLabel: "वैकल्पिक",
    questionPromptLabel: "प्रश्न का संकेत",
    removeQuestionLabel: "हटाएँ",
    optionLabel: "विकल्प {number}",
    addOptionLabel: "विकल्प जोड़ें",
    minSelectionsLabel: "न्यूनतम चयन",
    maxSelectionsLabel: "अधिकतम चयन",
    choiceDisplayLabel: "प्रदर्शित करें",
    choiceDisplayAuto: "स्वचालित",
    choiceDisplayList: "सूची",
    choiceDisplayDropdown: "खोज योग्य ड्रॉपडाउन",
    surveyValidationError:
      "प्रकाशित करने से पहले सर्वेक्षण के सभी सवाल तैयार कर लें।",
    publishError: "नई चर्चा बनाने में त्रुटि हुई",
    largeOptionCountWarning:
      "इस प्रश्न को सूची के रूप में सेट किया गया है और इसमें {count} विकल्प हैं। विचार करें कि प्रतिभागी उत्तरों को तेज़ी से स्कैन कर सकें, इसलिए ऑटो या खोज योग्य ड्रॉपडाउन का उपयोग करें।",
    confirmRemoveQuestionMessage:
      "क्या आप इस प्रश्न को सर्वेक्षण से हटाना चाहते हैं?",
    confirmRemoveOptionMessage:
      "क्या आप इस विकल्प को प्रश्न से हटाना चाहते हैं?",
    confirmRemoveQuestionButtonLabel: "प्रश्न हटाएं",
    confirmRemoveOptionButtonLabel: "विकल्प हटाएं",
    cancelLabel: "रद्द करें",
  },
  ar: {
    publishButton: "نشر",
    addQuestionButton: "إضافة سؤال",
    pageTitle: "استبيان المحادثة",
    pageDescription:
      "اضبط خطوة الاستبيان التي تظهر قبل أن يتمكن المشاركون من التصويت على العبارات أو إنشاء عبارات جديدة.",
    surveyParticipationHint:
      "عند وجود استبيان، تكون خطوة الاستبيان مطلوبة. يجب على المشاركين المرور بها قبل التصويت أو إنشاء عبارات، حتى لو كانت بعض الأسئلة أو كلها اختيارية. تُدرج في التحليل فقط أصوات المشاركين الذين يكملون هذه الخطوة.",
    noQuestionsTitle: "لا يوجد استبيان بعد",
    noQuestionsDescription:
      "اترك هذه الصفحة فارغة للنشر بدون استبيان، أو أضف أسئلة الآن.",
    questionLabel: "السؤال {number}",
    requiredLabel: "مطلوب",
    optionalLabel: "اختياري",
    questionPromptLabel: "نص السؤال",
    removeQuestionLabel: "إزالة",
    optionLabel: "الخيار {number}",
    addOptionLabel: "إضافة خيار",
    minSelectionsLabel: "الحد الأدنى للاختيارات",
    maxSelectionsLabel: "الحد الأقصى للاختيارات",
    choiceDisplayLabel: "العرض",
    choiceDisplayAuto: "تلقائي",
    choiceDisplayList: "قائمة",
    choiceDisplayDropdown: "قائمة منسدلة قابلة للبحث",
    surveyValidationError: "يرجى إكمال جميع أسئلة الاستبيان قبل النشر.",
    publishError: "حدث خطأ أثناء إنشاء محادثة جديدة",
    largeOptionCountWarning:
      "تم ضبط هذا السؤال على القائمة ويحتوي على {count} خيارات. فكّر في استخدام تلقائي أو قائمة منسدلة قابلة للبحث ليتمكن المشاركون من تصفح الإجابات بسرعة أكبر.",
    confirmRemoveQuestionMessage: "إزالة هذا السؤال من الاستبيان؟",
    confirmRemoveOptionMessage: "إزالة هذا الخيار من السؤال؟",
    confirmRemoveQuestionButtonLabel: "إزالة السؤال",
    confirmRemoveOptionButtonLabel: "إزالة الخيار",
    cancelLabel: "إلغاء",
  },
  es: {
    publishButton: "Publicar",
    addQuestionButton: "Agregar pregunta",
    pageTitle: "Encuesta de la conversación",
    pageDescription:
      "Configure el paso de encuesta que aparece antes de que los participantes puedan votar sobre propuestas o crear nuevas.",
    surveyParticipationHint:
      "Cuando existe una encuesta, el paso de encuesta es obligatorio. Los participantes deben pasar por él antes de votar o crear propuestas, aunque algunas o todas las preguntas sean opcionales. Solo los votos de participantes que completan este paso se incluyen en el análisis.",
    noQuestionsTitle: "Aún no hay encuesta",
    noQuestionsDescription:
      "Déjelo vacío para publicar sin encuesta o agregue preguntas ahora.",
    questionLabel: "Pregunta {number}",
    requiredLabel: "Obligatoria",
    optionalLabel: "Opcional",
    questionPromptLabel: "Enunciado de la pregunta",
    removeQuestionLabel: "Eliminar",
    optionLabel: "Opción {number}",
    addOptionLabel: "Agregar opción",
    minSelectionsLabel: "Selecciones mínimas",
    maxSelectionsLabel: "Selecciones máximas",
    choiceDisplayLabel: "Visualización",
    choiceDisplayAuto: "Automático",
    choiceDisplayList: "Lista",
    choiceDisplayDropdown: "Desplegable con búsqueda",
    surveyValidationError:
      "Complete todas las preguntas de la encuesta antes de publicar.",
    publishError: "Error al intentar crear una nueva conversación",
    largeOptionCountWarning:
      "Esta pregunta está configurada como Lista y tiene {count} opciones. Considere usar Automático o Desplegable con búsqueda para que los participantes puedan revisar las respuestas más rápido.",
    confirmRemoveQuestionMessage: "¿Eliminar esta pregunta de la encuesta?",
    confirmRemoveOptionMessage: "¿Eliminar esta opción de la pregunta?",
    confirmRemoveQuestionButtonLabel: "Eliminar pregunta",
    confirmRemoveOptionButtonLabel: "Eliminar opción",
    cancelLabel: "Cancelar",
  },
  fa: {
    publishButton: "انتشار",
    addQuestionButton: "افزودن پرسش",
    pageTitle: "نظرسنجی گفتگو",
    pageDescription:
      "مرحله نظرسنجی را که پیش از رأی دادن شرکت‌کنندگان به گزاره‌ها یا ایجاد گزاره‌های جدید نمایش داده می‌شود تنظیم کنید.",
    surveyParticipationHint:
      "وقتی نظرسنجی وجود دارد، مرحله نظرسنجی الزامی است. شرکت‌کنندگان باید پیش از رأی دادن یا ایجاد گزاره از آن عبور کنند، حتی اگر برخی یا همه پرسش‌ها اختیاری باشند. فقط رأی‌های شرکت‌کنندگانی که این مرحله را کامل می‌کنند در تحلیل وارد می‌شود.",
    noQuestionsTitle: "هنوز نظرسنجی‌ای وجود ندارد",
    noQuestionsDescription:
      "برای انتشار بدون نظرسنجی این بخش را خالی بگذارید، یا همین حالا پرسش اضافه کنید.",
    questionLabel: "پرسش {number}",
    requiredLabel: "الزامی",
    optionalLabel: "اختیاری",
    questionPromptLabel: "متن پرسش",
    removeQuestionLabel: "حذف",
    optionLabel: "گزینه {number}",
    addOptionLabel: "افزودن گزینه",
    minSelectionsLabel: "حداقل انتخاب‌ها",
    maxSelectionsLabel: "حداکثر انتخاب‌ها",
    choiceDisplayLabel: "نمایش",
    choiceDisplayAuto: "خودکار",
    choiceDisplayList: "فهرست",
    choiceDisplayDropdown: "فهرست کشویی قابل جست‌وجو",
    surveyValidationError: "پیش از انتشار، همه پرسش‌های نظرسنجی را کامل کنید.",
    publishError: "هنگام ایجاد گفتگوی جدید خطایی رخ داد",
    largeOptionCountWarning:
      "این پرسش روی فهرست تنظیم شده و {count} گزینه دارد. برای اینکه شرکت‌کنندگان سریع‌تر گزینه‌ها را مرور کنند، حالت خودکار یا فهرست کشویی قابل جست‌وجو را در نظر بگیرید.",
    confirmRemoveQuestionMessage: "این پرسش از نظرسنجی حذف شود؟",
    confirmRemoveOptionMessage: "این گزینه از پرسش حذف شود؟",
    confirmRemoveQuestionButtonLabel: "حذف پرسش",
    confirmRemoveOptionButtonLabel: "حذف گزینه",
    cancelLabel: "لغو",
  },
  fr: {
    publishButton: "Publier",
    addQuestionButton: "Ajouter une question",
    pageTitle: "Questionnaire de la conversation",
    pageDescription:
      "Configurez l'étape de questionnaire affichée avant que les participants puissent voter sur des propositions ou en créer.",
    surveyParticipationHint:
      "Lorsqu'un questionnaire existe, l'étape de questionnaire est requise. Les participants doivent y passer avant de voter ou de créer des propositions, même si certaines questions ou toutes les questions sont facultatives. Seuls les votes des participants qui terminent cette étape sont pris en compte dans l'analyse.",
    noQuestionsTitle: "Pas encore de questionnaire",
    noQuestionsDescription:
      "Laissez cette étape vide pour publier sans questionnaire, ou ajoutez des questions maintenant.",
    questionLabel: "Question {number}",
    requiredLabel: "Requis",
    optionalLabel: "Facultatif",
    questionPromptLabel: "Intitulé de la question",
    removeQuestionLabel: "Supprimer",
    optionLabel: "Option {number}",
    addOptionLabel: "Ajouter une option",
    minSelectionsLabel: "Sélections minimales",
    maxSelectionsLabel: "Sélections maximales",
    choiceDisplayLabel: "Affichage",
    choiceDisplayAuto: "Automatique",
    choiceDisplayList: "Liste",
    choiceDisplayDropdown: "Liste déroulante avec recherche",
    surveyValidationError:
      "Veuillez compléter toutes les questions du questionnaire avant de publier.",
    publishError: "Erreur lors de la création d'une nouvelle conversation",
    largeOptionCountWarning:
      "Cette question est réglée sur Liste et comporte {count} options. Pensez à utiliser Automatique ou Liste déroulante avec recherche pour aider les participants à parcourir les réponses plus vite.",
    confirmRemoveQuestionMessage: "Supprimer cette question du questionnaire ?",
    confirmRemoveOptionMessage: "Supprimer cette option de la question ?",
    confirmRemoveQuestionButtonLabel: "Supprimer la question",
    confirmRemoveOptionButtonLabel: "Supprimer l'option",
    cancelLabel: "Annuler",
  },
  he: {
    publishButton: "פרסום",
    addQuestionButton: "הוספת שאלה",
    pageTitle: "סקר השיחה",
    pageDescription:
      "הגדירו את שלב הסקר שמוצג לפני שמשתתפים יכולים להצביע על הצהרות או ליצור חדשות.",
    surveyParticipationHint:
      "כאשר קיים סקר, שלב הסקר נדרש. המשתתפים חייבים לעבור דרכו לפני הצבעה או יצירת הצהרות, גם אם חלק מהשאלות או כולן אופציונליות. רק הצבעות של משתתפים שמשלימים את השלב הזה נכללות בניתוח.",
    noQuestionsTitle: "עדיין אין סקר",
    noQuestionsDescription:
      "השאירו את השלב הזה ריק כדי לפרסם בלי סקר, או הוסיפו שאלות עכשיו.",
    questionLabel: "שאלה {number}",
    requiredLabel: "נדרש",
    optionalLabel: "אופציונלי",
    questionPromptLabel: "נוסח השאלה",
    removeQuestionLabel: "הסרה",
    optionLabel: "אפשרות {number}",
    addOptionLabel: "הוספת אפשרות",
    minSelectionsLabel: "מינימום בחירות",
    maxSelectionsLabel: "מקסימום בחירות",
    choiceDisplayLabel: "תצוגה",
    choiceDisplayAuto: "אוטומטי",
    choiceDisplayList: "רשימה",
    choiceDisplayDropdown: "תפריט נפתח עם חיפוש",
    surveyValidationError: "יש להשלים את כל שאלות הסקר לפני הפרסום.",
    publishError: "שגיאה בניסיון ליצור שיחה חדשה",
    largeOptionCountWarning:
      "השאלה הזו מוגדרת כרשימה ויש בה {count} אפשרויות. שקלו להשתמש באוטומטי או בתפריט נפתח עם חיפוש כדי שהמשתתפים יוכלו לסרוק תשובות מהר יותר.",
    confirmRemoveQuestionMessage: "להסיר את השאלה הזו מהסקר?",
    confirmRemoveOptionMessage: "להסיר את האפשרות הזו מהשאלה?",
    confirmRemoveQuestionButtonLabel: "הסרת שאלה",
    confirmRemoveOptionButtonLabel: "הסרת אפשרות",
    cancelLabel: "ביטול",
  },
  ja: {
    publishButton: "公開",
    addQuestionButton: "質問を追加",
    pageTitle: "会話アンケート",
    pageDescription:
      "参加者が意見に投票したり新しい意見を作成したりする前に表示されるアンケート手順を設定します。",
    surveyParticipationHint:
      "アンケートがある場合、アンケート手順は必須です。一部またはすべての質問が任意でも、参加者は投票や意見の作成の前にこの手順を通る必要があります。この手順を完了した参加者の投票のみが分析に含まれます。",
    noQuestionsTitle: "アンケートはまだありません",
    noQuestionsDescription:
      "アンケートなしで公開する場合はこのままにするか、今すぐ質問を追加してください。",
    questionLabel: "質問 {number}",
    requiredLabel: "必須",
    optionalLabel: "任意",
    questionPromptLabel: "質問文",
    removeQuestionLabel: "削除",
    optionLabel: "選択肢 {number}",
    addOptionLabel: "選択肢を追加",
    minSelectionsLabel: "最小選択数",
    maxSelectionsLabel: "最大選択数",
    choiceDisplayLabel: "表示",
    choiceDisplayAuto: "自動",
    choiceDisplayList: "リスト",
    choiceDisplayDropdown: "検索可能なドロップダウン",
    surveyValidationError:
      "公開前にアンケートの質問をすべて完成させてください。",
    publishError: "新しい会話の作成中にエラーが発生しました",
    largeOptionCountWarning:
      "この質問はリスト表示に設定されており、{count} 個の選択肢があります。参加者が回答をすばやく確認できるように、自動または検索可能なドロップダウンの使用を検討してください。",
    confirmRemoveQuestionMessage: "この質問をアンケートから削除しますか？",
    confirmRemoveOptionMessage: "この選択肢を質問から削除しますか？",
    confirmRemoveQuestionButtonLabel: "質問を削除",
    confirmRemoveOptionButtonLabel: "選択肢を削除",
    cancelLabel: "キャンセル",
  },
  ky: {
    publishButton: "Жарыялоо",
    addQuestionButton: "Суроо кошуу",
    pageTitle: "Талкуунун сурамжылоосу",
    pageDescription:
      "Катышуучулар пикирлерге добуш берип же жаңы пикирлерди түзө алышынан мурун көрсөтүлүүчү сурамжылоо кадамын жөндөңүз.",
    surveyParticipationHint:
      "Сурамжылоо бар болсо, сурамжылоо кадамы милдеттүү. Айрым суроолор же бардык суроолор ыктыярдуу болсо да, катышуучулар добуш берүү же пикир түзүүдөн мурун бул кадамдан өтүшү керек. Бул кадамды аяктаган катышуучулардын добуштары гана талдоого кирет.",
    noQuestionsTitle: "Азырынча сурамжылоо жок",
    noQuestionsDescription:
      "Сурамжылоосуз жарыялоо үчүн муну бош калтырыңыз же азыр суроолорду кошуңуз.",
    questionLabel: "Суроо {number}",
    requiredLabel: "Милдеттүү",
    optionalLabel: "Ыктыярдуу",
    questionPromptLabel: "Суроонун тексти",
    removeQuestionLabel: "Өчүрүү",
    optionLabel: "Вариант {number}",
    addOptionLabel: "Вариант кошуу",
    minSelectionsLabel: "Минималдуу тандоо",
    maxSelectionsLabel: "Максималдуу тандоо",
    choiceDisplayLabel: "Көрсөтүү",
    choiceDisplayAuto: "Авто",
    choiceDisplayList: "Тизме",
    choiceDisplayDropdown: "Издөөгө боло турган ачылма тизме",
    surveyValidationError:
      "Жарыялоодон мурун бардык сурамжылоо суроолорун толтуруңуз.",
    publishError: "Жаңы сүйлөшүүнү түзүүдө ката кетти",
    largeOptionCountWarning:
      "Бул суроо Тизме режимине коюлган жана {count} варианты бар. Катышуучулар жоопторду тезирээк карап чыгышы үчүн Авто же издөөчү ачылма тизмени колдонуп көрүңүз.",
    confirmRemoveQuestionMessage: "Бул суроону сурамжылоодон өчүрөсүзбү?",
    confirmRemoveOptionMessage: "Бул вариантты суроодон өчүрөсүзбү?",
    confirmRemoveQuestionButtonLabel: "Суроону өчүрүү",
    confirmRemoveOptionButtonLabel: "Вариантты өчүрүү",
    cancelLabel: "Жокко чыгаруу",
  },
  ru: {
    publishButton: "Опубликовать",
    addQuestionButton: "Добавить вопрос",
    pageTitle: "Опрос обсуждения",
    pageDescription:
      "Настройте шаг опроса, который показывается перед тем, как участники смогут голосовать по высказываниям или создавать новые.",
    surveyParticipationHint:
      "Если есть опрос, шаг опроса обязателен. Участники должны пройти его перед голосованием или созданием высказываний, даже если некоторые или все вопросы необязательные. В анализ включаются только голоса участников, которые завершили этот шаг.",
    noQuestionsTitle: "Опроса пока нет",
    noQuestionsDescription:
      "Оставьте этот шаг пустым, чтобы опубликовать без опроса, или добавьте вопросы сейчас.",
    questionLabel: "Вопрос {number}",
    requiredLabel: "Обязательный",
    optionalLabel: "Необязательный",
    questionPromptLabel: "Текст вопроса",
    removeQuestionLabel: "Удалить",
    optionLabel: "Вариант {number}",
    addOptionLabel: "Добавить вариант",
    minSelectionsLabel: "Минимум выборов",
    maxSelectionsLabel: "Максимум выборов",
    choiceDisplayLabel: "Отображение",
    choiceDisplayAuto: "Авто",
    choiceDisplayList: "Список",
    choiceDisplayDropdown: "Выпадающий список с поиском",
    surveyValidationError: "Перед публикацией заполните все вопросы опроса.",
    publishError: "Ошибка при попытке создать новую беседу",
    largeOptionCountWarning:
      "Этот вопрос настроен как список и содержит {count} вариантов. Рассмотрите режим «Авто» или «Выпадающий список с поиском», чтобы участникам было проще быстро просматривать ответы.",
    confirmRemoveQuestionMessage: "Удалить этот вопрос из опроса?",
    confirmRemoveOptionMessage: "Удалить этот вариант из вопроса?",
    confirmRemoveQuestionButtonLabel: "Удалить вопрос",
    confirmRemoveOptionButtonLabel: "Удалить вариант",
    cancelLabel: "Отмена",
  },
  "zh-Hans": {
    publishButton: "发布",
    addQuestionButton: "添加问题",
    pageTitle: "对话问卷",
    pageDescription: "配置参与者投票或创建意见前看到的问卷步骤。",
    surveyParticipationHint:
      "如果存在问卷，问卷步骤为必需。即使部分或全部问题都是可选的，参与者也必须先经过它，才能投票或创建意见。只有完成此步骤的参与者投票会计入分析。",
    noQuestionsTitle: "还没有问卷",
    noQuestionsDescription: "如要无问卷发布，可保持为空；或者现在添加问题。",
    questionLabel: "问题 {number}",
    requiredLabel: "必答",
    optionalLabel: "可选",
    questionPromptLabel: "问题内容",
    removeQuestionLabel: "移除",
    optionLabel: "选项 {number}",
    addOptionLabel: "添加选项",
    minSelectionsLabel: "最少选择数",
    maxSelectionsLabel: "最多选择数",
    choiceDisplayLabel: "显示方式",
    choiceDisplayAuto: "自动",
    choiceDisplayList: "列表",
    choiceDisplayDropdown: "可搜索下拉菜单",
    surveyValidationError: "发布前请完成所有问卷问题。",
    publishError: "创建新对话时出错",
    largeOptionCountWarning:
      "此问题设置为列表，并有 {count} 个选项。建议使用“自动”或“可搜索下拉菜单”，让参与者更快浏览答案。",
    confirmRemoveQuestionMessage: "要从问卷中移除这个问题吗？",
    confirmRemoveOptionMessage: "要从问题中移除这个选项吗？",
    confirmRemoveQuestionButtonLabel: "移除问题",
    confirmRemoveOptionButtonLabel: "移除选项",
    cancelLabel: "取消",
  },
  "zh-Hant": {
    publishButton: "發布",
    addQuestionButton: "新增問題",
    pageTitle: "對話問卷",
    pageDescription: "設定參與者投票或創建意見前看到的問卷步驟。",
    surveyParticipationHint:
      "如果存在問卷，問卷步驟為必需。即使部分或全部問題都是可選的，參與者也必須先經過它，才能投票或創建意見。只有完成此步驟的參與者投票會計入分析。",
    noQuestionsTitle: "還沒有問卷",
    noQuestionsDescription:
      "若要不含問卷直接發布，可保持空白；或現在新增問題。",
    questionLabel: "問題 {number}",
    requiredLabel: "必答",
    optionalLabel: "可選",
    questionPromptLabel: "問題內容",
    removeQuestionLabel: "移除",
    optionLabel: "選項 {number}",
    addOptionLabel: "新增選項",
    minSelectionsLabel: "最少選擇數",
    maxSelectionsLabel: "最多選擇數",
    choiceDisplayLabel: "顯示方式",
    choiceDisplayAuto: "自動",
    choiceDisplayList: "列表",
    choiceDisplayDropdown: "可搜尋下拉選單",
    surveyValidationError: "發布前請完成所有問卷問題。",
    publishError: "建立新對話時發生錯誤",
    largeOptionCountWarning:
      "此問題設定為列表，且有 {count} 個選項。建議使用「自動」或「可搜尋下拉選單」，讓參與者更快瀏覽答案。",
    confirmRemoveQuestionMessage: "要從問卷中移除這個問題嗎？",
    confirmRemoveOptionMessage: "要從問題中移除這個選項嗎？",
    confirmRemoveQuestionButtonLabel: "移除問題",
    confirmRemoveOptionButtonLabel: "移除選項",
    cancelLabel: "取消",
  },
};
