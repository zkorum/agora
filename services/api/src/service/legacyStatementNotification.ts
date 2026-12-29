import { and, eq, isNull, ne } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { log } from "@/app.js";
import { generateRandomSlugId } from "@/crypto.js";
import { logApiError } from "@/logging/privacy.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationTable,
    notificationNewOpinionTable,
    notificationTable,
    organizationMembershipTable as membership,
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    userTable,
} from "@/shared-backend/schema.js";
import { activeManagementAccount } from "./authUtil.js";
import { useCommonPost } from "./common.js";
import {
    buildNotification,
    type NotificationContent,
} from "./notificationDto.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";

export const legacyStatementPrefix = "~";

interface Statement {
    db: PostgresJsDatabase;
    opinionAuthorId: string;
    opinionId: number;
    conversationId: number;
    conversationSlugId: string;
    opinionSlugId: string;
    opinionContent: string;
    username: string;
    realtimeSSEManager?: Pick<RealtimeSSEManager, "broadcastToUser">;
}

export async function notifyLegacyStatement(input: Statement) {
    const recipients = await getPrimaryDatabase(input.db)
        .selectDistinct({ userId: membership.userId })
        .from(conversationTable)
        .innerJoin(
            ownership,
            eq(ownership.projectId, conversationTable.projectId),
        )
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, ownership.organizationId),
        )
        .innerJoin(
            membership,
            eq(membership.organizationId, ownership.organizationId),
        )
        .innerJoin(userTable, eq(userTable.id, membership.userId))
        .where(
            and(
                eq(conversationTable.id, input.conversationId),
                isNull(ownership.deletedAt),
                isNull(organizationTable.deletedAt),
                isNull(membership.deletedAt),
                activeManagementAccount(),
                ne(userTable.id, input.opinionAuthorId),
            ),
        );
    if (recipients.length)
        await createOpinionNotifications({
            ...input,
            recipientUserIds: recipients.map((r) => r.userId),
        });
}

export async function createOpinionNotifications({
    db,
    recipientUserIds,
    opinionAuthorId,
    opinionId,
    conversationId,
    conversationSlugId,
    opinionSlugId,
    opinionContent,
    username,
    realtimeSSEManager,
}: Statement & { recipientUserIds: string[] }): Promise<void> {
    const content: NotificationContent = {
        type: "new_opinion",
        message: useCommonPost().createCompactHtmlBody(opinionContent),
        username,
        routeTarget: { type: "opinion", conversationSlugId, opinionSlugId },
    };
    const writer = getPrimaryDatabase(db);
    async function sendBatch(userIds: string[]) {
        let records;
        try {
            records = await writer.transaction(async (tx) => {
                const inserted = await tx
                    .insert(notificationTable)
                    .values(
                        userIds.map((userId) => ({
                            userId,
                            slugId: `${legacyStatementPrefix}${generateRandomSlugId()}`,
                            notificationType: content.type,
                        })),
                    )
                    .returning();
                await tx
                    .insert(notificationNewOpinionTable)
                    .values(
                        inserted.map(({ id }) => ({
                            notificationId: id,
                            authorId: opinionAuthorId,
                            opinionId,
                            conversationId,
                        })),
                    );
                return inserted;
            });
        } catch (error) {
            const cause = error instanceof Error ? error.cause : undefined;
            if (
                userIds.length > 1 &&
                cause instanceof Error &&
                "code" in cause &&
                (cause.code === "23503" || cause.code === "23505")
            ) {
                const middle = Math.floor(userIds.length / 2);
                await sendBatch(userIds.slice(0, middle));
                await sendBatch(userIds.slice(middle));
                return;
            }
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "application_error",
                    failure: "notificationBatch",
                },
                error,
            });
            return;
        }
        for (const record of records) {
            try {
                realtimeSSEManager?.broadcastToUser(
                    record.userId,
                    buildNotification({ content, record }),
                );
            } catch (error) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: {
                        event: "application_error",
                        failure: "notificationBroadcast",
                    },
                    error,
                });
            }
        }
    }
    const size = 1000;
    for (let i = 0; i < recipientUserIds.length; i += size)
        await sendBatch(recipientUserIds.slice(i, i + size));
}
