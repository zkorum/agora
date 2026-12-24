import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

export const listedActivitiesTitles = {
    en: "Listed activities",
    ar: "الأنشطة المُدرجة",
    de: "Gelistete Aktivitäten",
    es: "Actividades listadas",
    fa: "فعالیت‌های فهرست‌شده",
    fr: "Activités référencées",
    he: "פעילויות שמופיעות ברשימה",
    hi: "सूचीबद्ध गतिविधियाँ",
    ja: "一覧に掲載されたアクティビティ",
    ky: "Тизмеге киргизилген иш-чаралар",
    ru: "Активности в каталоге",
    "zh-Hans": "已列出的活动",
    "zh-Hant": "已列出的活動",
} satisfies Record<SupportedDisplayLanguageCodes, string>;

export const initialWorkspaceNames = {
    en: {
        organizationName: (username) => `${username}'s organization`,
        projectTitle: "Untitled project",
    },
    ar: {
        organizationName: (username) => `منظمة ${username}`,
        projectTitle: "مشروع بلا عنوان",
    },
    de: {
        organizationName: (username) => `Organisation von ${username}`,
        projectTitle: "Unbenanntes Projekt",
    },
    es: {
        organizationName: (username) => `Organización de ${username}`,
        projectTitle: "Proyecto sin título",
    },
    fa: {
        organizationName: (username) => `سازمان ${username}`,
        projectTitle: "پروژه بدون عنوان",
    },
    fr: {
        organizationName: (username) => `Organisation de ${username}`,
        projectTitle: "Projet sans titre",
    },
    he: {
        organizationName: (username) => `הארגון של ${username}`,
        projectTitle: "פרויקט ללא כותרת",
    },
    hi: {
        organizationName: (username) => `${username} का संगठन`,
        projectTitle: "बिना नाम की परियोजना",
    },
    ja: {
        organizationName: (username) => `${username}の組織`,
        projectTitle: "無題のプロジェクト",
    },
    ky: {
        organizationName: (username) => `${username} аттуу колдонуучунун уюму`,
        projectTitle: "Аталышы жок долбоор",
    },
    ru: {
        organizationName: (username) => `Организация ${username}`,
        projectTitle: "Проект без названия",
    },
    "zh-Hans": {
        organizationName: (username) => `${username}的组织`,
        projectTitle: "未命名项目",
    },
    "zh-Hant": {
        organizationName: (username) => `${username}的組織`,
        projectTitle: "未命名專案",
    },
} satisfies Record<
    SupportedDisplayLanguageCodes,
    { organizationName: (username: string) => string; projectTitle: string }
>;
