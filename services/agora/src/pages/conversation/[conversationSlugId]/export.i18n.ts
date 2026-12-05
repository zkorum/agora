import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ExportPageTranslations {
  pageTitle: string;
  generateFile: string;
  pageDescription: string;
  format: string;
  spreadsheet: string;
  dataPackage: string;
  includeVotes: string;
  previousExports: string;
  conversationLoadError: string;
  exportRequestError: string;
  viewConversation: string;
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
    generateFile: "Generate file",
    pageTitle: "Export conversation",
    pageDescription: "Choose a format for your export.",
    format: "File format",
    spreadsheet: "Spreadsheet",
    dataPackage: "Data package for analysis",
    includeVotes:
      "Include individual votes if Agora can verify which votes were counted",
    previousExports: "Previous exports",
    conversationLoadError:
      "Failed to load conversation details. Please try again.",
    exportRequestError: "Failed to create export. Please try again.",
    viewConversation: "View conversation",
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
    generateFile: "Datei erstellen",
    pageTitle: "Diskussion exportieren",
    pageDescription: "Wählen Sie das Dateiformat für den Export.",
    format: "Dateiformat",
    spreadsheet: "Tabelle",
    dataPackage: "Datenpaket zur Analyse",
    includeVotes:
      "Einzelne Stimmen einbeziehen, wenn Agora überprüfen kann, welche Stimmen in die Auswertung eingeflossen sind",
    previousExports: "Vorherige Exporte",
    conversationLoadError:
      "Fehler beim Laden der Diskussionsdetails. Bitte versuchen Sie es erneut.",
    exportRequestError:
      "Fehler beim Erstellen des Exports. Bitte versuchen Sie es erneut.",
    viewConversation: "Diskussion ansehen",
    errorActiveExportInProgress:
      "Ein Export wird bereits erstellt. Bitte warten Sie, bis dieser abgeschlossen ist.",
    errorConversationNotFound: "Diskussion nicht gefunden",
    errorNoOpinions:
      "Diese Diskussion enthält keine Aussagen zum Export. Bitte fügen Sie zuerst einige Aussagen hinzu.",
    errorUnsupportedConversationType:
      "Der Export ist für Diskussionen im Priorisierungsmodus noch nicht verfügbar.",
    exportFeatureDisabled: "Exportfunktion ist deaktiviert",
  },
  hi: {
    generateFile: "फ़ाइल बनाएँ",
    pageTitle: "चर्चा निर्यात करें",
    pageDescription: "निर्यात के लिए फ़ाइल का प्रारूप चुनें।",
    format: "फ़ाइल का प्रारूप",
    spreadsheet: "स्प्रेडशीट",
    dataPackage: "विश्लेषण के लिए डेटा पैकेज",
    includeVotes:
      "अगर Agora पुष्टि कर सके कि कौन-से मत गिने गए थे, तो उनका अलग-अलग विवरण शामिल करें",
    previousExports: "पिछले निर्यात",
    conversationLoadError:
      "चर्चा की जानकारी लोड नहीं हो सकी। कृपया फिर से कोशिश करें।",
    exportRequestError: "निर्यात बनाने में विफल। कृपया पुनः प्रयास करें।",
    viewConversation: "चर्चा देखें",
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
    generateFile: "إنشاء الملف",
    pageTitle: "تصدير المحادثة",
    pageDescription: "اختر تنسيق ملف التصدير.",
    format: "تنسيق الملف",
    spreadsheet: "جدول بيانات",
    dataPackage: "حزمة بيانات للتحليل",
    includeVotes:
      "تضمين تفاصيل كل صوت إذا أمكن لـ Agora التحقّق من الأصوات التي احتُسبت في التقرير",
    previousExports: "عمليات التصدير السابقة",
    conversationLoadError: "فشل تحميل تفاصيل المحادثة. يرجى المحاولة مرة أخرى.",
    exportRequestError: "فشل إنشاء التصدير. يرجى المحاولة مرة أخرى.",
    viewConversation: "عرض المحادثة",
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
    generateFile: "Generar archivo",
    pageTitle: "Exportar conversación",
    pageDescription: "Seleccione el formato de exportación.",
    format: "Formato de archivo",
    spreadsheet: "Hoja de cálculo",
    dataPackage: "Paquete de datos para análisis",
    includeVotes:
      "Incluir los votos individuales si Agora puede verificar cuáles se contabilizaron",
    previousExports: "Exportaciones anteriores",
    conversationLoadError:
      "Error al cargar los detalles de la conversación. Por favor, inténtelo de nuevo.",
    exportRequestError:
      "Error al crear la exportación. Por favor, inténtelo de nuevo.",
    viewConversation: "Ver conversación",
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
    generateFile: "ایجاد فایل",
    pageTitle: "خروجی گفت‌وگو",
    pageDescription: "قالب فایل خروجی را انتخاب کنید.",
    format: "قالب فایل",
    spreadsheet: "صفحه‌گسترده",
    dataPackage: "بستهٔ داده برای تحلیل",
    includeVotes:
      "اگر Agora بتواند تأیید کند که کدام رأی‌ها شمرده شده‌اند، جزئیات هر رأی را هم در خروجی بگنجانید",
    previousExports: "خروجی‌های قبلی",
    conversationLoadError:
      "بارگذاری جزئیات گفت‌وگو ناموفق بود. لطفاً دوباره تلاش کنید.",
    exportRequestError: "ایجاد خروجی ناموفق بود. لطفاً دوباره تلاش کنید.",
    viewConversation: "مشاهده گفت‌وگو",
    errorActiveExportInProgress:
      "یک خروجی در حال انجام است. لطفاً تا تکمیل آن صبر کنید.",
    errorConversationNotFound: "گفت‌وگو یافت نشد",
    errorNoOpinions:
      "این گفت‌وگو گزاره‌ای برای خروجی ندارد. ابتدا چند گزاره اضافه کنید.",
    errorUnsupportedConversationType:
      "خروجی برای گفت‌وگوهای اولویت‌بندی هنوز در دسترس نیست.",
    exportFeatureDisabled: "قابلیت خروجی غیرفعال است",
  },
  he: {
    generateFile: "יצירת קובץ",
    pageTitle: "ייצוא שיחה",
    pageDescription: "בחרו את פורמט הקובץ לייצוא.",
    format: "פורמט הקובץ",
    spreadsheet: "גיליון אלקטרוני",
    dataPackage: "חבילת נתונים לניתוח",
    includeVotes: "לכלול כל הצבעה בנפרד אם Agora יכולה לוודא אילו הצבעות נכללו בדוח",
    previousExports: "ייצואים קודמים",
    conversationLoadError: "טעינת פרטי השיחה נכשלה. אנא נסו שוב.",
    exportRequestError: "יצירת הייצוא נכשלה. אנא נסו שוב.",
    viewConversation: "צפייה בשיחה",
    errorActiveExportInProgress: "ייצוא כבר מתבצע. אנא המתינו לסיומו.",
    errorConversationNotFound: "השיחה לא נמצאה",
    errorNoOpinions: "לשיחה זו אין הצהרות לייצוא. הוסיפו הצהרות תחילה.",
    errorUnsupportedConversationType: "ייצוא עדיין אינו זמין לשיחות תעדוף.",
    exportFeatureDisabled: "תכונת הייצוא מושבתת",
  },
  fr: {
    generateFile: "Générer le fichier",
    pageTitle: "Exporter la conversation",
    pageDescription: "Choisissez le format d’export.",
    format: "Format du fichier",
    spreadsheet: "Classeur",
    dataPackage: "Jeu de données pour l’analyse",
    includeVotes:
      "Inclure les votes individuels si Agora peut vérifier lesquels ont été comptabilisés",
    previousExports: "Exports précédents",
    conversationLoadError:
      "Échec du chargement des détails de la conversation. Veuillez réessayer.",
    exportRequestError: "Échec de la création de l’export. Veuillez réessayer.",
    viewConversation: "Voir la conversation",
    errorActiveExportInProgress:
      "Un export est déjà en cours. Veuillez attendre qu’il soit terminé.",
    errorConversationNotFound: "Conversation introuvable",
    errorNoOpinions:
      "Cette conversation ne contient pas de propositions à exporter. Ajoutez d’abord quelques propositions.",
    errorUnsupportedConversationType:
      "L’export n'est pas encore disponible pour les conversations de priorisation.",
    exportFeatureDisabled: "La fonction d’export est désactivée",
  },
  "zh-Hans": {
    generateFile: "生成文件",
    pageTitle: "导出对话",
    pageDescription: "请选择导出文件的格式。",
    format: "文件格式",
    spreadsheet: "电子表格",
    dataPackage: "供分析使用的数据包",
    includeVotes: "如果 Agora 能核实哪些投票已计入结果，则导出相应的逐条投票记录",
    previousExports: "导出记录",
    conversationLoadError: "无法加载对话详情。请重试。",
    exportRequestError: "无法创建导出。请重试。",
    viewConversation: "查看对话",
    errorActiveExportInProgress: "导出正在进行中。请等待完成。",
    errorConversationNotFound: "未找到对话",
    errorNoOpinions: "此对话没有可导出的意见。请先添加一些意见。",
    errorUnsupportedConversationType: "优先排序对话尚不支持导出。",
    exportFeatureDisabled: "导出功能已禁用",
  },
  "zh-Hant": {
    generateFile: "產生檔案",
    pageTitle: "匯出對話",
    pageDescription: "請選擇匯出檔案的格式。",
    format: "檔案格式",
    spreadsheet: "試算表",
    dataPackage: "供分析使用的資料套件",
    includeVotes: "若 Agora 能確認哪些投票已計入結果，則匯出相應的逐筆投票紀錄",
    previousExports: "匯出紀錄",
    conversationLoadError: "無法載入對話詳情。請重試。",
    exportRequestError: "無法建立匯出。請重試。",
    viewConversation: "檢視對話",
    errorActiveExportInProgress: "匯出正在進行中。請等待完成。",
    errorConversationNotFound: "未找到對話",
    errorNoOpinions: "此對話沒有可匯出的意見。請先新增一些意見。",
    errorUnsupportedConversationType: "優先排序對話尚不支援匯出。",
    exportFeatureDisabled: "匯出功能已停用",
  },
  ja: {
    generateFile: "ファイルを作成",
    pageTitle: "会話をエクスポート",
    pageDescription: "エクスポートするファイルの形式を選んでください。",
    format: "ファイル形式",
    spreadsheet: "スプレッドシート",
    dataPackage: "分析用データパッケージ",
    includeVotes:
      "Agora が集計に使われた票を確認できた場合に、個々の投票記録を含める",
    previousExports: "以前のエクスポート",
    conversationLoadError:
      "会話の詳細を読み込めませんでした。もう一度お試しください。",
    exportRequestError:
      "エクスポートの作成に失敗しました。もう一度お試しください。",
    viewConversation: "会話を表示",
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
    generateFile: "Файл түзүү",
    pageTitle: "Талкууну экспорттоо",
    pageDescription: "Экспорттолуучу файлдын форматын тандаңыз.",
    format: "Файл форматы",
    spreadsheet: "Электрондук жадыбал",
    dataPackage: "Талдоо үчүн маалымат топтому",
    includeVotes:
      "Agora кайсы добуштар эсепке алынганын ырастай алса, ошол добуштардын ар бирин өзүнчө көрсөтүү",
    previousExports: "Мурунку экспорттор",
    conversationLoadError:
      "Талкуу маалыматтарын жүктөө ишке ашкан жок. Кайра аракет кылыңыз.",
    exportRequestError: "Экспортту түзүү ишке ашкан жок. Кайра аракет кылыңыз.",
    viewConversation: "Талкууну көрүү",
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
    generateFile: "Создать файл",
    pageTitle: "Экспорт обсуждения",
    pageDescription: "Выберите формат файла для экспорта.",
    format: "Формат файла",
    spreadsheet: "Электронная таблица",
    dataPackage: "Пакет данных для анализа",
    includeVotes:
      "Включить индивидуальные голоса, если Agora может проверить, какие из них вошли в подсчёт",
    previousExports: "Предыдущие экспорты",
    conversationLoadError:
      "Не удалось загрузить данные обсуждения. Пожалуйста, попробуйте ещё раз.",
    exportRequestError:
      "Не удалось создать экспорт. Пожалуйста, попробуйте ещё раз.",
    viewConversation: "Просмотреть обсуждение",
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
