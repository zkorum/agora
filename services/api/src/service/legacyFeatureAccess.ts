import { zodPremiumFeature } from "@/shared/types/zod.js";

// Vue expects these fields on already-authorized edit and destination reads.
export const legacyTranslationAccess = { canUseDynamicTranslation: true };
export const legacyEmailAccess = { hasEntitlement: true };

export function legacyPremiumFeatures() {
    return [...zodPremiumFeature.options];
}

export function legacyConversationEditPermissions({
    canEditSurvey,
}: {
    canEditSurvey: boolean;
}) {
    return {
        canEditNormalSettings: true,
        canEditConversationContent: true,
        canEditSurvey,
        canDeleteSurvey: canEditSurvey,
        canUseAnalysisVariantsPreference: true,
        ...legacyTranslationAccess,
        restrictedPremiumFeatures: [],
    };
}
