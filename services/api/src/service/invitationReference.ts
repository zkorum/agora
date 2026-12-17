import { eq } from "drizzle-orm";
import { z } from "zod";
import type {
    organizationInvitationTable,
    projectOwnershipInvitationTable,
} from "@/shared-backend/schema.js";

const legacyUuid = z.uuid();

/** Previously issued links carry a UUID. Compare other addresses to the indexed text column. */
export function invitationReference({
    table,
    reference,
}: {
    table:
        | typeof organizationInvitationTable
        | typeof projectOwnershipInvitationTable;
    reference: string;
}) {
    const uuid = legacyUuid.safeParse(reference);
    return uuid.success ? eq(table.id, uuid.data) : eq(table.slugId, reference);
}
