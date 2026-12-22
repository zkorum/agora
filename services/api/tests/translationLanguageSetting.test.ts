import { expect, it } from "vitest";
import {
    getProjectTranslationTargetLanguagePolicy,
    isConfiguredTranslationTargetLanguage,
    shouldTranslateContent,
} from "../src/service/translationLanguageSetting.js";

it("keeps manual project localizations available without scheduling machine translations", () => {
    const policy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled: false,
            defaultLanguageCode: "en",
            targetLanguageCodes: ["fr"],
        },
    });
    expect(policy.effectiveTargetLanguageCodes).toEqual([]);
    expect(
        isConfiguredTranslationTargetLanguage({
            policy,
            targetLanguageCode: "fr",
        }),
    ).toBe(true);
});

it("deduplicates automatic targets and skips the source language", () => {
    const policy = getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled: true,
            defaultLanguageCode: "en",
            targetLanguageCodes: ["en", "fr"],
        },
    });
    expect(policy.effectiveTargetLanguageCodes).toEqual(["en", "fr"]);
    const source = {
        sourceLanguageCode: "fr",
        sourceRawLanguageCode: "fr",
    } as const;
    expect(
        shouldTranslateContent({ ...source, targetLanguageCode: "fr" }),
    ).toBe(false);
    expect(
        shouldTranslateContent({ ...source, targetLanguageCode: "en" }),
    ).toBe(true);
});
