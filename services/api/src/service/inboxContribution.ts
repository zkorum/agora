import { sql } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationInboxTable as inbox,
    inboxContributionTable as contribution,
} from "@/shared-backend/schema.js";

export async function recordInboxContribution({
    tx,
    conversationId,
    contributionSlugId,
    edit,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    contributionSlugId: string;
    edit: boolean;
}) {
    const states = await tx
        .insert(inbox)
        .values({ conversationId, revision: 1 })
        .onConflictDoUpdate({
            target: inbox.conversationId,
            set: { revision: sql`${inbox.revision} + 1` },
        })
        .returning({ revision: inbox.revision });
    const state = states.at(0);
    if (!state) throw new Error("Missing contribution revision");
    await tx
        .insert(contribution)
        .values({
            conversationId,
            contributionSlugId,
            createdRevision: edit ? undefined : state.revision,
            revision: state.revision,
        })
        .onConflictDoUpdate({
            target: [
                contribution.conversationId,
                contribution.contributionSlugId,
            ],
            set: {
                revision: state.revision,
                updatedAt: sql`clock_timestamp()`,
            },
        });
}
