import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface FooterBarTranslations {
  home: string;
  dings: string;
  footerNavigation: string;
  navigateTo: string;
}

export const footerBarTranslations: Record<
  SupportedDisplayLanguageCodes,
  FooterBarTranslations
> = {
  en: {
    home: "Home",
    dings: "Dings",
    footerNavigation: "Footer navigation",
    navigateTo: "Navigate to {destination}",
  },
  de: {
    home: "Startseite",
    dings: "Dings",
    footerNavigation: "Fußzeilennavigation",
    navigateTo: "Zu {destination} navigieren",
  },
  hi: {
    home: "मुखपृष्ठ",
    dings: "Dings",
    footerNavigation: "फ़ुटर नेविगेशन",
    navigateTo: "{destination} पर जाएँ",
  },
  ar: {
    home: "الرئيسية",
    dings: "التنبيهات",
    footerNavigation: "التنقل في تذييل الصفحة",
    navigateTo: "الانتقال إلى {destination}",
  },
  es: {
    home: "Inicio",
    dings: "Dings",
    footerNavigation: "Navegación del pie de página",
    navigateTo: "Ir a {destination}",
  },
  fa: {
    home: "خانه",
    dings: "Dings",
    footerNavigation: "پیمایش پاورقی",
    navigateTo: "رفتن به {destination}",
  },
  fr: {
    home: "Accueil",
    dings: "Dings",
    footerNavigation: "Navigation du pied de page",
    navigateTo: "Accéder à {destination}",
  },
  "zh-Hans": {
    home: "首页",
    dings: "Dings",
    footerNavigation: "页脚导航",
    navigateTo: "前往{destination}",
  },
  "zh-Hant": {
    home: "首頁",
    dings: "Dings",
    footerNavigation: "頁尾導覽",
    navigateTo: "前往{destination}",
  },
  he: {
    home: "דף הבית",
    dings: "Dings",
    footerNavigation: "ניווט בתחתית הדף",
    navigateTo: "מעבר אל {destination}",
  },
  ja: {
    home: "ホーム",
    dings: "Dings",
    footerNavigation: "フッターナビゲーション",
    navigateTo: "{destination}に移動",
  },
  ky: {
    home: "Башкы бет",
    dings: "Dings",
    footerNavigation: "Төмөнкү навигация",
    navigateTo: "{destination} бөлүмүнө өтүү",
  },
  ru: {
    home: "Главная",
    dings: "Dings",
    footerNavigation: "Навигация в нижней части страницы",
    navigateTo: "Перейти к разделу «{destination}»",
  },
};
