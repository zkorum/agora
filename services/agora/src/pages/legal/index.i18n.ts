import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

interface LegalTranslations {
  title: string;
  retention: string;
  providers: string;
  rights: string;
  publisher: string;
  capital: string;
}

export const legalTranslations = {
  en: {
    title: "Legal and privacy",
    retention: "Data retention and deletion",
    providers: "Service providers",
    rights: "Your data protection rights",
    publisher: "Publisher and host",
    capital: "Share capital",
  },
  fr: {
    title: "Informations légales et confidentialité",
    retention: "Conservation et suppression des données",
    providers: "Prestataires de services",
    rights: "Vos droits sur vos données",
    publisher: "Éditeur et hébergeur",
    capital: "Capital social",
  },
  de: {
    title: "Rechtliches und Datenschutz",
    retention: "Speicherung und Löschung von Daten",
    providers: "Dienstleister",
    rights: "Ihre Datenschutzrechte",
    publisher: "Herausgeber und Hosting-Anbieter",
    capital: "Stammkapital",
  },
  es: {
    title: "Información legal y privacidad",
    retention: "Conservación y eliminación de datos",
    providers: "Proveedores de servicios",
    rights: "Sus derechos en materia de protección de datos",
    publisher: "Editor y proveedor de alojamiento",
    capital: "Capital social",
  },
  ar: {
    title: "المعلومات القانونية والخصوصية",
    retention: "الاحتفاظ بالبيانات وحذفها",
    providers: "مقدمو الخدمات",
    rights: "حقوقك في حماية البيانات",
    publisher: "الناشر ومقدم خدمة الاستضافة",
    capital: "رأس المال",
  },
  fa: {
    title: "اطلاعات حقوقی و حریم خصوصی",
    retention: "نگهداری و حذف داده‌ها",
    providers: "ارائه‌دهندگان خدمات",
    rights: "حقوق شما در زمینهٔ حفاظت از داده‌ها",
    publisher: "ناشر و میزبان",
    capital: "سرمایهٔ شرکت",
  },
  he: {
    title: "מידע משפטי ופרטיות",
    retention: "שמירת נתונים ומחיקתם",
    providers: "ספקי שירותים",
    rights: "זכויותיכם בנוגע להגנה על נתונים",
    publisher: "מפעיל האתר וספק האחסון",
    capital: "הון המניות",
  },
  hi: {
    title: "कानूनी जानकारी और गोपनीयता",
    retention: "डेटा रखना और हटाना",
    providers: "सेवा प्रदाता",
    rights: "डेटा सुरक्षा से जुड़े आपके अधिकार",
    publisher: "प्रकाशक और होस्ट",
    capital: "शेयर पूँजी",
  },
  ja: {
    title: "法的情報とプライバシー",
    retention: "データの保持と削除",
    providers: "サービス提供事業者",
    rights: "データ保護に関する権利",
    publisher: "運営会社およびホスティング事業者",
    capital: "資本金",
  },
  ky: {
    title: "Укуктук маалымат жана купуялык",
    retention: "Маалыматтарды сактоо жана өчүрүү",
    providers: "Кызмат көрсөтүүчүлөр",
    rights: "Маалыматтарды коргоо боюнча укуктарыңыз",
    publisher: "Жарыялоочу жана хостинг провайдери",
    capital: "Уставдык капитал",
  },
  ru: {
    title: "Правовая информация и конфиденциальность",
    retention: "Хранение и удаление данных",
    providers: "Поставщики услуг",
    rights: "Ваши права в области защиты данных",
    publisher: "Издатель и хостинг-провайдер",
    capital: "Уставный капитал",
  },
  "zh-Hans": {
    title: "法律信息与隐私",
    retention: "数据保留与删除",
    providers: "服务提供商",
    rights: "您的数据保护权利",
    publisher: "发布方与托管服务提供商",
    capital: "注册资本",
  },
  "zh-Hant": {
    title: "法律資訊與隱私",
    retention: "資料保留與刪除",
    providers: "服務供應商",
    rights: "您的資料保護權利",
    publisher: "發布者與主機代管服務供應商",
    capital: "股本",
  },
} satisfies Record<SupportedDisplayLanguageCodes, LegalTranslations>;
