import type { projectCapabilityValues } from "@/shared/organizationAccess.js";
import { normalizeContactEmail } from "./projectEmailContact.js";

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
        hasParticipantContactEmail:
            normalizeContactEmail(participantContactEmail) !== undefined,
        scopeDefaultEnabled: scopeDefaultEnabled ?? false,
    };
}
