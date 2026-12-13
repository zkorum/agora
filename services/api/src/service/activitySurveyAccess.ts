import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationModerationTable,
    conversationTable,
    projectTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import { canAccessProject, publishedSource } from "./draftManagementAccess.js";

export interface SurveyEditorScope {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
}

type SurveyWriteScope = Omit<SurveyEditorScope, "db"> & {
    db: PostgresTransaction;
};

export function managedPublishedActivity({
    db,
    userId,
    conversationSlugId,
}: SurveyEditorScope) {
    return and(
        eq(conversationTable.slugId, conversationSlugId),
        publishedSource,
        or(
            inArray(conversationTable.conversationType, ["polis", "gathering"]),
            inArray(conversationTable.prioritizationType, [
                "comparisons",
                "qv",
            ]),
        ),
        canAccessProject({
            db,
            userId,
            roles: organizationRolesWithCapability("conversation_edit"),
        }),
    );
}

export async function lockSurveyActivity(scope: SurveyWriteScope) {
    const locked = await scope.db
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(managedPublishedActivity(scope))
        .for("update", { of: conversationTable });
    if (!locked.length) throw httpErrors.notFound();
}

export async function loadSurveyActivity(scope: SurveyEditorScope) {
    const rows = await scope.db
        .select({
            conversationId: conversationTable.id,
            slugId: conversationTable.slugId,
            projectId: projectTable.id,
            projectManagementSlugId: projectTable.managementSlugId,
            conversationType: conversationTable.conversationType,
            prioritizationType: conversationTable.prioritizationType,
            rankingMode: rankingConversationConfigTable.rankingMode,
            closed: conversationTable.isClosed,
            moderation: conversationModerationTable.moderationAction,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        )
        .leftJoin(
            conversationModerationTable,
            and(
                eq(
                    conversationModerationTable.conversationId,
                    conversationTable.id,
                ),
                isNull(conversationModerationTable.deletedAt),
            ),
        )
        .where(managedPublishedActivity(scope));
    const activity = rows.at(0);
    if (!activity) throw httpErrors.notFound();
    const access = activity.closed
        ? "closed"
        : activity.moderation === "lock"
          ? "locked"
          : "edit";
    return { activity, access } as const;
}

// Read permissions and moderation in a new statement after taking the activity
// lock. A joined locking query can retain the snapshot from before it waited.
export async function requireLockedSurveyEdit(scope: SurveyWriteScope) {
    const { activity, access } = await loadSurveyActivity(scope);
    if (access !== "edit") throw httpErrors.conflict();
    return activity;
}
