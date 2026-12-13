import {
    and,
    eq,
    exists,
    isNotNull,
    isNull,
    notExists,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    conversationDraftTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { polisAndBwsCondition } from "./conversationMethodFilter.js";

export function projectListedForDiscovery(): SQL<boolean> {
    return sql<boolean>`${and(
        eq(projectTable.directoryVisibility, "listed"),
        isNull(projectTable.deletedAt),
    )}`;
}

function conversationIndexingIntent() {
    return eq(conversationTable.isIndexed, true);
}

/** The stored isIndexed flag is legacy conversation intent, not the result. */
export function effectiveConversationIndexing(): SQL<boolean> {
    return sql<boolean>`${and(
        conversationIndexingIntent(),
        projectListedForDiscovery(),
    )}`;
}

/**
 * Vue reads the same visibility flag from posts and live settings events.
 * Svelte can publish into the same No Project scope with isIndexed true by
 * default. Its draft receipt is committed alongside the conversation.
 */
export function feedConversationIndexing(db: ReplicaDatabase): SQL<boolean> {
    const publication = db
        .select({ id: conversationDraftTable.id })
        .from(conversationDraftTable)
        .where(
            eq(
                conversationDraftTable.publishedConversationId,
                conversationTable.id,
            ),
        );
    return sql<boolean>`${and(
        conversationIndexingIntent(),
        isNull(projectTable.deletedAt),
        or(
            eq(projectTable.directoryVisibility, "listed"),
            and(
                isNotNull(projectTable.autoProvisionedForOrganizationId),
                polisAndBwsCondition(db),
                notExists(publication),
            ),
        ),
    )}`;
}

/** Settings events built from UPDATE RETURNING need the post-update project. */
export function feedConversationIndexingWithProjectLookup(
    db: ReplicaDatabase,
): SQL<boolean> {
    return sql<boolean>`${exists(
        db
            .select({ id: projectTable.id })
            .from(projectTable)
            .where(
                and(
                    eq(projectTable.id, conversationTable.projectId),
                    feedConversationIndexing(db),
                ),
            ),
    )}`;
}

/** Use when a project join is not available. */
export function effectiveConversationIndexingWithProjectLookup(
    db: Pick<ReplicaDatabase, "select">,
): SQL<boolean> {
    const listedProject = db
        .select({ id: projectTable.id })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.id, conversationTable.projectId),
                projectListedForDiscovery(),
            ),
        );
    return sql<boolean>`${and(
        conversationIndexingIntent(),
        exists(listedProject),
    )}`;
}
