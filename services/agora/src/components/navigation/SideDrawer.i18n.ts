import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface SideDrawerTranslations {
  home: string;
  dings: string;
  profile: string;
  settings: string;
}

export const sideDrawerTranslations: Record<
  SupportedDisplayLanguageCodes,
  SideDrawerTranslations
> = {
  en: {
    home: "Home",
    dings: "Dings",
    profile: "Profile",
    settings: "Settings",
  },
  de: {
    home: "Startseite",
    dings: "Dings",
    profile: "Profil",
    settings: "Einstellungen",
  },
  hi: {
    home: "मुखपृष्ठ",
    dings: "Dings",
    profile: "प्रोफ़ाइल",
    settings: "सेटिंग्स",
  },
  ar: {
    home: "الرئيسية",
    dings: "التنبيهات",
    profile: "الملف الشخصي",
    settings: "الإعدادات",
  },
  es: {
    home: "Inicio",
    dings: "Dings",
    profile: "Perfil",
    settings: "Configuración",
  },
  fa: {
    home: "خانه",
    dings: "Dings",
    profile: "پروفایل",
    settings: "تنظیمات",
  },
  fr: {
    home: "Accueil",
    dings: "Dings",
    profile: "Profil",
    settings: "Paramètres",
  },
  "zh-Hans": {
    home: "首页",
    dings: "Dings",
    profile: "个人资料",
    settings: "设置",
  },
  "zh-Hant": {
    home: "首頁",
    dings: "Dings",
    profile: "個人資料",
    settings: "設定",
  },
  he: {
    home: "דף הבית",
    dings: "Dings",
    profile: "פרופיל",
    settings: "הגדרות",
  },
  ja: {
    home: "ホーム",
    dings: "Dings",
    profile: "プロフィール",
    settings: "設定",
  },
  ky: {
    home: "Башкы бет",
    dings: "Dings",
    profile: "Профиль",
    settings: "Жөндөөлөр",
  },
  ru: {
    home: "Главная",
    dings: "Dings",
    profile: "Профиль",
    settings: "Настройки",
  },
};
