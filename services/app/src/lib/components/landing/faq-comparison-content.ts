import type { locales } from "#lib/paraglide/runtime.js";

import type { FaqItem } from "./faq-content.js";

type Locale = (typeof locales)[number];

interface ComparisonCopy {
  question: string;
  answer: string;
  featureLabel: string;
  features: {
    openSource: string;
    opinionMapping: string;
    llmLabels: string;
    wikiSurvey: string;
    listView: string;
    prioritization: string;
    clusterCount: string;
    clusterHistory: string;
    login: string;
    projectPage: string;
    translation: string;
    community: string;
  };
  loginValues: readonly [string, string];
  translationValues: readonly [string, string];
}

const comparisonCopyByLocale: Record<Locale, ComparisonCopy> = {
  en: {
    question: "How is Agora different from Pol.is?",
    answer:
      "Agora is built for collective decision-making, from finding consensus to identifying shared priorities. It’s inspired by Pol.is, but it isn’t a fork of the app. Mapping uses [Red Dwarf](https://github.com/polis-community/red-dwarf), an open-source Python library, to map opinions and surface common ground. Prioritizing then lets participants compare proposals and identify what to focus on first. The table compares Agora with the standard Pol.is experience; features may differ in other deployments or forks.",
    featureLabel: "Feature",
    features: {
      openSource: "Open source",
      opinionMapping: "Opinion mapping and consensus building",
      llmLabels: "LLM labeling of opinion groups",
      wikiSurvey: "One-statement-at-a-time (wiki-survey) view",
      listView: "List view, forum-style",
      prioritization: "Prioritizing: rank proposals after consensus",
      clusterCount: "Facilitator chooses the number of opinion clusters",
      clusterHistory: "Opinion clusters tracked over time",
      login: "Participant login",
      projectPage: "Branded project page",
      translation: "Multilingual translation",
      community: "Explore public projects",
    },
    loginValues: [
      "✓ Anonymous and/or verified (email, phone or zero-knowledge proof)",
      "Anonymous by default",
    ],
    translationValues: ["✓ Built in, in the page", "Via Google Translate"],
  },
  de: {
    question: "Wie unterscheidet sich Agora von Pol.is?",
    answer:
      "Agora unterstützt Gruppen dabei, gemeinsam Entscheidungen zu treffen – von der Konsensfindung bis zur Festlegung gemeinsamer Prioritäten. Pol.is war eine Inspiration; Agora ist aber keine Abspaltung der App. Für das Meinungsbild nutzt Agora die quelloffene Python-Bibliothek [Red Dwarf](https://github.com/polis-community/red-dwarf), um Meinungen auf einer Karte darzustellen und Gemeinsamkeiten sichtbar zu machen. Bei der Priorisierung vergleichen die Teilnehmenden anschließend Vorschläge und ermitteln, was Vorrang hat. Die Tabelle vergleicht Agora mit der Standardversion von Pol.is. Andere Installationen oder Abspaltungen können davon abweichen.",
    featureLabel: "Funktion",
    features: {
      openSource: "Open Source",
      opinionMapping: "Meinungsbilder erstellen und Konsens finden",
      llmLabels: "Benennung der Meinungsgruppen durch ein Sprachmodell",
      wikiSurvey: "Jeweils eine Aussage anzeigen (Wiki-Umfrage)",
      listView: "Listenansicht wie in einem Forum",
      prioritization: "Priorisierung: Nach dem Konsens Vorschläge ordnen",
      clusterCount:
        "Die Moderationsleitung wählt die Anzahl der Meinungsgruppen",
      clusterHistory: "Meinungsgruppen werden über die Zeit verfolgt",
      login: "Teilnehmenden-Login",
      projectPage: "Projektseite im eigenen Design",
      translation: "Mehrsprachige Übersetzung",
      community: "Öffentliche Projekte entdecken",
    },
    loginValues: [
      "✓ Anonym und/oder verifiziert (E-Mail, Telefon oder Zero-Knowledge-Proof)",
      "Standardmäßig anonym",
    ],
    translationValues: ["✓ Direkt auf der Seite", "Über Google Übersetzer"],
  },
  hi: {
    question: "Agora, Pol.is से किस प्रकार भिन्न है?",
    answer:
      "Agora की मदद से समूह पहले सहमति के बिंदु खोजते हैं और फिर मिलकर तय करते हैं कि किस काम को प्राथमिकता दी जाए। Pol.is से प्रेरणा ज़रूर मिली है, लेकिन Agora उसके कोड की अलग शाखा नहीं है। राय के मानचित्रण में [Red Dwarf](https://github.com/polis-community/red-dwarf) नाम की ओपन-सोर्स Python लाइब्रेरी की मदद से राय का मानचित्र बनता है और सहमति के बिंदु सामने आते हैं। फिर प्राथमिकता निर्धारण में प्रतिभागी प्रस्तावों की तुलना करके तय करते हैं कि पहले किस पर ध्यान दें। तालिका में Agora की तुलना Pol.is के मानक संस्करण से की गई है। दूसरे संस्करणों में सुविधाएँ अलग हो सकती हैं।",
    featureLabel: "विशेषता",
    features: {
      openSource: "ओपन सोर्स",
      opinionMapping: "राय का मानचित्रण और सहमति बनाना",
      llmLabels: "भाषा मॉडल से मत समूहों का नामकरण",
      wikiSurvey: "एक बार में एक कथन देखना (विकी सर्वेक्षण)",
      listView: "फ़ोरम की तरह सूची में सभी कथन देखना",
      prioritization: "प्राथमिकता निर्धारण: आम सहमति के बाद प्रस्तावों को रैंक करें",
      clusterCount: "संचालक मत समूहों की संख्या चुनता है",
      clusterHistory: "समय के साथ मत समूहों को ट्रैक किया जाता है",
      login: "प्रतिभागी लॉगिन",
      projectPage: "ब्रांडेड परियोजना पृष्ठ",
      translation: "बहुभाषी अनुवाद",
      community: "सार्वजनिक परियोजनाएँ देखें",
    },
    loginValues: [
      "✓ गुमनाम और/या सत्यापित (ईमेल, फ़ोन या शून्य-ज्ञान प्रमाण)",
      "डिफ़ॉल्ट रूप से गुमनाम",
    ],
    translationValues: ["✓ पेज में निर्मित", "Google Translate के माध्यम से"],
  },
  fr: {
    question: "En quoi Agora diffère-t-il de Pol.is ?",
    answer:
      "Agora est conçu pour la prise de décision collective, de la recherche de consensus à l’identification de priorités communes. Agora s’inspire de Pol.is sans être un fork de l’application. La Cartographie utilise [Red Dwarf](https://github.com/polis-community/red-dwarf), une bibliothèque Python open source, pour cartographier les opinions et faire ressortir les points d’accord. La Priorisation permet ensuite aux participants de comparer les propositions pour déterminer par quoi commencer. Le tableau compare Agora à la version standard de Pol.is ; les fonctionnalités peuvent varier selon les déploiements ou les forks.",
    featureLabel: "Fonctionnalité",
    features: {
      openSource: "Open source",
      opinionMapping: "Cartographie des opinions et recherche de consensus",
      llmLabels: "Noms des groupes d’opinion attribués par un LLM",
      wikiSurvey: "Vue une proposition à la fois (wiki-survey)",
      listView: "Vue en liste, de type forum",
      prioritization:
        "Priorisation : classer les propositions après le consensus",
      clusterCount: "Choix du nombre de groupes d’opinion par le facilitateur",
      clusterHistory: "Suivi des groupes d’opinion dans le temps",
      login: "Connexion des participants",
      projectPage: "Page de projet personnalisée",
      translation: "Traduction multilingue",
      community: "Explorer les projets publics",
    },
    loginValues: [
      "✓ Anonyme et/ou vérifiée (e-mail, téléphone ou preuve à divulgation nulle de connaissance)",
      "Anonyme par défaut",
    ],
    translationValues: ["✓ Intégrée à la page", "Via Google Translate"],
  },
  es: {
    question: "¿En qué se diferencia Agora de Pol.is?",
    answer:
      "Agora está diseñado para la toma colectiva de decisiones, desde la búsqueda de consenso hasta la identificación de prioridades compartidas. Se inspira en Pol.is, pero no es una versión derivada de su aplicación. Mapeo utiliza [Red Dwarf](https://github.com/polis-community/red-dwarf), una biblioteca de Python de código abierto, para mapear opiniones y detectar puntos en común. Después, Priorización permite a los participantes comparar propuestas para decidir por dónde empezar. La tabla compara Agora con la versión estándar de Pol.is; las funciones pueden variar en otras instalaciones o forks.",
    featureLabel: "Función",
    features: {
      openSource: "Código abierto",
      opinionMapping: "Mapeo de opiniones y construcción de consenso",
      llmLabels: "Etiquetado de grupos de opinión mediante LLM",
      wikiSurvey: "Vista de una afirmación a la vez (wiki-survey)",
      listView: "Vista de lista, estilo foro",
      prioritization: "Priorización: ordenar propuestas tras el consenso",
      clusterCount: "El facilitador elige el número de grupos de opinión",
      clusterHistory: "Seguimiento de los grupos de opinión en el tiempo",
      login: "Acceso de participantes",
      projectPage: "Página de proyecto personalizada",
      translation: "Traducción multilingüe",
      community: "Explorar proyectos públicos",
    },
    loginValues: [
      "✓ Anónimo y/o verificado (correo, teléfono o prueba de conocimiento cero)",
      "Anónimo por defecto",
    ],
    translationValues: [
      "✓ Integrada en la página",
      "Mediante Google Translate",
    ],
  },
  ar: {
    question: "كيف تختلف أغورا عن Pol.is؟",
    answer:
      "صُمّمت أغورا لاتخاذ القرارات الجماعية، من التوصّل إلى توافق إلى تحديد الأولويات المشتركة. وهي مستوحاة من Pol.is، لكنها ليست نسخة متفرّعة من التطبيق. يستخدم نشاط رسم خريطة الآراء مكتبة [Red Dwarf](https://github.com/polis-community/red-dwarf) مفتوحة المصدر والمكتوبة بلغة Python لرسم خريطة الآراء وإبراز نقاط الاتفاق. ويتيح نشاط تحديد الأولويات للمشاركين بعد ذلك مقارنة المقترحات وتحديد ما ينبغي التركيز عليه أولًا. يقارن الجدول أغورا بالإصدار القياسي من Pol.is؛ وقد تختلف الميزات في النسخ الأخرى المثبّتة أو المتفرّعة منه.",
    featureLabel: "الميزة",
    features: {
      openSource: "مفتوحة المصدر",
      opinionMapping: "رسم خريطة الآراء وبناء التوافق",
      llmLabels: "تسمية مجموعات الرأي بنموذج لغوي كبير",
      wikiSurvey: "عرض عبارة واحدة في كل مرة (wiki-survey)",
      listView: "عرض قائمة على نمط المنتديات",
      prioritization: "تحديد الأولويات: ترتيب المقترحات بعد التوصّل إلى توافق",
      clusterCount: "يختار الميسّر عدد مجموعات الرأي",
      clusterHistory: "تتبع مجموعات الرأي بمرور الوقت",
      login: "تسجيل دخول المشاركين",
      projectPage: "صفحة مشروع بهوية مخصصة",
      translation: "ترجمة متعددة اللغات",
      community: "استكشاف المشاريع العامة",
    },
    loginValues: [
      "✓ مجهول و/أو موثّق (بريد إلكتروني أو هاتف أو برهان معرفة صفرية)",
      "مجهول افتراضيًا",
    ],
    translationValues: ["✓ مدمجة في الصفحة", "عبر Google Translate"],
  },
  fa: {
    question: "آگورا چه تفاوتی با Pol.is دارد؟",
    answer:
      "آگورا برای تصمیم‌گیری جمعی طراحی شده است، از رسیدن به اجماع تا شناسایی اولویت‌های مشترک. آگورا از Pol.is الهام گرفته، اما نسخه‌ای منشعب از آن نیست. در «نقشه‌برداری» از [Red Dwarf](https://github.com/polis-community/red-dwarf)، یک کتابخانهٔ متن‌باز پایتون، برای ترسیم نقشهٔ دیدگاه‌ها و یافتن زمینهٔ مشترک استفاده می‌شود. سپس در «اولویت‌بندی» شرکت‌کنندگان می‌توانند پیشنهادها را مقایسه کنند و مشخص کنند ابتدا روی چه چیزی تمرکز کنند. این جدول آگورا را با نسخهٔ استاندارد Pol.is مقایسه می‌کند؛ امکانات در پیاده‌سازی‌ها یا نسخه‌های منشعب دیگر ممکن است متفاوت باشند.",
    featureLabel: "قابلیت",
    features: {
      openSource: "متن‌باز",
      opinionMapping: "ترسیم نقشهٔ دیدگاه‌ها و رسیدن به اجماع",
      llmLabels: "نام‌گذاری گروه‌های دیدگاهی با مدل زبانی بزرگ",
      wikiSurvey: "نمایش یک گزاره در هر مرحله (wiki-survey)",
      listView: "نمایش فهرستی به سبک انجمن",
      prioritization: "اولویت‌بندی: رتبه‌بندی پیشنهادها پس از اجماع",
      clusterCount: "انتخاب تعداد گروه‌های دیدگاهی توسط تسهیل‌گر",
      clusterHistory: "پیگیری گروه‌های دیدگاهی در طول زمان",
      login: "ورود شرکت‌کنندگان",
      projectPage: "صفحهٔ پروژه با هویت بصری اختصاصی",
      translation: "ترجمهٔ چندزبانه",
      community: "کاوش در پروژه‌های عمومی",
    },
    loginValues: [
      "✓ ناشناس و/یا تأییدشده (ایمیل، تلفن یا برهان دانش صفر)",
      "ناشناس به‌صورت پیش‌فرض",
    ],
    translationValues: ["✓ داخلی، در همان صفحه", "از طریق Google Translate"],
  },
  he: {
    question: "במה Agora שונה מ־Pol.is?",
    answer:
      "Agora נועדה לקבלת החלטות משותפת, מגיבוש הסכמה ועד לזיהוי סדרי עדיפויות משותפים. היא שואבת השראה מ־Pol.is, אך אינה גרסה נגזרת של האפליקציה. בפעילות מיפוי, Agora נעזרת ב־[Red Dwarf](https://github.com/polis-community/red-dwarf), ספריית Python בקוד פתוח, כדי למפות דעות ולחשוף נקודות הסכמה. לאחר מכן, בפעילות תעדוף, המשתתפים יכולים להשוות בין הצעות ולהבין במה כדאי להתמקד תחילה. הטבלה משווה את Agora לגרסה הרגילה של Pol.is. התכונות עשויות להשתנות בהתקנות אחרות או בגרסאות נגזרות.",
    featureLabel: "תכונה",
    features: {
      openSource: "קוד פתוח",
      opinionMapping: "מיפוי דעות ובניית קונצנזוס",
      llmLabels: "מתן שמות לקבוצות דעה באמצעות מודל שפה גדול",
      wikiSurvey: "הצגת היגד אחד בכל פעם (wiki-survey)",
      listView: "תצוגת רשימה בסגנון פורום",
      prioritization: "תעדוף: דירוג הצעות לאחר קונצנזוס",
      clusterCount: "המנחה בוחר את מספר קבוצות הדעה",
      clusterHistory: "מעקב אחר קבוצות דעה לאורך זמן",
      login: "כניסת משתתפים",
      projectPage: "עמוד פרויקט ממותג",
      translation: "תרגום רב-לשוני",
      community: "עיון בפרויקטים ציבוריים",
    },
    loginValues: [
      "✓ אנונימית ו/או מאומתת (דוא״ל, טלפון או הוכחת אפס ידע)",
      "אנונימית כברירת מחדל",
    ],
    translationValues: ["✓ מובנה בתוך העמוד", "באמצעות Google Translate"],
  },
  ja: {
    question: "AgoraとPol.isはどう違いますか？",
    answer:
      "Agoraは、合意形成から共通の優先事項の特定まで、集団での意思決定を支援するために設計されています。Pol.isから着想を得ていますが、アプリそのものをフォークしたものではありません。マッピングでは、オープンソースのPythonライブラリ[Red Dwarf](https://github.com/polis-community/red-dwarf)を使って意見をマップにまとめ、共通点を明らかにします。続く優先順位付けでは、参加者が提案を比較し、何から取り組むべきかを見極めます。表はAgoraと標準的なPol.isを比較したもので、他の導入環境や派生版では機能が異なる場合があります。",
    featureLabel: "機能",
    features: {
      openSource: "オープンソース",
      opinionMapping: "意見マッピングと合意形成",
      llmLabels: "LLMによる意見グループの命名",
      wikiSurvey: "意見を1つずつ表示（wiki-survey）",
      listView: "フォーラム形式の一覧表示",
      prioritization: "優先順位付け：合意後に提案を順位付け",
      clusterCount: "ファシリテーターが意見グループ数を選択",
      clusterHistory: "意見グループの変化を時系列で追跡",
      login: "参加者のログイン",
      projectPage: "ブランドに合わせたプロジェクトページ",
      translation: "多言語翻訳",
      community: "公開プロジェクトを探す",
    },
    loginValues: [
      "✓ 匿名および／または認証済み（メール、電話、ゼロ知識証明）",
      "デフォルトは匿名",
    ],
    translationValues: ["✓ ページ内に組み込み", "Google Translate経由"],
  },
  "zh-hans": {
    question: "Agora 与 Pol.is 有何不同？",
    answer:
      "Agora 专为集体决策而设计，帮助大家找到共识、确定共同的优先事项。Agora 受到 Pol.is 的启发，但并非其分支版本。在“观点映射”活动中，Agora 使用开源 Python 库 [Red Dwarf](https://github.com/polis-community/red-dwarf) 绘制观点图谱，找出共同点。接下来，参与者可以在“优先排序”活动中比较提案，决定先做什么。下表比较了 Agora 和标准版 Pol.is 的功能。其他部署版本或分支版本的功能可能有所不同。",
    featureLabel: "功能",
    features: {
      openSource: "开源",
      opinionMapping: "绘制观点图谱，凝聚共识",
      llmLabels: "使用大语言模型为观点群体命名",
      wikiSurvey: "每次显示一条陈述（wiki-survey）",
      listView: "论坛式列表视图",
      prioritization: "优先排序：达成共识后为提案排序",
      clusterCount: "引导者选择观点群体的数量",
      clusterHistory: "跟踪观点群体随时间的变化",
      login: "参与者登录",
      projectPage: "自定义品牌项目页面",
      translation: "多语言翻译",
      community: "探索公开项目",
    },
    loginValues: ["✓ 匿名和／或已验证（邮箱、电话或零知识证明）", "默认匿名"],
    translationValues: ["✓ 页面内置", "通过 Google 翻译"],
  },
  "zh-hant": {
    question: "Agora 與 Pol.is 有何不同？",
    answer:
      "Agora 專為集體決策而設計，協助大家凝聚共識、排定共同的優先順序。Agora 受到 Pol.is 的啟發，但並非其分支版本。在「觀點映射」活動中，Agora 使用開放原始碼的 Python 函式庫 [Red Dwarf](https://github.com/polis-community/red-dwarf) 繪製意見地圖，找出共同點。接著，參與者可以在「優先排序」活動中比較提案，決定哪些事該先做。下表比較 Agora 和標準版 Pol.is 的功能。其他部署版本或分支版本的功能可能有所不同。",
    featureLabel: "功能",
    features: {
      openSource: "開源",
      opinionMapping: "繪製意見地圖，凝聚共識",
      llmLabels: "使用大型語言模型為意見群組命名",
      wikiSurvey: "每次顯示一則陳述（wiki-survey）",
      listView: "論壇式清單檢視",
      prioritization: "優先排序：達成共識後為提案排序",
      clusterCount: "由引導者選擇意見群組的數量",
      clusterHistory: "追蹤意見群組隨時間的變化",
      login: "參與者登入",
      projectPage: "自訂品牌專案頁面",
      translation: "多語言翻譯",
      community: "探索公開專案",
    },
    loginValues: [
      "✓ 匿名和／或已驗證（電子郵件、電話或零知識證明）",
      "預設匿名",
    ],
    translationValues: ["✓ 頁面內建", "透過 Google 翻譯"],
  },
  ky: {
    question: "Agora Pol.isтен эмнеси менен айырмаланат?",
    answer:
      "Agora жамаатка консенсус табуудан тартып жалпы артыкчылыктарды аныктоого чейин чогуу чечим кабыл алууга жардам берет. Аны түзүүгө Pol.is түрткү болгон, бирок Agora ал тиркеменин өзгөртүлгөн нускасы эмес. «Картага түшүрүү» иш-чарасында пикирлерди картага түшүрүп, орток пикирлерди табуу үчүн Python тилиндеги ачык булактуу [Red Dwarf](https://github.com/polis-community/red-dwarf) китепканасы колдонулат. Андан соң «Артыкчылыктарды аныктоо» иш-чарасында катышуучулар сунуштарды салыштырып, биринчи эмнеге көңүл буруу керектигин аныктай алышат. Таблицада Agora менен Pol.isтин стандарттуу версиясы салыштырылат. Башка орнотууларда же өзгөртүлгөн версияларда мүмкүнчүлүктөр айырмаланышы мүмкүн.",
    featureLabel: "Мүмкүнчүлүк",
    features: {
      openSource: "Ачык булактуу",
      opinionMapping: "Пикирлерди картага түшүрүү жана консенсус түзүү",
      llmLabels: "LLM аркылуу пикир топторуна ат коюу",
      wikiSurvey: "Бир учурда бир пикир көрсөтүү (wiki-survey)",
      listView: "Форум сыяктуу тизме көрүнүшү",
      prioritization:
        "Артыкчылыктарды аныктоо: консенсуска жеткенден кийин сунуштарды иреттөө",
      clusterCount: "Фасилитатор пикир топторунун санын тандайт",
      clusterHistory: "Пикир топторун убакыт боюнча көзөмөлдөө",
      login: "Катышуучулардын кирүүсү",
      projectPage: "Брендге ылайыкташтырылган долбоор барагы",
      translation: "Көп тилдүү котормо",
      community: "Жалпыга ачык долбоорлор менен таанышуу",
    },
    loginValues: [
      "✓ Анонимдүү жана/же текшерилген (электрондук почта, телефон же нөлдүк билим далили)",
      "Демейкиде анонимдүү",
    ],
    translationValues: [
      "✓ Барактын ичинде орнотулган",
      "Google Translate аркылуу",
    ],
  },
  ru: {
    question: "Чем Agora отличается от Pol.is?",
    answer:
      "Agora создана для коллективного принятия решений — от поиска консенсуса до определения общих приоритетов. На создание Agora нас вдохновил проект Pol.is, но Agora не является форком этого приложения. Для картирования используется [Red Dwarf](https://github.com/polis-community/red-dwarf) — библиотека Python с открытым исходным кодом, которая помогает построить карту мнений и найти точки соприкосновения. Затем при приоритизации участники могут сравнить предложения и определить, чему стоит уделить внимание в первую очередь. В таблице Agora сравнивается со стандартной версией Pol.is. В других установках или форках возможности могут отличаться.",
    featureLabel: "Возможность",
    features: {
      openSource: "Открытый исходный код",
      opinionMapping: "Картирование мнений и поиск консенсуса",
      llmLabels: "Названия групп мнений с помощью LLM",
      wikiSurvey: "Просмотр по одному высказыванию (wiki-survey)",
      listView: "Просмотр списка в стиле форума",
      prioritization:
        "Приоритизация: ранжирование предложений после консенсуса",
      clusterCount: "Фасилитатор выбирает число групп мнений",
      clusterHistory: "Отслеживание групп мнений во времени",
      login: "Вход участников",
      projectPage: "Брендированная страница проекта",
      translation: "Многоязычный перевод",
      community: "Просмотр публичных проектов",
    },
    loginValues: [
      "✓ Анонимный и/или подтверждённый (почта, телефон или доказательство с нулевым разглашением)",
      "Анонимный по умолчанию",
    ],
    translationValues: ["✓ Встроен в страницу", "Через Google Translate"],
  },
};

export function getComparisonFaq(locale: Locale): FaqItem {
  const copy = comparisonCopyByLocale[locale];
  const features = copy.features;

  return {
    question: copy.question,
    answer: copy.answer,
    comparison: {
      firstColumnLabel: copy.featureLabel,
      columns: ["Agora", "Pol.is"],
      rows: [
        {
          feature: features.openSource,
          values: ["✓ AGPL-3.0 / GPL-3.0", "✓ AGPL-3.0"],
        },
        { feature: features.opinionMapping, values: ["✓", "✓"] },
        { feature: features.llmLabels, values: ["✓", "–"] },
        { feature: features.wikiSurvey, values: ["✓", "✓"] },
        { feature: features.listView, values: ["✓", "–"] },
        { feature: features.prioritization, values: ["✓", "–"] },
        { feature: features.clusterCount, values: ["✓", "–"] },
        { feature: features.clusterHistory, values: ["✓", "–"] },
        { feature: features.login, values: copy.loginValues },
        { feature: features.projectPage, values: ["✓", "–"] },
        { feature: features.translation, values: copy.translationValues },
        { feature: features.community, values: ["✓", "–"] },
      ],
    },
  };
}
