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
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { NotificationContent } from "../notificationDto.js";
import { buildNotification } from "../notificationDto.js";
import type { RealtimeSSEManager } from "../realtimeSSE.js";

type ExportCancellationReason = NonNullable<
    (typeof notificationExportTable.$inferSelect)["cancellationReason"]
>;

type ExportNotificationContent =
    | Extract<
          NotificationContent,
          { type: "export_started" | "export_completed" | "export_failed" }
      >
    | (Omit<
          Extract<NotificationContent, { type: "export_cancelled" }>,
          "cancellationReason"
      > & {
          cancellationReason: ExportCancellationReason;
      });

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

interface ExportNotificationParams {
    userId: string;
    exportRequestId: number;
    conversationId: number;
    notification: ExportNotificationContent;
}

type ExportNotificationIdentity = Omit<
    ExportNotificationParams,
    "notification"
> & {
    tx: PostgresJsDatabase;
    exportSlugId: string;
};

async function insertExportNotification({
    tx,
    userId,
    exportRequestId,
    conversationId,
    notification,
    exportSlugId,
}: ExportNotificationIdentity & {
    notification: ExportNotificationContent | { type: "export_started" };
}) {
    const slugId = generateRandomSlugId();
    const [record] = await tx
        .insert(notificationTable)
        .values({
            slugId,
            userId,
            notificationType: notification.type,
        })
        .returning({
            notificationId: notificationTable.id,
            createdAt: notificationTable.createdAt,
            isRead: notificationTable.isRead,
        });
    await tx.insert(notificationExportTable).values({
        notificationId: record.notificationId,
        exportRequestId,
        exportSlugId,
        conversationId,
        failureReason:
            notification.type === "export_failed"
                ? notification.failureReason
                : undefined,
        cancellationReason:
            notification.type === "export_cancelled"
                ? notification.cancellationReason
                : undefined,
    });
    return { ...record, slugId };
}

export async function enqueueExportStartedNotification(
    params: ExportNotificationIdentity,
): Promise<void> {
    const { notificationId } = await insertExportNotification({
        ...params,
        notification: { type: "export_started" },
    });
    await params.tx.insert(realtimeEventOutboxTable).values({
        eventType: "native_export_notification",
        payload: { notificationId },
    });
}

export async function createExportNotification({
    db,
    realtimeSSEManager,
    ...params
}: ExportNotificationParams & {
    db: PostgresJsDatabase;
    realtimeSSEManager: RealtimeSSEManager | undefined;
}): Promise<void> {
    const { notification, userId } = params;
    try {
        const record = await db.transaction(
            async (tx) =>
                await insertExportNotification({
                    tx,
                    ...params,
                    exportSlugId: notification.routeTarget.exportSlugId,
                }),
        );
        realtimeSSEManager?.broadcastToUser(
            userId,
            buildNotification({ content: notification, record }),
        );
    } catch (error: unknown) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error" },
            error,
        });
    }
}
