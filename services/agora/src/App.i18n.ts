import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface AppTranslations {
  plannedMaintenance: string;
  connectionLost: string;
  reconnecting: string;
  connected: string;
}

export const appTranslations: Record<
  SupportedDisplayLanguageCodes,
  AppTranslations
> = {
  en: {
    plannedMaintenance: "We’re updating Agora. Some features are temporarily unavailable.",
    connectionLost: "Connection lost",
    reconnecting: "Reconnecting...",
    connected: "Connected",
  },
  de: {
    plannedMaintenance: "Agora wird aktualisiert. Einige Funktionen sind vorübergehend nicht verfügbar.",
    connectionLost: "Verbindung verloren",
    reconnecting: "Verbinde mich neu...",
    connected: "Verbunden",
  },
  hi: {
    plannedMaintenance: "हम Agora को अपडेट कर रहे हैं। कुछ सुविधाएँ फ़िलहाल उपलब्ध नहीं हैं।",
    connectionLost: "जुड़ाव खो गया",
    reconnecting: "पुनः जुड़ रहा है...",
    connected: "जुड़ गया",
  },
  ar: {
    plannedMaintenance: "نعمل على تحديث Agora. بعض الميزات غير متاحة مؤقتًا.",
    connectionLost: "انقطع الاتصال",
    reconnecting: "جارٍ إعادة الاتصال...",
    connected: "متصل",
  },
  es: {
    plannedMaintenance: "Estamos actualizando Agora. Algunas funciones no están disponibles temporalmente.",
    connectionLost: "Conexión perdida",
    reconnecting: "Reconectando...",
    connected: "Conectado",
  },
  fa: {
    plannedMaintenance: "در حال به‌روزرسانی Agora هستیم. برخی امکانات موقتاً در دسترس نیستند.",
    connectionLost: "اتصال قطع شد",
    reconnecting: "در حال اتصال مجدد...",
    connected: "متصل",
  },
  he: {
    plannedMaintenance: "אנחנו מעדכנים את Agora. חלק מהאפשרויות אינן זמינות כרגע.",
    connectionLost: "החיבור אבד",
    reconnecting: "מתחבר מחדש...",
    connected: "מחובר",
  },
  fr: {
    plannedMaintenance: "Nous mettons Agora à jour. Certaines fonctionnalités sont temporairement indisponibles.",
    connectionLost: "Connexion perdue",
    reconnecting: "Reconnexion en cours...",
    connected: "Connecté",
  },
  "zh-Hans": {
    plannedMaintenance: "Agora 正在更新，部分功能暂时无法使用。",
    connectionLost: "连接已断开",
    reconnecting: "正在重新连接...",
    connected: "已连接",
  },
  "zh-Hant": {
    plannedMaintenance: "Agora 正在更新，部分功能暫時無法使用。",
    connectionLost: "連線已中斷",
    reconnecting: "正在重新連線...",
    connected: "已連線",
  },
  ja: {
    plannedMaintenance: "Agora を更新しています。一部の機能が一時的にご利用いただけません。",
    connectionLost: "接続が切断されました",
    reconnecting: "再接続中...",
    connected: "接続されました",
  },
  ky: {
    plannedMaintenance: "Agora жаңыртылып жатат. Айрым функциялар убактылуу жеткиликсиз.",
    connectionLost: "Байланыш үзүлдү",
    reconnecting: "Кайра туташууда...",
    connected: "Туташты",
  },
  ru: {
    plannedMaintenance: "Мы обновляем Agora. Некоторые функции временно недоступны.",
    connectionLost: "Соединение потеряно",
    reconnecting: "Переподключение...",
    connected: "Подключено",
  },
};
