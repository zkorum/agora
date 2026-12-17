import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

// These are saved once, like the names entered in the project creation dialog.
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
