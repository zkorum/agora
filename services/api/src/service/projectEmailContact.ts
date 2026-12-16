import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { conversationTable, projectTable } from "@/shared-backend/schema.js";
import { normalizeEmail, zodEmail } from "@/shared/types/zod-email.js";

// Only the active project contact can supply Reply-To. A verified account
// address is a private delivery destination, even for a sole project owner.
export function normalizeContactEmail(email: string | null | undefined) {
    if (email == null) return undefined;
    return zodEmail.safeParse(normalizeEmail(email)).data;
}

interface ProjectScope {
    db: PostgresJsDatabase;
    projectId: number;
}

export function explicitlyEnabledConversations({
    db,
    projectId,
}: {
    db: PostgresJsDatabase;
    projectId: number | typeof projectTable.id;
}) {
    return db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.projectId, projectId),
                eq(
                    conversationTable.conversationEmailUpdateEnabledOverride,
                    true,
                ),
                isNull(conversationTable.deletedAt),
                isNotNull(conversationTable.currentContentId),
            ),
        );
}

export async function hasExplicitlyEnabledConversation(
    scope: ProjectScope,
): Promise<boolean> {
    const rows = await explicitlyEnabledConversations(scope).limit(1);
    return rows.length > 0;
}

// Contact edits use a SERIALIZABLE snapshot. A project lock alone can't
// refresh it after a concurrent activity enables updates. Write the same
// project row so an older edit conflicts instead of deleting the contact.
export async function recordEmailOverrideActivation({
    db,
    projectId,
}: {
    db: PostgresTransaction;
    projectId: number;
}) {
    await db
        .update(projectTable)
        .set({ updatedAt: new Date() })
        .where(eq(projectTable.id, projectId));
}
