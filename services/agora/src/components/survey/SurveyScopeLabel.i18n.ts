import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export const surveyScopeTranslations = {
  ar: { project: "استبيان المشروع", activity: "استبيان هذا النشاط" },
  de: { project: "Projektumfrage", activity: "Umfrage dieser Aktivität" },
  en: { project: "Project survey", activity: "This activity’s survey" },
  es: {
    project: "Encuesta del proyecto",
    activity: "Encuesta de esta actividad",
  },
  fa: { project: "پرسش‌نامهٔ پروژه", activity: "نظرسنجی این فعالیت" },
  fr: {
    project: "Questionnaire du projet",
    activity: "Questionnaire de cette activité",
  },
  he: { project: "שאלון הפרויקט", activity: "הסקר של פעילות זו" },
  hi: { project: "परियोजना का सर्वेक्षण", activity: "इस गतिविधि का सर्वेक्षण" },
  ja: { project: "プロジェクトのアンケート", activity: "この活動のアンケート" },
  ky: {
    project: "Долбоордун сурамжылоосу",
    activity: "Бул иш-аракеттин сурамжылоосу",
  },
  ru: { project: "Опрос проекта", activity: "Опрос этой активности" },
  "zh-Hans": { project: "项目问卷", activity: "本活动的问卷" },
  "zh-Hant": { project: "專案問卷", activity: "本活動的問卷" },
} satisfies Record<
  SupportedDisplayLanguageCodes,
  { project: string; activity: string }
>;
