import type { projectCapabilityValues } from "@/shared/organizationAccess.js";

export type AllProjectCapability = (typeof projectCapabilityValues)[number];

export function getConversationCreateEmailUpdateConfiguration({
    canConfigure,
    participantContactEmail,
    scopeDefaultEnabled,
}: {
    canConfigure: boolean;
    participantContactEmail: string | null | undefined;
    scopeDefaultEnabled: boolean | undefined;
}): {
    canConfigure: boolean;
    hasParticipantContactEmail: boolean;
    scopeDefaultEnabled: boolean;
} {
    return {
        canConfigure,
        hasParticipantContactEmail: participantContactEmail != null,
        scopeDefaultEnabled: scopeDefaultEnabled ?? false,
    };
}
