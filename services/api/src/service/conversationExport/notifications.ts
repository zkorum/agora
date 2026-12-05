import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eq, inArray } from "drizzle-orm";
import {
    notificationTable,
    notificationExportTable,
    conversationTable,
    conversationContentTable,
    realtimeEventOutboxTable,
} from "@/shared-backend/schema.js";
import { generateRandomSlugId } from "@/crypto.js";
import type { NotificationContent } from "../notificationDto.js";
import { buildNotification } from "../notificationDto.js";

export async function fetchExportNotificationEvents({
    db,
    notificationIds,
}: {
    db: PostgresJsDatabase;
    notificationIds: number[];
}) {
    const events = new Map<
        number,
        { userId: string; notification: ReturnType<typeof buildNotification> }
    >();
    if (notificationIds.length === 0) return events;
    const rows = await db
        .select({
            id: notificationTable.id,
            slugId: notificationTable.slugId,
            userId: notificationTable.userId,
            createdAt: notificationTable.createdAt,
            isRead: notificationTable.isRead,
            type: notificationTable.notificationType,
            exportSlugId: notificationExportTable.exportSlugId,
            failureReason: notificationExportTable.failureReason,
            conversationSlugId: conversationTable.slugId,
            conversationTitle: conversationContentTable.title,
        })
        .from(notificationTable)
        .innerJoin(
            notificationExportTable,
            eq(notificationExportTable.notificationId, notificationTable.id),
        )
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, notificationExportTable.conversationId),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(inArray(notificationTable.id, notificationIds));
    for (const row of rows) {
        if (
            row.type !== "export_started" &&
            row.type !== "export_completed" &&
            row.type !== "export_failed"
        )
            continue;
        const routeTarget = {
            type: "export",
            exportSlugId: row.exportSlugId,
            conversationSlugId: row.conversationSlugId,
        } as const;
        const content: NotificationContent =
            row.type !== "export_failed"
                ? {
                      type: row.type,
                      routeTarget,
                      conversationTitle: row.conversationTitle,
                  }
                : {
                      type: row.type,
                      routeTarget,
                      conversationTitle: row.conversationTitle,
                      failureReason: row.failureReason ?? undefined,
                  };
        events.set(row.id, {
            userId: row.userId,
            notification: buildNotification({ content, record: row }),
        });
    }
    return events;
}

export async function enqueueExportStartedNotification({
    tx,
    userId,
    exportRequestId,
    conversationId,
    exportSlugId,
}: {
    tx: PostgresJsDatabase;
    userId: string;
    exportRequestId: number;
    conversationId: number;
    exportSlugId: string;
}): Promise<void> {
    const [record] = await tx
        .insert(notificationTable)
        .values({
            slugId: generateRandomSlugId(),
            userId,
            notificationType: "export_started",
        })
        .returning({ notificationId: notificationTable.id });
    const { notificationId } = record;
    await tx
        .insert(notificationExportTable)
        .values({
            notificationId,
            exportRequestId,
            exportSlugId,
            conversationId,
        });
    await tx
        .insert(realtimeEventOutboxTable)
        .values({
            eventType: "native_export_notification",
            payload: { notificationId },
        });
}
