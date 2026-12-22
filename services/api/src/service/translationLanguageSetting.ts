import {
    parseSupportedDisplayLanguageOrUndefined,
    projectTargetLanguageLimit,
    type SupportedDisplayLanguageCodes,
    type SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import { shouldSkipTranslation } from "@/shared-backend/translate.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";

interface ProjectLanguageSettingsInput {
    dynamicTranslationEnabled: boolean;
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}

export interface ProjectLanguageSettings extends ProjectLanguageSettingsInput {
    defaultLanguageCode: SupportedDisplayLanguageCodes;
}

export interface TranslationTargetLanguagePolicy {
    dynamicTranslationEnabled: boolean;
    defaultLanguageCode: SupportedDisplayLanguageCodes;
    additionalLanguageCodes: SupportedDisplayLanguageCodes[];
    effectiveTargetLanguageCodes: SupportedDisplayLanguageCodes[];
}

export function sourceLanguageToDisplayLanguage({
    sourceLanguageCode,
}: {
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}): SupportedDisplayLanguageCodes | null {
    if (sourceLanguageCode === null) return null;
    return parseSupportedDisplayLanguageOrUndefined(sourceLanguageCode) ?? null;
}

export function getProjectTranslationTargetLanguagePolicy({
    languageSettings,
}: {
    languageSettings: ProjectLanguageSettings;
}): TranslationTargetLanguagePolicy {
    const { dynamicTranslationEnabled, defaultLanguageCode } = languageSettings;
    const configured = [...new Set(languageSettings.targetLanguageCodes)];
    const targetLanguageCodes = dynamicTranslationEnabled
        ? configured.slice(0, projectTargetLanguageLimit)
        : configured;
    return {
        dynamicTranslationEnabled,
        defaultLanguageCode,
        additionalLanguageCodes: targetLanguageCodes,
        effectiveTargetLanguageCodes: dynamicTranslationEnabled
            ? [...new Set([defaultLanguageCode, ...targetLanguageCodes])]
            : [],
    };
}

export function projectTranslationPolicyFromSource({
    dynamicTranslationEnabled,
    sourceLanguageCode,
    targetLanguageCodes,
}: ProjectLanguageSettingsInput & {
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}) {
    return getProjectTranslationTargetLanguagePolicy({
        languageSettings: {
            dynamicTranslationEnabled,
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({ sourceLanguageCode }) ??
                getImplicitDefaultDisplayLanguage(),
            targetLanguageCodes,
        },
    });
}

interface Target {
    policy: TranslationTargetLanguagePolicy;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}

export function isConfiguredTranslationTargetLanguage({
    policy,
    targetLanguageCode,
}: Target): boolean {
    return (
        policy.defaultLanguageCode === targetLanguageCode ||
        policy.additionalLanguageCodes.includes(targetLanguageCode)
    );
}

export function isTranslationAllowedForTarget({
    policy,
    targetLanguageCode,
}: Target): boolean {
    return (
        policy.dynamicTranslationEnabled &&
        policy.effectiveTargetLanguageCodes.includes(targetLanguageCode)
    );
}

export function shouldTranslateContent({
    sourceLanguageCode,
    sourceRawLanguageCode,
    targetLanguageCode,
}: {
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    targetLanguageCode: SupportedDisplayLanguageCodes;
}): boolean {
    return !shouldSkipTranslation({
        sourceLanguageCode:
            sourceLanguageCode ?? sourceRawLanguageCode ?? undefined,
        targetLanguageCode,
    });
}
