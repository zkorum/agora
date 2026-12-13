/** **** WARNING: GENERATED FROM SHARED-BACKEND DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { and, eq, inArray, lte } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationEmailUpdateConversationTable as selected,
    conversationEmailUpdateUserProjectPreferenceTable as project,
    conversationEmailUpdateUserConversationPreferenceTable as activity,
    conversationTable,
} from "./schema.js";

// Only generate possible pairs here. The same preference predicate applies
// overrides, resets and pauses to these candidates in estimates and delivery.
export function emailSubscribers({
    db,
    cutoffAt,
    scope,
}: {
    db: PostgresJsDatabase;
    cutoffAt: Date;
    scope:
        | { kind: "conversation_ids"; conversationIds: readonly number[] }
        | { kind: "update"; updateId: number };
}) {
    const ids =
        scope.kind === "conversation_ids"
            ? scope.conversationIds
            : db
                  .select({ id: selected.conversationId })
                  .from(selected)
                  .where(eq(selected.updateId, scope.updateId));
    return union(
        db
            .select({
                userId: project.userId,
                conversationId: conversationTable.id,
            })
            .from(project)
            .innerJoin(
                conversationTable,
                eq(project.projectId, conversationTable.projectId),
            )
            .where(
                and(
                    inArray(conversationTable.id, ids),
                    eq(project.enabled, true),
                    lte(project.choiceAt, cutoffAt),
                ),
            ),
        db
            .select({
                userId: activity.userId,
                conversationId: activity.conversationId,
            })
            .from(activity)
            .where(
                and(
                    inArray(activity.conversationId, ids),
                    eq(activity.enabled, true),
                    lte(activity.choiceAt, cutoffAt),
                ),
            ),
    );
}
