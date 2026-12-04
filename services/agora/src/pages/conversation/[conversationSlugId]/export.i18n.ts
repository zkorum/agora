import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ExportPageTranslations {
  pageTitle: string;
  pageDescription: string;
  format: string;
  spreadsheet: string;
  dataPackage: string;
  includeVotes: string;
  previousExports: string;
  conversationLoadError: string;
  exportRequestError: string;
  exportCooldownMinutes: string; // Expects {minutes} parameter
  exportCooldownSeconds: string; // Expects {seconds} parameter
  viewConversation: string;
  requestExportAriaLabel: string;
  // Export request failure reasons (i18n for discriminated union reasons)
  errorActiveExportInProgress: string;
  errorConversationNotFound: string;
  errorNoOpinions: string;
  errorUnsupportedConversationType: string;
  exportFeatureDisabled: string;
}

export const exportPageTranslations: Record<
  SupportedDisplayLanguageCodes,
  ExportPageTranslations
> = {
  en: {
    pageTitle: "Export Conversation",
    pageDescription: "Choose the file to generate for this activity.",
    format: "File format",
    spreadsheet: "Spreadsheet",
    dataPackage: "Analytical data package",
    includeVotes:
      "Include individual vote rows when the counted revisions can be verified",
    previousExports: "Previous Exports",
    conversationLoadError:
      "Failed to load conversation details. Please try again.",
    exportRequestError: "Failed to create export. Please try again.",
    exportCooldownMinutes:
      "Export cooldown active. You can request another export in {minutes} minute(s).",
    exportCooldownSeconds:
      "Export cooldown active. You can request another export in {seconds} second(s).",
    viewConversation: "View conversation",
    requestExportAriaLabel: "Request export of conversation data",
    errorActiveExportInProgress:
      "An export is already in progress. Please wait for it to complete.",
    errorConversationNotFound: "Conversation not found",
    errorNoOpinions:
      "This conversation has no statements to export. Add some statements first.",
    errorUnsupportedConversationType:
      "Export is not available for prioritization conversations yet.",
    exportFeatureDisabled: "Export feature is disabled",
  },
  de: {
    pageTitle: "Diskussion exportieren",
    pageDescription: "Wählen Sie das Dateiformat für den Export.",
    format: "Dateiformat",
    spreadsheet: "Tabelle",
    dataPackage: "Datenpaket zur Analyse",
    includeVotes:
      "Einzelne Stimmen einschließen, wenn die gezählten Stimmen überprüfbar sind",
    previousExports: "Vorherige Exporte",
    conversationLoadError:
      "Fehler beim Laden der Diskussionsdetails. Bitte versuchen Sie es erneut.",
    exportRequestError:
      "Fehler beim Erstellen des Exports. Bitte versuchen Sie es erneut.",
    exportCooldownMinutes:
      "Export-Abkühlzeit aktiv. Sie können einen weiteren Export in {minutes} Minute(n) anfordern.",
    exportCooldownSeconds:
      "Export-Abkühlzeit aktiv. Sie können einen weiteren Export in {seconds} Sekunde(n) anfordern.",
    viewConversation: "Diskussion ansehen",
    requestExportAriaLabel: "Export von Diskussionsdaten anfordern",
    errorActiveExportInProgress:
      "Ein Export läuft bereits ab. Bitte warten Sie, bis dieser abgeschlossen ist.",
    errorConversationNotFound: "Diskussion nicht gefunden",
    errorNoOpinions:
      "Diese Diskussion enthält keine Aussagen zum Export. Bitte fügen Sie zuerst einige Aussagen hinzu.",
    errorUnsupportedConversationType:
      "Der Export ist für Diskussionen im Priorisierungsmodus noch nicht verfügbar.",
    exportFeatureDisabled: "Exportfunktion ist deaktiviert",
  },
  hi: {
    pageTitle: "चर्चा निर्यात करें",
    pageDescription: "निर्यात के लिए फ़ाइल का प्रारूप चुनें।",
    format: "फ़ाइल का प्रारूप",
    spreadsheet: "स्प्रेडशीट",
    dataPackage: "विश्लेषण के लिए डेटा पैकेज",
    includeVotes: "सत्यापन संभव होने पर गिने गए मतों का अलग-अलग विवरण शामिल करें",
    previousExports: "पिछले निर्यात",
    conversationLoadError:
      "चर्चा विवरण लोड करने में विफल। कृपया पुनः प्रयास करें।",
    exportRequestError: "निर्यात बनाने में विफल। कृपया पुनः प्रयास करें।",
    exportCooldownMinutes:
      "निर्यात कूलडाउन सक्रिय है। आप {minutes} मिनट(ों) में एक और निर्यात का अनुरोध कर सकते हैं।",
    exportCooldownSeconds:
      "निर्यात कूलडाउन सक्रिय है। आप {seconds} सेकंड(ों) में एक और निर्यात का अनुरोध कर सकते हैं।",
    viewConversation: "चर्चा देखें",
    requestExportAriaLabel: "चर्चा डेटा का निर्यात का अनुरोध करें",
    errorActiveExportInProgress:
      "एक निर्यात पहले से ही प्रगति पर है। कृपया इसके पूरा होने तक प्रतीक्षा करें।",
    errorConversationNotFound: "चर्चा नहीं मिली",
    errorNoOpinions:
      "इस चर्चा में निर्यात करने के लिए कोई कथन नहीं है। पहले कुछ कथन जोड़ें।",
    errorUnsupportedConversationType:
      "प्राथमिकता निर्धारण चर्चाओं के लिए निर्यात अभी उपलब्ध नहीं है।",
    exportFeatureDisabled: "निर्यात सुविधा अक्षम है",
  },
  ar: {
    pageTitle: "تصدير المحادثة",
    pageDescription: "اختر الملف المراد إنشاؤه لهذا النشاط.",
    format: "تنسيق الملف",
    spreadsheet: "جدول بيانات",
    dataPackage: "حزمة بيانات تحليلية",
    includeVotes: "تضمين الأصوات الفردية عند إمكانية التحقق منها",
    previousExports: "الصادرات السابقة",
    conversationLoadError: "فشل تحميل تفاصيل المحادثة. يرجى المحاولة مرة أخرى.",
    exportRequestError: "فشل إنشاء التصدير. يرجى المحاولة مرة أخرى.",
    exportCooldownMinutes:
      "فترة التهدئة للتصدير نشطة. يمكنك طلب تصدير آخر خلال {minutes} دقيقة.",
    exportCooldownSeconds:
      "فترة التهدئة للتصدير نشطة. يمكنك طلب تصدير آخر خلال {seconds} ثانية.",
    viewConversation: "عرض المحادثة",
    requestExportAriaLabel: "طلب تصدير بيانات المحادثة",
    errorActiveExportInProgress:
      "التصدير قيد التقدم بالفعل. يرجى الانتظار حتى يكتمل.",
    errorConversationNotFound: "المحادثة غير موجودة",
    errorNoOpinions:
      "لا توجد مقترحات في هذه المحادثة للتصدير. أضف بعض المقترحات أولاً.",
    errorUnsupportedConversationType:
      "التصدير غير متاح لمحادثات تحديد الأولويات بعد.",
    exportFeatureDisabled: "ميزة التصدير معطلة",
  },
  es: {
    pageTitle: "Exportar Conversación",
    pageDescription:
      "Elige el archivo que quieres generar para esta actividad.",
    format: "Formato de archivo",
    spreadsheet: "Hoja de cálculo",
    dataPackage: "Paquete de datos analíticos",
    includeVotes: "Incluir los votos individuales cuando puedan verificarse",
    previousExports: "Exportaciones Anteriores",
    conversationLoadError:
      "Error al cargar los detalles de la conversación. Por favor, inténtelo de nuevo.",
    exportRequestError:
      "Error al crear la exportación. Por favor, inténtelo de nuevo.",
    exportCooldownMinutes:
      "Período de espera activo. Puede solicitar otra exportación en {minutes} minuto(s).",
    exportCooldownSeconds:
      "Período de espera activo. Puede solicitar otra exportación en {seconds} segundo(s).",
    viewConversation: "Ver conversación",
    requestExportAriaLabel: "Solicitar exportación de datos de conversación",
    errorActiveExportInProgress:
      "Ya hay una exportación en progreso. Por favor, espere a que se complete.",
    errorConversationNotFound: "Conversación no encontrada",
    errorNoOpinions:
      "Esta conversación no tiene proposiciones para exportar. Añada algunas proposiciones primero.",
    errorUnsupportedConversationType:
      "La exportación aún no está disponible para conversaciones de priorización.",
    exportFeatureDisabled: "La función de exportación está deshabilitada",
  },
  fa: {
    pageTitle: "خروجی گفتگو",
    pageDescription: "فایل مورد نظر برای این فعالیت را انتخاب کنید.",
    format: "قالب فایل",
    spreadsheet: "صفحه‌گسترده",
    dataPackage: "بستهٔ داده‌های تحلیلی",
    includeVotes: "در صورت امکان تأیید، رأی‌های فردی را هم اضافه کن",
    previousExports: "خروجی‌های قبلی",
    conversationLoadError:
      "بارگذاری جزئیات گفتگو ناموفق بود. لطفاً دوباره تلاش کنید.",
    exportRequestError: "ایجاد خروجی ناموفق بود. لطفاً دوباره تلاش کنید.",
    exportCooldownMinutes:
      "دوره انتظار خروجی فعال است. شما می‌توانید پس از {minutes} دقیقه خروجی دیگری درخواست کنید.",
    exportCooldownSeconds:
      "دوره انتظار خروجی فعال است. شما می‌توانید پس از {seconds} ثانیه خروجی دیگری درخواست کنید.",
    viewConversation: "مشاهده گفتگو",
    requestExportAriaLabel: "درخواست خروجی داده‌های گفتگو",
    errorActiveExportInProgress:
      "یک خروجی در حال انجام است. لطفاً تا تکمیل آن صبر کنید.",
    errorConversationNotFound: "گفتگو یافت نشد",
    errorNoOpinions:
      "این گفتگو گزاره‌ای برای خروجی ندارد. ابتدا چند گزاره اضافه کنید.",
    errorUnsupportedConversationType:
      "خروجی برای گفتگوهای اولویت‌بندی هنوز در دسترس نیست.",
    exportFeatureDisabled: "قابلیت خروجی غیرفعال است",
  },
  he: {
    pageTitle: "ייצוא שיחה",
    pageDescription: "בחרו את הקובץ שברצונכם ליצור לפעילות זו.",
    format: "פורמט הקובץ",
    spreadsheet: "גיליון אלקטרוני",
    dataPackage: "חבילת נתונים לניתוח",
    includeVotes: "לכלול הצבעות בודדות כאשר ניתן לאמת אותן",
    previousExports: "ייצואים קודמים",
    conversationLoadError: "טעינת פרטי השיחה נכשלה. אנא נסו שוב.",
    exportRequestError: "יצירת הייצוא נכשלה. אנא נסו שוב.",
    exportCooldownMinutes:
      "תקופת המתנה לייצוא פעילה. תוכלו לבקש ייצוא נוסף בעוד {minutes} דקות.",
    exportCooldownSeconds:
      "תקופת המתנה לייצוא פעילה. תוכלו לבקש ייצוא נוסף בעוד {seconds} שניות.",
    viewConversation: "צפייה בשיחה",
    requestExportAriaLabel: "בקשת ייצוא נתוני שיחה",
    errorActiveExportInProgress: "ייצוא כבר מתבצע. אנא המתינו לסיומו.",
    errorConversationNotFound: "השיחה לא נמצאה",
    errorNoOpinions: "לשיחה זו אין הצהרות לייצוא. הוסיפו הצהרות תחילה.",
    errorUnsupportedConversationType: "ייצוא עדיין אינו זמין לשיחות תעדוף.",
    exportFeatureDisabled: "תכונת הייצוא מושבתת",
  },
  fr: {
    pageTitle: "Exporter la Conversation",
    pageDescription: "Choisissez le fichier à générer pour cette activité.",
    format: "Format du fichier",
    spreadsheet: "Tableur",
    dataPackage: "Données pour l’analyse",
    includeVotes:
      "Inclure les votes individuels lorsque les votes comptabilisés sont vérifiables",
    previousExports: "Exports Précédents",
    conversationLoadError:
      "Échec du chargement des détails de la conversation. Veuillez réessayer.",
    exportRequestError: "Échec de la création de l'export. Veuillez réessayer.",
    exportCooldownMinutes:
      "Période d'attente active. Vous pouvez demander un autre export dans {minutes} minute(s).",
    exportCooldownSeconds:
      "Période d'attente active. Vous pouvez demander un autre export dans {seconds} seconde(s).",
    viewConversation: "Voir la conversation",
    requestExportAriaLabel: "Demander l'export des données de conversation",
    errorActiveExportInProgress:
      "Un export est déjà en cours. Veuillez attendre qu'il soit terminé.",
    errorConversationNotFound: "Conversation introuvable",
    errorNoOpinions:
      "Cette conversation n'a pas de propositions à exporter. Ajoutez d'abord quelques propositions.",
    errorUnsupportedConversationType:
      "L'export n'est pas encore disponible pour les conversations de priorisation.",
    exportFeatureDisabled: "La fonction d'export est désactivée",
  },
  "zh-Hans": {
    pageTitle: "导出对话",
    pageDescription: "选择要为此活动生成的文件。",
    format: "文件格式",
    spreadsheet: "电子表格",
    dataPackage: "分析数据包",
    includeVotes: "包含可验证的个人投票记录",
    previousExports: "以前的导出",
    conversationLoadError: "无法加载对话详情。请重试。",
    exportRequestError: "无法创建导出。请重试。",
    exportCooldownMinutes:
      "导出冷却中。您可以在{minutes}分钟后请求另一个导出。",
    exportCooldownSeconds: "导出冷却中。您可以在{seconds}秒后请求另一个导出。",
    viewConversation: "查看对话",
    requestExportAriaLabel: "请求导出对话数据",
    errorActiveExportInProgress: "导出正在进行中。请等待完成。",
    errorConversationNotFound: "未找到对话",
    errorNoOpinions: "此对话没有可导出的意见。请先添加一些意见。",
    errorUnsupportedConversationType: "优先排序对话尚不支持导出。",
    exportFeatureDisabled: "导出功能已禁用",
  },
  "zh-Hant": {
    pageTitle: "匯出對話",
    pageDescription: "選擇要為此活動產生的檔案。",
    format: "檔案格式",
    spreadsheet: "試算表",
    dataPackage: "分析資料套件",
    includeVotes: "包含可驗證的個人投票紀錄",
    previousExports: "先前的匯出",
    conversationLoadError: "無法載入對話詳情。請重試。",
    exportRequestError: "無法建立匯出。請重試。",
    exportCooldownMinutes:
      "匯出冷卻中。您可以在{minutes}分鐘後請求另一個匯出。",
    exportCooldownSeconds: "匯出冷卻中。您可以在{seconds}秒後請求另一個匯出。",
    viewConversation: "檢視對話",
    requestExportAriaLabel: "請求匯出對話資料",
    errorActiveExportInProgress: "匯出正在進行中。請等待完成。",
    errorConversationNotFound: "未找到對話",
    errorNoOpinions: "此對話沒有可匯出的意見。請先新增一些意見。",
    errorUnsupportedConversationType: "優先排序對話尚不支援匯出。",
    exportFeatureDisabled: "匯出功能已停用",
  },
  ja: {
    pageTitle: "会話をエクスポート",
    pageDescription: "この活動について作成するファイルを選んでください。",
    format: "ファイル形式",
    spreadsheet: "スプレッドシート",
    dataPackage: "分析用データパッケージ",
    includeVotes: "検証できた場合に個々の投票を含める",
    previousExports: "以前のエクスポート",
    conversationLoadError:
      "会話の詳細を読み込めませんでした。もう一度お試しください。",
    exportRequestError:
      "エクスポートの作成に失敗しました。もう一度お試しください。",
    exportCooldownMinutes:
      "エクスポートのクールダウン中です。{minutes}分後に別のエクスポートをリクエストできます。",
    exportCooldownSeconds:
      "エクスポートのクールダウン中です。{seconds}秒後に別のエクスポートをリクエストできます。",
    viewConversation: "会話を表示",
    requestExportAriaLabel: "会話データのエクスポートをリクエスト",
    errorActiveExportInProgress:
      "エクスポートはすでに進行中です。完了するまでお待ちください。",
    errorConversationNotFound: "会話が見つかりません",
    errorNoOpinions:
      "この会話にはエクスポートする意見がありません。まず意見を追加してください。",
    errorUnsupportedConversationType:
      "優先順位付けの会話はまだエクスポートできません。",
    exportFeatureDisabled: "エクスポート機能は無効です",
  },
  ky: {
    pageTitle: "Талкууну экспорттоо",
    pageDescription: "Бул иш-чара үчүн түзүлө турган файлды тандаңыз.",
    format: "Файл форматы",
    spreadsheet: "Электрондук жадыбал",
    dataPackage: "Талдоо үчүн маалымат топтому",
    includeVotes: "Текшерүүгө мүмкүн болгон жеке добуштарды кошуу",
    previousExports: "Мурунку экспорттор",
    conversationLoadError:
      "Талкуу маалыматтарын жүктөө ишке ашкан жок. Кайра аракет кылыңыз.",
    exportRequestError: "Экспортту түзүү ишке ашкан жок. Кайра аракет кылыңыз.",
    exportCooldownMinutes:
      "Экспорт күтүү режиминде. {minutes} мүнөттөн кийин башка экспорт сурай аласыз.",
    exportCooldownSeconds:
      "Экспорт күтүү режиминде. {seconds} секунддан кийин башка экспорт сурай аласыз.",
    viewConversation: "Талкууну көрүү",
    requestExportAriaLabel: "Талкуу маалыматтарын экспорттоону суроо",
    errorActiveExportInProgress:
      "Экспорт мурунтан эле жүрүп жатат. Аяктаганча күтүңүз.",
    errorConversationNotFound: "Талкуу табылган жок",
    errorNoOpinions:
      "Бул талкууда экспорттоого пикирлер жок. Алгач пикирлерди кошуңуз.",
    errorUnsupportedConversationType:
      "Артыкчылык берүү талкууларын экспорттоо азырынча жеткиликтүү эмес.",
    exportFeatureDisabled: "Экспорт функциясы өчүрүлгөн",
  },
  ru: {
    pageTitle: "Экспорт обсуждения",
    pageDescription: "Выберите файл для этого обсуждения.",
    format: "Формат файла",
    spreadsheet: "Электронная таблица",
    dataPackage: "Пакет данных для анализа",
    includeVotes: "Включить отдельные голоса, если их можно подтвердить",
    previousExports: "Предыдущие экспорты",
    conversationLoadError:
      "Не удалось загрузить данные обсуждения. Пожалуйста, попробуйте ещё раз.",
    exportRequestError:
      "Не удалось создать экспорт. Пожалуйста, попробуйте ещё раз.",
    exportCooldownMinutes:
      "Период ожидания экспорта. Вы сможете запросить новый экспорт через {minutes} мин.",
    exportCooldownSeconds:
      "Период ожидания экспорта. Вы сможете запросить новый экспорт через {seconds} сек.",
    viewConversation: "Просмотреть обсуждение",
    requestExportAriaLabel: "Запросить экспорт данных обсуждения",
    errorActiveExportInProgress:
      "Экспорт уже выполняется. Пожалуйста, дождитесь его завершения.",
    errorConversationNotFound: "Обсуждение не найдено",
    errorNoOpinions:
      "В этом обсуждении нет высказываний для экспорта. Сначала добавьте высказывания.",
    errorUnsupportedConversationType:
      "Экспорт пока недоступен для обсуждений с приоритизацией.",
    exportFeatureDisabled: "Функция экспорта отключена",
  },
};
