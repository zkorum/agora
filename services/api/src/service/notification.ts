import {
    conversationTable,
    conversationContentTable,
    conversationImportTable,
    emailTable,
    notificationNewOpinionTable,
    notificationOpinionVoteTable,
    notificationExportTable,
    notificationImportTable,
    opinionContentTable,
    opinionModerationTable,
    opinionTable,
    notificationTable,
    participantModerationTable as moderation,
    organizationMembershipTable,
    organizationTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    projectPublicSlugTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import type { Dto, FetchNotificationsResponse } from "@/shared/types/dto.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import type { z } from "zod";
import type {
    ExportRouteTarget,
    ImportRouteTarget,
    RegularNotificationItem,
    SecurityAddEmailNotification,
    zodInboxNotificationItem,
} from "@/shared/types/zod.js";
import {
    and,
    desc,
    eq,
    exists,
    inArray,
    isNull,
    lt,
    ne,
    notExists,
    or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { useCommonPost } from "./common.js";
import { readDecisionTargets } from "./notificationDecision.js";
import { activeManagementAccount } from "./authUtil.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { httpErrors } from "@fastify/sensible";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { generateRandomSlugId } from "@/crypto.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import {
    buildNotification,
    type NotificationContent,
} from "./notificationDto.js";

const addEmailSecurityKey = "add_email";

// Called only after a phone or Rarimo credential has been verified. Checking
// email on the writer keeps this cheap for accounts that already have one.
export async function ensureAddEmailSecurityNotification({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<void> {
    const activeEmail = await db
        .select({ id: emailTable.id })
        .from(emailTable)
        .where(
            and(eq(emailTable.userId, userId), eq(emailTable.isDeleted, false)),
        )
        .limit(1);
    if (activeEmail.length > 0) return;

    const existingNotification = await db
        .select({ id: notificationTable.id })
        .from(notificationTable)
        .where(
            and(
                eq(notificationTable.userId, userId),
                eq(notificationTable.securityKey, addEmailSecurityKey),
            ),
        )
        .limit(1);
    if (existingNotification.length > 0) return;

    await db
        .insert(notificationTable)
        .values({
            slugId: generateRandomSlugId(),
            userId,
            notificationType: "security_add_email",
            securityKey: addEmailSecurityKey,
        })
        .onConflictDoNothing({
            target: [notificationTable.userId, notificationTable.securityKey],
        });
}

type NotificationScope = "legacy" | "inbox";
const exportTypes = [
    "export_started",
    "export_completed",
    "export_failed",
    "export_cancelled",
] as const;
const importTypes = [
    "import_started",
    "import_completed",
    "import_failed",
] as const;

function readableNotificationOpinion(db: PostgresJsDatabase) {
    return and(
        eq(opinionTable.conversationId, conversationTable.id),
        eq(conversationTable.conversationType, "polis"),
        currentOpinionSourceCondition(),
        exists(
            db
                .select({ id: projectTable.id })
                .from(projectTable)
                .innerJoin(projectContentTable, activeProjectContent)
                .where(
                    and(
                        eq(projectTable.id, conversationTable.projectId),
                        publishedConversation,
                    ),
                ),
        ),
        notExists(
            db
                .select({ id: opinionModerationTable.id })
                .from(opinionModerationTable)
                .where(
                    and(
                        eq(opinionModerationTable.opinionId, opinionTable.id),
                        eq(opinionModerationTable.moderationAction, "hide"),
                        isNull(opinionModerationTable.deletedAt),
                    ),
                ),
        ),
    );
}

function legacyOpinionFilter(db: PostgresJsDatabase) {
    function visible(
        detail:
            | typeof notificationNewOpinionTable
            | typeof notificationOpinionVoteTable,
    ) {
        return exists(
            db
                .select({ id: detail.id })
                .from(detail)
                .innerJoin(opinionTable, eq(opinionTable.id, detail.opinionId))
                .innerJoin(
                    opinionContentTable,
                    eq(opinionContentTable.id, opinionTable.currentContentId),
                )
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.id, detail.conversationId),
                )
                .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
                .where(
                    and(
                        eq(detail.notificationId, notificationTable.id),
                        readableNotificationOpinion(db),
                        ne(opinionContentTable.content, ""),
                        detail === notificationNewOpinionTable
                            ? ne(userTable.username, "")
                            : undefined,
                    ),
                ),
        );
    }
    return and(
        or(
            ne(notificationTable.notificationType, "new_opinion"),
            visible(notificationNewOpinionTable),
        ),
        or(
            ne(notificationTable.notificationType, "opinion_vote"),
            visible(notificationOpinionVoteTable),
        ),
    );
}

function regularNotificationFilter({
    db,
    userId,
    scope,
}: {
    db: PostgresJsDatabase;
    userId: string;
    scope: NotificationScope;
}) {
    return and(
        eq(notificationTable.userId, userId),
        scope === "legacy"
            ? and(
                  inArray(notificationTable.notificationType, [
                      "new_opinion",
                      "opinion_vote",
                      ...exportTypes,
                      ...importTypes,
                  ]),
                  legacyOpinionFilter(db),
              )
            : ne(notificationTable.notificationType, "security_add_email"),
    );
}

type MarkNotificationsAsReadProps = {
    db: PostgresJsDatabase;
    userId: string;
} & (
    | { scope: "inbox" }
    | { scope: "legacy"; notificationSlugIds: readonly string[] }
);

export async function markNotificationsAsRead(
    input: MarkNotificationsAsReadProps,
) {
    const { db, userId, scope } = input;
    try {
        const primary = getPrimaryDatabase(db);
        await primary
            .update(notificationTable)
            .set({
                isRead: true,
            })
            .where(
                and(
                    regularNotificationFilter({ db: primary, userId, scope }),
                    input.scope === "legacy"
                        ? inArray(
                              notificationTable.slugId,
                              input.notificationSlugIds,
                          )
                        : undefined,
                    eq(notificationTable.isRead, false),
                ),
            );
    } catch (error) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error", failure: "notificationRead" },
            error,
        });
        throw httpErrors.internalServerError(
            "Failed to update user notifications as read for user",
        );
    }
}

interface GetNotificationSlugIdLastCursorProps {
    lastSlugId: string | undefined;
    db: PostgresJsDatabase;
    userId: string;
}

async function getNotificationSlugIdLastCursor({
    lastSlugId,
    db,
    userId,
}: GetNotificationSlugIdLastCursorProps): Promise<
    | {
          id: number;
          createdAt: Date;
      }
    | undefined
> {
    let lastCursor;

    if (lastSlugId) {
        const selectResponse = await db
            .select({
                id: notificationTable.id,
                createdAt: notificationTable.createdAt,
            })
            .from(notificationTable)
            .where(
                and(
                    eq(notificationTable.slugId, lastSlugId),
                    eq(notificationTable.userId, userId),
                ),
            );
        if (selectResponse.length == 1) {
            lastCursor = selectResponse[0];
        } else {
            // Ignore the slug ID if it cannot be found
        }
    }

    return lastCursor;
}

interface GetNotificationsProps {
    db: PostgresJsDatabase;
    userId: string;
    lastSlugId: string | undefined;
}

function createExportRouteTarget({
    conversationSlugId,
    exportSlugId,
}: {
    conversationSlugId: string;
    exportSlugId: string;
}): ExportRouteTarget {
    return {
        type: "export",
        conversationSlugId,
        exportSlugId,
    };
}

export async function getNotifications({
    db,
    userId,
    lastSlugId,
}: GetNotificationsProps): Promise<FetchNotificationsResponse> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const scope = { db: tx, userId, scope: "legacy" } as const;
            let page = await readNotificationPage({ ...scope, lastSlugId });
            const { stickyNotificationList } = page.notifications;
            while (
                page.notifications.notificationList.length === 0 &&
                page.nextCursor
            ) {
                page = await readNotificationPage({
                    ...scope,
                    lastSlugId: page.nextCursor,
                });
            }
            return { ...page.notifications, stickyNotificationList };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function getInbox({
    db,
    userId,
    lastSlugId,
}: GetNotificationsProps): Promise<z.infer<typeof Dto.fetchInboxResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const { notifications, pageRows, nextCursor } =
                await readNotificationPage({
                    db: tx,
                    userId,
                    lastSlugId,
                    scope: "inbox",
                });
            type InboxRow = z.infer<
                typeof Dto.fetchInboxResponse
            >["notificationList"][number];
            const projected = new Map(
                notifications.notificationList.map((item) => [
                    item.slugId,
                    item,
                ]),
            );
            const decisions = await readDecisionTargets({
                tx,
                userId,
                notificationSlugIds: pageRows
                    .filter((row) => row.type === "contribution_decision")
                    .map((row) => row.slugId),
            });
            const followUpIds = pageRows.flatMap((row) =>
                row.followUpConversationId === null
                    ? []
                    : [row.followUpConversationId],
            );
            const followUps = followUpIds.length
                ? await tx
                      .select({
                          id: conversationTable.id,
                          conversationSlugId: conversationTable.slugId,
                          conversationTitle: conversationContentTable.title,
                      })
                      .from(conversationTable)
                      .innerJoin(
                          conversationContentTable,
                          eq(
                              conversationContentTable.id,
                              conversationTable.currentContentId,
                          ),
                      )
                      .innerJoin(
                          projectTable,
                          eq(projectTable.id, conversationTable.projectId),
                      )
                      .innerJoin(projectContentTable, activeProjectContent)
                      .where(
                          and(
                              inArray(conversationTable.id, followUpIds),
                              publishedConversation,
                          ),
                      )
                : [];
            const targets = new Map(
                followUps.map(({ id, ...target }) => [id, target]),
            );
            const noticeIds = pageRows
                .filter((row) => row.type === "participant_moderation")
                .map((row) => row.id);
            const notices = noticeIds.length
                ? await tx
                      .select({
                          id: notificationTable.id,
                          lifted: moderation.liftNotificationId,
                          restriction: moderation.restriction,
                          projectWide: moderation.projectWide,
                          projectTitle: projectContentTable.title,
                          activityTitle: conversationContentTable.title,
                          reason: moderation.reason,
                          explanation: moderation.explanation,
                      })
                      .from(notificationTable)
                      .innerJoin(
                          moderation,
                          or(
                              eq(
                                  moderation.notificationId,
                                  notificationTable.id,
                              ),
                              eq(
                                  moderation.liftNotificationId,
                                  notificationTable.id,
                              ),
                          ),
                      )
                      .innerJoin(
                          projectTable,
                          eq(projectTable.id, moderation.projectId),
                      )
                      .innerJoin(
                          conversationTable,
                          eq(conversationTable.id, moderation.conversationId),
                      )
                      .leftJoin(
                          projectContentTable,
                          eq(
                              projectContentTable.id,
                              projectTable.currentContentId,
                          ),
                      )
                      .leftJoin(
                          conversationContentTable,
                          eq(
                              conversationContentTable.id,
                              conversationTable.currentContentId,
                          ),
                      )
                      .where(
                          and(
                              inArray(notificationTable.id, noticeIds),
                              eq(moderation.userId, userId),
                          ),
                      )
                : [];
            const byId = new Map(notices.map((row) => [row.id, row]));
            const notificationList = pageRows.flatMap((row): InboxRow[] => {
                if (row.type === "follow_up_published")
                    return [
                        {
                            type: row.type,
                            slugId: row.slugId,
                            createdAt: row.createdAt.toISOString(),
                            isRead: row.isRead,
                            target:
                                row.followUpConversationId === null
                                    ? undefined
                                    : targets.get(row.followUpConversationId),
                        },
                    ];
                if (row.type === "participant_moderation") {
                    const notice = byId.get(row.id);
                    if (!notice?.restriction) return [];
                    return [
                        {
                            type: row.type,
                            slugId: row.slugId,
                            createdAt: row.createdAt.toISOString(),
                            isRead: row.isRead,
                            scope: notice.projectWide ? "project" : "activity",
                            title:
                                (notice.projectWide
                                    ? notice.projectTitle
                                    : notice.activityTitle) ?? "",
                            restriction:
                                notice.lifted === row.id
                                    ? "lifted"
                                    : notice.restriction,
                            reason: notice.reason,
                            explanation: notice.explanation,
                        },
                    ];
                }
                if (row.type === "contribution_decision")
                    return [
                        {
                            type: row.type,
                            slugId: row.slugId,
                            createdAt: row.createdAt.toISOString(),
                            isRead: row.isRead,
                            target: decisions.get(row.slugId)?.target,
                        },
                    ];
                const item = projected.get(row.slugId);
                if (item) return [item];
                if (row.type !== "new_opinion" && row.type !== "opinion_vote")
                    return [];
                return [
                    {
                        type: "opinion_unavailable",
                        slugId: row.slugId,
                        createdAt: row.createdAt.toISOString(),
                        isRead: row.isRead,
                    },
                ];
            });
            const destinations: {
                conversationSlugId: string;
                target: { publicSlug?: string };
            }[] = [];
            for (const item of notificationList) {
                if ("target" in item && item.target) {
                    destinations.push({
                        conversationSlugId: item.target.conversationSlugId,
                        target: item.target,
                    });
                } else if (
                    item.type === "opinion_vote" ||
                    item.type === "new_opinion" ||
                    item.type === "export_started" ||
                    item.type === "export_completed" ||
                    item.type === "export_failed" ||
                    item.type === "export_cancelled"
                ) {
                    destinations.push({
                        conversationSlugId: item.routeTarget.conversationSlugId,
                        target: item,
                    });
                }
            }
            const addresses = destinations.length
                ? await tx
                      .select({
                          id: conversationTable.slugId,
                          slug: projectPublicSlugTable.slug,
                      })
                      .from(conversationTable)
                      .innerJoin(
                          projectPublicSlugTable,
                          and(
                              eq(
                                  projectPublicSlugTable.projectId,
                                  conversationTable.projectId,
                              ),
                              eq(projectPublicSlugTable.isCurrent, true),
                          ),
                      )
                      .innerJoin(
                          projectTable,
                          eq(projectTable.id, conversationTable.projectId),
                      )
                      .where(
                          and(
                              publishedConversation,
                              inArray(
                                  conversationTable.slugId,
                                  destinations.map(
                                      (row) => row.conversationSlugId,
                                  ),
                              ),
                          ),
                      )
                : [];
            const byConversation = new Map(
                addresses.map((row) => [row.id, row.slug]),
            );
            for (const { target, conversationSlugId } of destinations)
                target.publicSlug = byConversation.get(conversationSlugId);
            return {
                notificationList,
                stickyNotificationList: notifications.stickyNotificationList,
                nextCursor,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function readNotificationPage({
    db,
    userId,
    lastSlugId,
    scope,
}: GetNotificationsProps & { scope: NotificationScope }) {
    const notificationItemList: z.infer<typeof zodInboxNotificationItem>[] = [];

    const stickyNotificationList: SecurityAddEmailNotification[] = [];

    if (lastSlugId === undefined) {
        const primaryDb = getPrimaryDatabase(db);
        const pendingSecurityNotifications = await primaryDb
            .select({
                slugId: notificationTable.slugId,
                createdAt: notificationTable.createdAt,
            })
            .from(notificationTable)
            .where(
                and(
                    eq(notificationTable.userId, userId),
                    eq(
                        notificationTable.notificationType,
                        "security_add_email",
                    ),
                    eq(notificationTable.securityKey, addEmailSecurityKey),
                    notExists(
                        primaryDb
                            .select({ id: emailTable.id })
                            .from(emailTable)
                            .where(
                                and(
                                    eq(emailTable.userId, userId),
                                    eq(emailTable.isDeleted, false),
                                ),
                            ),
                    ),
                ),
            )
            .limit(1);
        for (const notification of pendingSecurityNotifications) {
            stickyNotificationList.push({
                type: "security_add_email",
                slugId: notification.slugId,
                createdAt: notification.createdAt,
                isRead: false,
                isSticky: true,
                routeTarget: { type: "settings" },
            });
        }
    }

    const fetchLimit = 20;

    let numNewNotifications = 0;

    const lastCursor = await getNotificationSlugIdLastCursor({
        db,
        lastSlugId,
        userId,
    });

    const cursorFilter =
        lastCursor === undefined
            ? undefined
            : or(
                  lt(notificationTable.createdAt, lastCursor.createdAt),
                  and(
                      eq(notificationTable.createdAt, lastCursor.createdAt),
                      lt(notificationTable.id, lastCursor.id),
                  ),
              );

    const pageNotificationRows = await db
        .select({
            id: notificationTable.id,
            slugId: notificationTable.slugId,
            type: notificationTable.notificationType,
            followUpConversationId: notificationTable.followUpConversationId,
            createdAt: notificationTable.createdAt,
            isRead: notificationTable.isRead,
        })
        .from(notificationTable)
        .where(
            and(regularNotificationFilter({ db, userId, scope }), cursorFilter),
        )
        .orderBy(desc(notificationTable.createdAt), desc(notificationTable.id))
        .limit(fetchLimit + 1);
    const pageRows = pageNotificationRows.slice(0, fetchLimit);
    const nextCursor =
        pageNotificationRows.length > fetchLimit
            ? pageRows.at(-1)?.slugId
            : undefined;

    if (pageRows.length === 0) {
        return {
            pageRows,
            nextCursor,
            notifications: {
                numNewNotifications,
                notificationList: notificationItemList,
                stickyNotificationList,
            },
        };
    }

    const notificationOrderBySlugId = new Map(
        pageRows.map((row, index) => [row.slugId, index]),
    );

    function idsFor(...types: (typeof pageRows)[number]["type"][]) {
        return pageRows
            .filter((row) => types.includes(row.type))
            .map((row) => row.id);
    }

    const readableOpinion =
        scope === "inbox" ? readableNotificationOpinion(db) : undefined;

    const currentConversation = eq(
        conversationContentTable.id,
        conversationTable.currentContentId,
    );
    function inboxContext(conversationTitle: string | null) {
        return scope === "inbox" && conversationTitle
            ? { conversationTitle }
            : {};
    }

    const newOpinionIds = idsFor("new_opinion");
    if (newOpinionIds.length) {
        const notificationTableResponse = await db
            .select({
                createdAt: notificationTable.createdAt,
                isRead: notificationTable.isRead,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                opinionSlugId: opinionTable.slugId,
                username: userTable.username,
                opinionContent: opinionContentTable.content,
                slugId: notificationTable.slugId,
            })
            .from(notificationTable)
            .innerJoin(
                notificationNewOpinionTable,
                eq(
                    notificationNewOpinionTable.notificationId,
                    notificationTable.id,
                ),
            )
            .leftJoin(
                opinionTable,
                eq(opinionTable.id, notificationNewOpinionTable.opinionId),
            )
            .leftJoin(
                opinionContentTable,
                eq(opinionContentTable.id, opinionTable.currentContentId),
            )
            .leftJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    notificationNewOpinionTable.conversationId,
                ),
            )
            .leftJoin(conversationContentTable, currentConversation)
            .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .where(
                and(
                    inArray(notificationTable.id, newOpinionIds),
                    readableOpinion,
                ),
            );

        notificationTableResponse.forEach((notificationItem) => {
            if (
                notificationItem.conversationSlugId &&
                notificationItem.opinionSlugId &&
                notificationItem.username &&
                notificationItem.opinionContent
            ) {
                const content: NotificationContent = {
                    type: "new_opinion",
                    message: useCommonPost().createCompactHtmlBody(
                        notificationItem.opinionContent,
                    ),
                    username: notificationItem.username,
                    routeTarget: {
                        type: "opinion",
                        conversationSlugId: notificationItem.conversationSlugId,
                        opinionSlugId: notificationItem.opinionSlugId,
                    },
                };

                notificationItemList.push({
                    ...buildNotification({ content, record: notificationItem }),
                    ...inboxContext(notificationItem.conversationTitle),
                });

                if (!notificationItem.isRead) {
                    numNewNotifications += 1;
                }
            }
        });
    }

    const voteNotificationIds = idsFor("opinion_vote");
    if (voteNotificationIds.length) {
        const notificationTableResponse = await db
            .select({
                createdAt: notificationTable.createdAt,
                isRead: notificationTable.isRead,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                opinionSlugId: opinionTable.slugId,
                opinionContent: opinionContentTable.content,
                numVotes: notificationOpinionVoteTable.numVotes,
                isSeed: notificationOpinionVoteTable.isSeed,
                slugId: notificationTable.slugId,
            })
            .from(notificationTable)
            .innerJoin(
                notificationOpinionVoteTable,
                eq(
                    notificationOpinionVoteTable.notificationId,
                    notificationTable.id,
                ),
            )
            .leftJoin(
                opinionTable,
                eq(opinionTable.id, notificationOpinionVoteTable.opinionId),
            )
            .leftJoin(
                opinionContentTable,
                eq(opinionContentTable.id, opinionTable.currentContentId),
            )
            .leftJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    notificationOpinionVoteTable.conversationId,
                ),
            )
            .leftJoin(conversationContentTable, currentConversation)
            .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .where(
                and(
                    inArray(notificationTable.id, voteNotificationIds),
                    readableOpinion,
                ),
            );

        notificationTableResponse.forEach((notificationItem) => {
            if (
                notificationItem.conversationSlugId &&
                notificationItem.opinionSlugId &&
                notificationItem.opinionContent &&
                notificationItem.numVotes
            ) {
                const content: NotificationContent = {
                    type: "opinion_vote",
                    message: useCommonPost().createCompactHtmlBody(
                        notificationItem.opinionContent,
                    ),
                    routeTarget: {
                        type: "opinion",
                        conversationSlugId: notificationItem.conversationSlugId,
                        opinionSlugId: notificationItem.opinionSlugId,
                    },
                    numVotes: notificationItem.numVotes,
                    isSeed: notificationItem.isSeed,
                };

                notificationItemList.push({
                    ...buildNotification({ content, record: notificationItem }),
                    ...inboxContext(notificationItem.conversationTitle),
                });

                if (!notificationItem.isRead) {
                    numNewNotifications += 1;
                }
            }
        });
    }

    const exportNotificationIds = idsFor(...exportTypes);
    if (exportNotificationIds.length) {
        const notificationTableResponse = await db
            .select({
                createdAt: notificationTable.createdAt,
                isRead: notificationTable.isRead,
                notificationType: notificationTable.notificationType,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                exportSlugId: notificationExportTable.exportSlugId,
                failureReason: notificationExportTable.failureReason,
                cancellationReason: notificationExportTable.cancellationReason,
                slugId: notificationTable.slugId,
            })
            .from(notificationTable)
            .leftJoin(
                notificationExportTable,
                eq(
                    notificationExportTable.notificationId,
                    notificationTable.id,
                ),
            )
            .leftJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    notificationExportTable.conversationId,
                ),
            )
            .leftJoin(conversationContentTable, currentConversation)
            .where(inArray(notificationTable.id, exportNotificationIds));

        for (const notificationItem of notificationTableResponse) {
            if (
                !notificationItem.conversationSlugId ||
                !notificationItem.conversationTitle ||
                !notificationItem.exportSlugId
            ) {
                continue;
            }

            const baseNotification = {
                conversationTitle: notificationItem.conversationTitle,
                routeTarget: createExportRouteTarget({
                    conversationSlugId: notificationItem.conversationSlugId,
                    exportSlugId: notificationItem.exportSlugId,
                }),
            };

            let content: NotificationContent;

            switch (notificationItem.notificationType) {
                case "export_started":
                    content = {
                        ...baseNotification,
                        type: "export_started",
                    };
                    break;
                case "export_completed":
                    content = {
                        ...baseNotification,
                        type: "export_completed",
                    };
                    break;
                case "export_failed":
                    content = {
                        ...baseNotification,
                        type: "export_failed",
                        failureReason:
                            notificationItem.failureReason ?? undefined,
                    };
                    break;
                case "export_cancelled":
                    if (notificationItem.cancellationReason === null) {
                        log.error(
                            "Export cancellation notification has no cancellation reason",
                        );
                        continue;
                    }
                    content = {
                        ...baseNotification,
                        type: "export_cancelled",
                        cancellationReason: notificationItem.cancellationReason,
                    };
                    break;
                default:
                    continue;
            }

            notificationItemList.push(
                buildNotification({ content, record: notificationItem }),
            );

            if (!notificationItem.isRead) {
                numNewNotifications += 1;
            }
        }
    }

    const importNotificationIds = idsFor(...importTypes);
    if (importNotificationIds.length) {
        const notificationTableResponse = await db
            .select({
                createdAt: notificationTable.createdAt,
                isRead: notificationTable.isRead,
                notificationType: notificationTable.notificationType,
                importSlugId: conversationImportTable.slugId,
                conversationSlugId: conversationTable.slugId,
                conversationTitle: conversationContentTable.title,
                failureReason: conversationImportTable.failureReason,
                slugId: notificationTable.slugId,
            })
            .from(notificationTable)
            .leftJoin(
                notificationImportTable,
                eq(
                    notificationImportTable.notificationId,
                    notificationTable.id,
                ),
            )
            .leftJoin(
                conversationImportTable,
                eq(
                    conversationImportTable.id,
                    notificationImportTable.importId,
                ),
            )
            .leftJoin(
                conversationTable,
                eq(
                    conversationTable.id,
                    notificationImportTable.conversationId,
                ),
            )
            .leftJoin(conversationContentTable, currentConversation)
            .where(inArray(notificationTable.id, importNotificationIds));

        for (const notificationItem of notificationTableResponse) {
            if (!notificationItem.importSlugId) {
                continue;
            }

            let content: NotificationContent;

            switch (notificationItem.notificationType) {
                case "import_started":
                    content = {
                        type: "import_started",
                        routeTarget: {
                            type: "import",
                            importSlugId: notificationItem.importSlugId,
                        },
                    };
                    break;
                case "import_completed": {
                    const importCompletedRouteTarget: ImportRouteTarget = {
                        type: "import",
                        importSlugId: notificationItem.importSlugId,
                    };

                    if (notificationItem.conversationSlugId) {
                        importCompletedRouteTarget.conversationSlugId =
                            notificationItem.conversationSlugId;
                    }

                    content = {
                        type: "import_completed",
                        routeTarget: importCompletedRouteTarget,
                        conversationTitle:
                            notificationItem.conversationTitle ?? undefined,
                    };
                    break;
                }
                case "import_failed":
                    content = {
                        type: "import_failed",
                        routeTarget: {
                            type: "import",
                            importSlugId: notificationItem.importSlugId,
                        },
                        failureReason:
                            notificationItem.failureReason ?? undefined,
                    };
                    break;
                default:
                    continue;
            }

            notificationItemList.push(
                buildNotification({ content, record: notificationItem }),
            );

            if (!notificationItem.isRead) {
                numNewNotifications += 1;
            }
        }
    }

    notificationItemList.sort(
        (a, b) =>
            (notificationOrderBySlugId.get(a.slugId) ??
                Number.MAX_SAFE_INTEGER) -
            (notificationOrderBySlugId.get(b.slugId) ??
                Number.MAX_SAFE_INTEGER),
    );

    return {
        pageRows,
        nextCursor,
        notifications: {
            numNewNotifications,
            notificationList: notificationItemList,
            stickyNotificationList,
        },
    };
}

export async function getProjectNotificationRecipientIds({
    db,
    conversationId,
    excludeUserId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    excludeUserId?: string;
}): Promise<string[]> {
    const recipients = await getPrimaryDatabase(db)
        .selectDistinct({ userId: organizationMembershipTable.userId })
        .from(conversationTable)
        .innerJoin(
            projectOrganizationOwnershipTable,
            eq(
                projectOrganizationOwnershipTable.projectId,
                conversationTable.projectId,
            ),
        )
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                projectOrganizationOwnershipTable.organizationId,
            ),
        )
        .innerJoin(
            organizationMembershipTable,
            and(
                eq(
                    organizationMembershipTable.organizationId,
                    projectOrganizationOwnershipTable.organizationId,
                ),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .innerJoin(
            userTable,
            eq(userTable.id, organizationMembershipTable.userId),
        )
        .where(
            and(
                eq(conversationTable.id, conversationId),
                isNull(projectOrganizationOwnershipTable.deletedAt),
                isNull(organizationTable.deletedAt),
                activeManagementAccount(),
                excludeUserId === undefined
                    ? undefined
                    : ne(userTable.id, excludeUserId),
            ),
        );
    return recipients.map(({ userId }) => userId);
}

interface VoteNotice {
    recipientUserIds: string[];
    opinionId: number;
    opinionSlugId: string;
    opinionContent: string;
    numVotes: number;
    isSeed: boolean;
}

export interface VoteNotificationDelivery {
    userId: string;
    notification: RegularNotificationItem;
}

export type StatementVoteMilestone = {
    opinionId: number;
    opinionSlugId: string;
    contentId: number;
    numVotes: number;
} & (
    | { isSeed: true; addedVoterIds: ReadonlySet<string> }
    | { isSeed: false; authorId: string }
);

export async function createStatementVoteMilestoneNotifications({
    db,
    milestones,
    conversationId,
    conversationSlugId,
}: {
    db: PostgresTransaction;
    milestones: readonly StatementVoteMilestone[];
    conversationId: number;
    conversationSlugId: string;
}): Promise<VoteNotificationDelivery[]> {
    if (milestones.length === 0) return [];
    const contents = await db
        .select({
            id: opinionContentTable.id,
            body: opinionContentTable.content,
        })
        .from(opinionContentTable)
        .where(
            inArray(
                opinionContentTable.id,
                milestones.map(({ contentId }) => contentId),
            ),
        );
    const bodies = new Map(contents.map(({ id, body }) => [id, body]));
    const projectRecipients = milestones.some((milestone) => milestone.isSeed)
        ? await getProjectNotificationRecipientIds({ db, conversationId })
        : [];
    const notices = milestones.map((milestone) => {
        const body = bodies.get(milestone.contentId);
        if (body === undefined)
            throw new Error("Missing content for statement vote milestone");
        const recipientUserIds = milestone.isSeed
            ? projectRecipients.filter((id) => !milestone.addedVoterIds.has(id))
            : [milestone.authorId];
        return {
            recipientUserIds,
            opinionId: milestone.opinionId,
            opinionSlugId: milestone.opinionSlugId,
            opinionContent: body,
            numVotes: milestone.numVotes,
            isSeed: milestone.isSeed,
        };
    });
    return await createVoteNotifications({
        db,
        conversationId,
        conversationSlugId,
        notices,
    });
}

const notificationBatchSize = 1000;
const notificationFields = {
    id: notificationTable.id,
    userId: notificationTable.userId,
    slugId: notificationTable.slugId,
    createdAt: notificationTable.createdAt,
    isRead: notificationTable.isRead,
};

export async function createVoteNotifications({
    db,
    conversationId,
    conversationSlugId,
    notices,
}: {
    db: PostgresTransaction;
    conversationId: number;
    conversationSlugId: string;
    notices: VoteNotice[];
}): Promise<VoteNotificationDelivery[]> {
    const deliveries: VoteNotificationDelivery[] = [];
    const pending = new Map<
        string,
        {
            userId: string;
            opinionId: number;
            content: Extract<NotificationContent, { type: "opinion_vote" }>;
        }
    >();
    async function insertBatch() {
        const records = await db
            .insert(notificationTable)
            .values(
                Array.from(pending, ([slugId, { userId, content }]) => ({
                    userId,
                    slugId,
                    notificationType: content.type,
                })),
            )
            .returning(notificationFields);
        const details = records.map((record) => {
            const notice = pending.get(record.slugId);
            if (!notice) throw new Error("Missing vote notification");
            const { opinionId, content } = notice;
            deliveries.push({
                userId: record.userId,
                notification: buildNotification({ content, record }),
            });
            return {
                notificationId: record.id,
                opinionId,
                conversationId,
                numVotes: content.numVotes,
                isSeed: content.isSeed,
            };
        });
        await db.insert(notificationOpinionVoteTable).values(details);
        pending.clear();
    }
    for (const {
        recipientUserIds,
        opinionId,
        opinionSlugId,
        opinionContent,
        numVotes,
        isSeed,
    } of notices) {
        const content: NotificationContent = {
            type: "opinion_vote",
            message: useCommonPost().createCompactHtmlBody(opinionContent),
            routeTarget: { type: "opinion", conversationSlugId, opinionSlugId },
            numVotes,
            isSeed,
        };
        for (const userId of recipientUserIds) {
            const slugId = generateRandomSlugId();
            if (pending.has(slugId))
                throw new Error("Duplicate notification slug");
            pending.set(slugId, { userId, opinionId, content });
            if (pending.size === notificationBatchSize) await insertBatch();
        }
    }
    if (pending.size > 0) await insertBatch();
    return deliveries;
}

interface CreateOpinionNotificationsProps {
    db: PostgresJsDatabase;
    recipientUserIds: string[];
    opinionAuthorId: string;
    opinionId: number;
    conversationId: number;
    conversationSlugId: string;
    opinionSlugId: string;
    opinionContent: string;
    username: string;
    realtimeSSEManager?: Pick<RealtimeSSEManager, "broadcastToUser">;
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
}: CreateOpinionNotificationsProps): Promise<void> {
    const content: NotificationContent = {
        type: "new_opinion",
        message: useCommonPost().createCompactHtmlBody(opinionContent),
        username,
        routeTarget: {
            type: "opinion",
            conversationSlugId,
            opinionSlugId,
        },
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
                            slugId: generateRandomSlugId(),
                            notificationType: content.type,
                        })),
                    )
                    .returning(notificationFields);
                await tx.insert(notificationNewOpinionTable).values(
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
            // Isolate a deleted recipient or slug collision only on confirmed rollback.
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
                event: { event: "application_error", failure: "notificationBatch" },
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
                    event: { event: "application_error", failure: "notificationBroadcast" },
                    error,
                });
            }
        }
    }
    for (let i = 0; i < recipientUserIds.length; i += notificationBatchSize)
        await sendBatch(recipientUserIds.slice(i, i + notificationBatchSize));
}
