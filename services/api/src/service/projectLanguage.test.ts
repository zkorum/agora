import { describe, expect, it } from "vitest";
import {
    getAutoProvisionedDefaultLanguage,
    getImplicitDefaultDisplayLanguage,
} from "./projectLanguage.js";
import { resolvePreferredContentLanguage } from "./contentLanguagePreference.js";

describe("resolvePreferredContentLanguage", () => {
    it("uses the first configured language from the display fallback chain", () => {
        expect(
            resolvePreferredContentLanguage({
                displayLanguage: "ky",
                defaultContentLanguage: "en",
                configuredContentLanguages: ["ru", "en"],
            }).preferredContentLanguage,
        ).toBe("ru");
    });

    it("falls back between Chinese scripts before using English", () => {
        expect(
            resolvePreferredContentLanguage({
                displayLanguage: "zh-Hant",
                defaultContentLanguage: "en",
                configuredContentLanguages: ["zh-Hans", "en"],
            }).preferredContentLanguage,
        ).toBe("zh-Hans");

        expect(
            resolvePreferredContentLanguage({
                displayLanguage: "zh-Hans",
                defaultContentLanguage: "en",
                configuredContentLanguages: ["zh-Hant", "en"],
            }).preferredContentLanguage,
        ).toBe("zh-Hant");
    });

    it("uses the content default when no display fallback is configured", () => {
        expect(
            resolvePreferredContentLanguage({
                displayLanguage: "fr",
                defaultContentLanguage: "ky",
                configuredContentLanguages: ["ky", "ru"],
            }).preferredContentLanguage,
        ).toBe("ky");
    });
});

describe("getAutoProvisionedDefaultLanguage", () => {
    it("uses stored user display language before current display language", () => {
        expect(
            getAutoProvisionedDefaultLanguage({
                storedUserDisplayLanguage: "fr",
                currentDisplayLanguage: "ru",
            }),
        ).toBe("fr");
    });

    it("uses the implicit fallback when no explicit signal exists", () => {
        expect(
            getAutoProvisionedDefaultLanguage({
                storedUserDisplayLanguage: undefined,
                currentDisplayLanguage: undefined,
            }),
        ).toBe(getImplicitDefaultDisplayLanguage());
    });
});
