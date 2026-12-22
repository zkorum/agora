import {
    parseSupportedDisplayLanguageOrUndefined,
    type SupportedDisplayLanguageCodes,
    type SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import { shouldSkipTranslation } from "@/shared-backend/translate.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";

export interface ProjectLanguageSettingsInput {
    dynamicTranslationEnabled: boolean;
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}

export interface InheritableProjectLanguageSettingsInput extends ProjectLanguageSettingsInput {
    defaultLanguageCode: SupportedDisplayLanguageCodes;
}

export interface ProjectLanguageSettings {
    dynamicTranslationEnabled: boolean;
    targetLanguageCodes: SupportedDisplayLanguageCodes[];
}

export interface TranslationTargetLanguagePolicy {
    dynamicTranslationEnabled: boolean;
    detectedTargetLanguageCode: SupportedDisplayLanguageCodes;
    manualTargetLanguageCodes: SupportedDisplayLanguageCodes[];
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

export function normalizeProjectLanguageSettings({
    languageSettings,
}: {
    languageSettings: ProjectLanguageSettingsInput;
}): ProjectLanguageSettings {
    return {
        dynamicTranslationEnabled: languageSettings.dynamicTranslationEnabled,
        targetLanguageCodes: [
            ...new Set(languageSettings.targetLanguageCodes),
        ].slice(0, 2),
    };
}

export function getProjectTranslationTargetLanguagePolicy({
    languageSettings,
}: {
    languageSettings: InheritableProjectLanguageSettingsInput;
}): TranslationTargetLanguagePolicy {
    const { dynamicTranslationEnabled } = languageSettings;
    const targetLanguageCodes = dynamicTranslationEnabled
        ? normalizeProjectLanguageSettings({ languageSettings })
              .targetLanguageCodes
        : [...new Set(languageSettings.targetLanguageCodes)];
    const detectedTargetLanguageCode = languageSettings.defaultLanguageCode;
    return {
        dynamicTranslationEnabled,
        detectedTargetLanguageCode,
        manualTargetLanguageCodes: targetLanguageCodes,
        effectiveTargetLanguageCodes: dynamicTranslationEnabled
            ? [...new Set([detectedTargetLanguageCode, ...targetLanguageCodes])]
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
        policy.detectedTargetLanguageCode === targetLanguageCode ||
        policy.manualTargetLanguageCodes.includes(targetLanguageCode)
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
