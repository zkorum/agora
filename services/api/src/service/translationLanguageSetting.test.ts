import { describe, expect, it } from "vitest";
import {
    isConfiguredTranslationTargetLanguage,
    isTranslationAllowedForTarget,
    projectTranslationPolicyFromSource,
    shouldTranslateContent,
} from "./translationLanguageSetting.js";

describe("project translation targets", () => {
    it("uses the project source and selected targets independently of the contribution language", () => {
        const policy = projectTranslationPolicyFromSource({
            dynamicTranslationEnabled: true,
            sourceLanguageCode: "fr",
            targetLanguageCodes: ["ky", "ru", "en"],
        });
        expect(policy.effectiveTargetLanguageCodes).toEqual(["fr", "ky", "ru"]);
        expect(
            isTranslationAllowedForTarget({ policy, targetLanguageCode: "en" }),
        ).toBe(false);
        expect(
            isTranslationAllowedForTarget({ policy, targetLanguageCode: "ky" }),
        ).toBe(true);
        expect(
            shouldTranslateContent({
                sourceLanguageCode: "en",
                sourceRawLanguageCode: null,
                targetLanguageCode: "fr",
            }),
        ).toBe(true);
    });

    it.each([null, "it"] as const)(
        "falls back to English for project source %s and deduplicates targets",
        (sourceLanguageCode) => {
            const policy = projectTranslationPolicyFromSource({
                dynamicTranslationEnabled: true,
                sourceLanguageCode,
                targetLanguageCodes: ["fr", "en"],
            });
            expect(policy.effectiveTargetLanguageCodes).toEqual(["en", "fr"]);
        },
    );

    it("keeps configured localizations without allowing machine translations when disabled", () => {
        const policy = projectTranslationPolicyFromSource({
            dynamicTranslationEnabled: false,
            sourceLanguageCode: "en",
            targetLanguageCodes: ["fr", "es"],
        });
        expect(policy.effectiveTargetLanguageCodes).toEqual([]);
        expect(
            isConfiguredTranslationTargetLanguage({
                policy,
                targetLanguageCode: "fr",
            }),
        ).toBe(true);
        expect(
            isTranslationAllowedForTarget({ policy, targetLanguageCode: "fr" }),
        ).toBe(false);
        expect(
            isTranslationAllowedForTarget({ policy, targetLanguageCode: "en" }),
        ).toBe(false);
    });
});
