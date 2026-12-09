/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import type { SupportedDisplayLanguageCodes } from "./languages.js";
import { MAX_LENGTH_CONVERSATION_TITLE } from "./shared.js";

// These are persisted draft titles, shared by API and mock, not display labels.
const copyTitles = {
    en: ["Untitled activity", "{title} (Copy)"],
    ar: ["نشاط بلا عنوان", "{title} (نسخة)"],
    de: ["Unbenannte Aktivität", "{title} (Kopie)"],
    es: ["Actividad sin título", "{title} (copia)"],
    fa: ["فعالیت بدون عنوان", "{title} (رونوشت)"],
    fr: ["Activité sans titre", "{title} (copie)"],
    he: ["פעילות ללא כותרת", "{title} (עותק)"],
    hi: ["बिना नाम की गतिविधि", "{title} (प्रतिलिपि)"],
    ja: ["無題のアクティビティ", "{title}（コピー）"],
    ky: ["Аталышы жок иш-аракет", "{title} (көчүрмө)"],
    ru: ["Активность без названия", "{title} (копия)"],
    "zh-Hans": ["未命名活动", "{title}（副本）"],
    "zh-Hant": ["未命名活動", "{title}（副本）"],
} satisfies Record<SupportedDisplayLanguageCodes, [string, string]>;

export function duplicateConversationTitle({
    title,
    displayLanguage,
}: {
    title: string | undefined;
    displayLanguage: SupportedDisplayLanguageCodes;
}): string {
    const [untitled, pattern] = copyTitles[displayLanguage];
    let base = title?.trim() || untitled;
    const budget =
        MAX_LENGTH_CONVERSATION_TITLE - pattern.replace("{title}", "").length;
    if (base.length > budget) {
        const segments = new Intl.Segmenter(displayLanguage, {
            granularity: "grapheme",
        });
        let end = 0;
        for (const { segment } of segments.segment(base)) {
            if (end + segment.length > budget) break;
            end += segment.length;
        }
        base = base.slice(0, end).trimEnd() || untitled;
    }
    return pattern.replace("{title}", () => base);
}
