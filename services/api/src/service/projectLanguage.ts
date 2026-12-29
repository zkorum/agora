import {
    parseDisplayLanguage,
    type SupportedDisplayLanguageCodes,
} from "@/shared/languages.js";

export function getImplicitDefaultDisplayLanguage(): SupportedDisplayLanguageCodes {
    return parseDisplayLanguage("");
}

export function getAutoProvisionedDefaultLanguage({
    storedUserDisplayLanguage,
    currentDisplayLanguage,
}: {
    storedUserDisplayLanguage: SupportedDisplayLanguageCodes | undefined;
    currentDisplayLanguage: SupportedDisplayLanguageCodes | undefined;
}): SupportedDisplayLanguageCodes {
    return (
        storedUserDisplayLanguage ??
        currentDisplayLanguage ??
        getImplicitDefaultDisplayLanguage()
    );
}
