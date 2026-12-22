/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import type { v3 } from "@google-cloud/translate";

type TranslationServiceClient = v3.TranslationServiceClient;

export interface DetectedLanguageResult {
    languageCode: string;
    confidence: number;
}

const LANGUAGE_NAME_TO_COMPARISON_CODE: ReadonlyMap<string, string> = new Map([
    ["arabic", "ar"],
    ["english", "en"],
    ["french", "fr"],
    ["german", "de"],
    ["hebrew", "he"],
    ["hindi", "hi"],
    ["japanese", "ja"],
    ["kyrgyz", "ky"],
    ["persian", "fa"],
    ["russian", "ru"],
    ["spanish", "es"],
    ["chinese", "zh-CN"],
]);

function canonicalizeLanguageCode({
    languageCode,
}: {
    languageCode: string;
}): string | undefined {
    const trimmedLanguageCode = languageCode.trim().replaceAll("_", "-");
    if (trimmedLanguageCode.length === 0) {
        return undefined;
    }

    try {
        return Intl.getCanonicalLocales(trimmedLanguageCode)[0];
    } catch {
        if (/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(trimmedLanguageCode)) {
            return trimmedLanguageCode;
        }
        return undefined;
    }
}

function normalizeSourceLanguageCodeForGoogle({
    sourceLanguageCode,
}: {
    sourceLanguageCode: string;
}): string {
    const canonicalLanguageCode = canonicalizeLanguageCode({
        languageCode: sourceLanguageCode,
    });
    const normalizedLanguageCode = canonicalLanguageCode ?? sourceLanguageCode;

    if (
        normalizedLanguageCode === "zh-Hans" ||
        normalizedLanguageCode === "zh-CN"
    ) {
        return "zh-CN";
    }

    if (
        normalizedLanguageCode === "zh-Hant" ||
        normalizedLanguageCode === "zh-TW"
    ) {
        return "zh-TW";
    }

    if (
        normalizedLanguageCode === "zh" ||
        normalizedLanguageCode.startsWith("zh-")
    ) {
        // A detector can supply an invalid locale. Only interpret recognized
        // script/region subtags, and keep an explicit script ahead of the region.
        const [, scriptOrRegion] = normalizedLanguageCode.split("-");
        return scriptOrRegion === "Hant" ||
            scriptOrRegion === "TW" ||
            scriptOrRegion === "HK" ||
            scriptOrRegion === "MO"
            ? "zh-TW"
            : "zh-CN";
    }

    return normalizedLanguageCode;
}

export function getLanguageComparisonKey({
    languageCode,
}: {
    languageCode: string;
}): string {
    const languageNameCode = LANGUAGE_NAME_TO_COMPARISON_CODE.get(
        languageCode.trim().toLowerCase(),
    );
    if (languageNameCode !== undefined) {
        return languageNameCode;
    }

    const normalizedLanguageCode = normalizeSourceLanguageCodeForGoogle({
        sourceLanguageCode: languageCode,
    });
    if (
        normalizedLanguageCode === "zh-CN" ||
        normalizedLanguageCode === "zh-TW"
    ) {
        return normalizedLanguageCode;
    }

    return normalizedLanguageCode.split("-")[0] ?? normalizedLanguageCode;
}

export function shouldSkipTranslation({
    sourceLanguageCode,
    targetLanguageCode,
}: {
    sourceLanguageCode: string | undefined;
    targetLanguageCode: string;
}): boolean {
    if (sourceLanguageCode === undefined) {
        return false;
    }

    return (
        getLanguageComparisonKey({ languageCode: sourceLanguageCode }) ===
        getLanguageComparisonKey({ languageCode: targetLanguageCode })
    );
}

export function translationSourceMatchesCurrentSource({
    translationSourceLanguageCode,
    currentSourceLanguageCode,
}: {
    translationSourceLanguageCode: string | null;
    currentSourceLanguageCode: string | null;
}): boolean {
    if (currentSourceLanguageCode === null) {
        return translationSourceLanguageCode === null;
    }
    if (translationSourceLanguageCode === null) {
        return false;
    }

    return (
        getLanguageComparisonKey({
            languageCode: translationSourceLanguageCode,
        }) ===
        getLanguageComparisonKey({ languageCode: currentSourceLanguageCode })
    );
}

export async function detectLanguage({
    client,
    text,
    projectId,
    location,
}: {
    client: TranslationServiceClient;
    text: string;
    projectId: string;
    location: string;
}): Promise<DetectedLanguageResult | undefined> {
    if (text.trim().length === 0) {
        return undefined;
    }

    const [response] = await client.detectLanguage({
        parent: `projects/${projectId}/locations/${location}`,
        content: text,
        mimeType: "text/plain",
    });

    const detectedLanguage = response.languages?.[0];
    if (detectedLanguage?.languageCode == null) {
        return undefined;
    }

    const canonicalLanguageCode = canonicalizeLanguageCode({
        languageCode: detectedLanguage.languageCode,
    });
    if (canonicalLanguageCode === undefined) {
        return undefined;
    }

    return {
        languageCode: canonicalLanguageCode,
        confidence: detectedLanguage.confidence ?? 0,
    };
}
