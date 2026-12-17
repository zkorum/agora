import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { projectTable, conversationTable } from "@/shared-backend/schema.js";

export function selectAvailableConversation({
    db,
    conversationSlugId,
}: {
    db: ReplicaDatabase;
    conversationSlugId: string;
}) {
    return db
        .select({
            id: conversationTable.id,
            projectId: conversationTable.projectId,
            conversationType: conversationTable.conversationType,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                isNull(projectTable.deletedAt),
            ),
        )
        .limit(1);
}
