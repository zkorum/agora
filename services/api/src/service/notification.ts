import {
    conversationTable,
    conversationContentTable,
    conversationImportTable,
    emailTable,
    notificationNewOpinionTable,
    notificationContributionDecisionTable,
    notificationOpinionVoteTable,
    notificationExportTable,
    notificationImportTable,
    opinionContentTable,
    opinionModerationTable,
    opinionTable,
    notificationTable,
    participantModerationTable as moderation,
    projectContentTable,
    projectTable,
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
    count,
    desc,
    eq,
    exists,
    gt,
    ilike,
    isNotNull,
    lte,
    inArray,
    isNull,
    lt,
    ne,
    notExists,
    notLike,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { literalSearch } from "./explore/directory.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { useCommonPost } from "./common.js";
import {
    decisionTargets,
    readDecisionTargets,
} from "./notificationDecision.js";
import { legacyStatementPrefix } from "./legacyStatementNotification.js";
import {
    readInboxEvents,
    acknowledgeInboxEvents,
    unreadEventCount,
} from "./inboxEvents.js";
import {
    inboxInvitations,
    matchingSummaries,
    selectInboxCategories,
    unreadUpdates,
} from "./inboxCategories.js";
import { getProjectIdsWithCapability } from "./projectAccess.js";
import {
    acknowledgeSummaries,
    inboxSources,
    inboxTitleMatch,
    readInboxSummaries,
    unreadSummaryCount,
} from "./inboxSummary.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { httpErrors } from "@fastify/sensible";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { generateRandomSlugId } from "@/crypto.js";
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
            : and(
                  ne(notificationTable.notificationType, "security_add_email"),
                  or(
                      ne(notificationTable.notificationType, "new_opinion"),
                      notLike(
                          notificationTable.slugId,
                          `${legacyStatementPrefix}%`,
                      ),
                  ),
              ),
    );
}

type MarkNotificationsAsReadProps = {
    db: PostgresJsDatabase;
    userId: string;
} & (
    | {
          scope: "inbox";
          row?: z.infer<typeof Dto.markInboxReadRequest>;
          selection?: z.infer<typeof Dto.inboxSelection>;
      }
    | { scope: "legacy"; notificationSlugIds: readonly string[] }
);

export async function markNotificationsAsRead(
    input: MarkNotificationsAsReadProps,
) {
    const { db, userId, scope } = input;
    try {
        const primary = getPrimaryDatabase(db);
        if (input.scope === "inbox") {
            const row = input.row;
            await primary.transaction(
                async (tx) => {
                    const selection = input.selection;
                    if (selection?.category === "action") return;
                    if (selection || row?.slugId.startsWith("event:")) {
                        await acknowledgeInboxEvents({
                            tx,
                            userId,
                            selection,
                            slugId: row?.slugId,
                        });
                        if (row) return;
                    }
                    if (
                        selection?.category !== "personal" &&
                        (!row || row.slugId.includes(":"))
                    )
                        await acknowledgeSummaries({
                            tx,
                            userId,
                            row,
                            selection,
                        });
                    if (selection?.category === "projects") return;
                    const selected =
                        selection &&
                        (selection.projectSlugId ||
                            selection.conversationSlugId)
                            ? inboxSearchFilter({
                                  tx,
                                  userId,
                                  projectIds: await getProjectIdsWithCapability(
                                      {
                                          db: tx,
                                          userId,
                                          capability: "conversation_moderate",
                                      },
                                  ),
                                  ...selection,
                                  searchTypes: [],
                              })
                            : undefined;
                    if (!row?.slugId.includes(":"))
                        await tx
                            .update(notificationTable)
                            .set({ isRead: true })
                            .where(
                                and(
                                    regularNotificationFilter({
                                        db: tx,
                                        userId,
                                        scope: "inbox",
                                    }),
                                    eq(notificationTable.isRead, false),
                                    selected,
                                    row
                                        ? eq(
                                              notificationTable.slugId,
                                              row.slugId,
                                          )
                                        : undefined,
                                ),
                            );
                },
                { isolationLevel: "repeatable read" },
            );
            return;
        }
        await primary
            .update(notificationTable)
            .set({
                isRead: true,
            })
            .where(
                and(
                    regularNotificationFilter({ db: primary, userId, scope }),
                    inArray(
                        notificationTable.slugId,
                        input.notificationSlugIds,
                    ),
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

type InboxRequest = z.infer<typeof Dto.fetchInboxRequest>;

function personalFilter(filter: InboxRequest["filter"]) {
    const type = notificationTable.notificationType;
    switch (filter) {
        case "moderation":
            return inArray(type, [
                "participant_moderation",
                "contribution_decision",
            ]);
        case "jobs":
            return inArray(type, [...exportTypes, ...importTypes]);
        case "votes":
            return eq(type, "opinion_vote");
        case "followUps":
            return eq(type, "follow_up_published");
        case "contributions":
            return eq(type, "new_opinion");
        case "milestones":
            return sql`false`;
    }
}

export async function getInbox({
    db,
    userId,
    badgeOnly = false,
    lastSlugId,
    unreadOnly = false,
    search,
    filter,
    searchTypes = [],
    category,
    projectSlugId,
    conversationSlugId,
}: Omit<GetNotificationsProps, "lastSlugId"> &
    z.infer<typeof Dto.fetchInboxRequest>): Promise<
    z.infer<typeof Dto.fetchInboxResponse>
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const invitations =
                category || badgeOnly
                    ? await inboxInvitations({ db: tx, userId })
                    : [];
            const expiresAt = invitations.reduce(
                (earliest, item) =>
                    Math.min(earliest, Date.parse(item.expiresAt)),
                Infinity,
            );
            function refreshAfterMs(now: number | undefined) {
                return now !== undefined && Number.isFinite(expiresAt)
                    ? Math.min(
                          2_000_000_000,
                          Math.max(1000, Math.ceil(expiresAt - now)),
                      )
                    : undefined;
            }
            if (badgeOnly) {
                const projectIds = await getProjectIdsWithCapability({
                    db: tx,
                    userId,
                    capability: "conversation_moderate",
                });
                const scope = { tx, userId, projectIds };
                const summaries = await unreadSummaryCount(scope);
                const events = await unreadEventCount(scope);
                const personal = await readNotificationPage({
                    db: tx,
                    userId,
                    scope: "inbox",
                    lastSlugId: undefined,
                    personalLimit: 0,
                });
                return {
                    unreadCount:
                        personal.unreadCount +
                        summaries +
                        events +
                        invitations.length,
                    stickyNotificationList:
                        personal.notifications.stickyNotificationList,
                    notificationList: [],
                    refreshAfterMs: refreshAfterMs(personal.now),
                };
            }
            const { projectIds, summaries } = await readInboxSummaries({
                tx,
                userId,
                search,
            });
            const cursor = parseInboxCursor(lastSlugId);
            const selection = {
                category,
                filter,
                unreadOnly,
                projectSlugId,
                conversationSlugId,
                search,
                searchTypes,
                lastSlugId,
            };
            const searchFilter = and(
                personalFilter(filter),
                search
                    ? inboxSearchFilter({
                          tx,
                          userId,
                          projectIds,
                          search,
                          searchTypes,
                      })
                    : undefined,
                projectSlugId || conversationSlugId
                    ? inboxSearchFilter({
                          tx,
                          userId,
                          projectIds,
                          projectSlugId,
                          conversationSlugId,
                          searchTypes: [],
                      })
                    : undefined,
            );
            const personalPage =
                !category || category === "personal" || category === "all";
            const { notifications, pageRows, unreadCount, now } =
                await readNotificationPage({
                    db: tx,
                    userId,
                    lastSlugId: personalPage ? lastSlugId : undefined,
                    scope: "inbox",
                    unreadOnly,
                    searchFilter,
                    personalLimit:
                        category === "all" ? 4 : personalPage ? 21 : 0,
                    cursor,
                });
            const events = category
                ? await readInboxEvents({
                      tx,
                      userId,
                      projectIds,
                      page: search
                          ? undefined
                          : {
                                projectSlugId,
                                conversationSlugId,
                                lastSlugId,
                                cursor,
                            },
                  })
                : [];
            const matching = matchingSummaries({ summaries, selection });
            const categories = category
                ? selectInboxCategories({
                      events,
                      selection,
                      matching,
                      invitations,
                      personalLength: pageRows.length,
                      personalUnread: searchFilter
                          ? await countMatchingPersonal({
                                db: tx,
                                userId,
                                searchFilter,
                            })
                          : unreadCount,
                  })
                : undefined;
            if (category === "all") pageRows.splice(3);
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
            const other = alias(moderation, "overlapping_restriction");
            const notices = noticeIds.length
                ? await tx
                      .select({
                          id: notificationTable.id,
                          lifted: moderation.liftNotificationId,
                          remaining: sql<"all" | "contributions" | null>`${tx
                              .select({ restriction: other.restriction })
                              .from(other)
                              .where(
                                  and(
                                      eq(
                                          notificationTable.id,
                                          moderation.liftNotificationId,
                                      ),
                                      eq(other.userId, userId),
                                      eq(other.projectId, moderation.projectId),
                                      ne(
                                          other.projectWide,
                                          moderation.projectWide,
                                      ),
                                      isNotNull(other.restriction),
                                      lte(other.createdAt, moderation.liftedAt),
                                      or(
                                          isNull(other.liftedAt),
                                          gt(
                                              other.liftedAt,
                                              moderation.liftedAt,
                                          ),
                                      ),
                                  ),
                              )
                              .limit(1)}`,
                          restriction: moderation.restriction,
                          projectWide: moderation.projectWide,
                          conversationSlugId: conversationTable.slugId,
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
            const destinations: Parameters<
                typeof inboxSources
            >[0]["destinations"] = [];
            const personal = pageRows.flatMap((row): InboxRow[] => {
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
                    destinations.push({
                        slugId: row.slugId,
                        conversationSlugId: notice.conversationSlugId,
                        projectWide: notice.projectWide,
                    });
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
                            remainingRestriction:
                                notice.lifted === row.id && notice.remaining
                                    ? notice.projectWide
                                        ? "activities"
                                        : notice.remaining
                                    : undefined,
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
            const bySlug = new Map(personal.map((item) => [item.slugId, item]));
            const entries = [
                ...[
                    ...(categories?.events ?? []),
                    ...(categories?.summaries ?? matching),
                ].flatMap(({ item }) => {
                    const time = Date.parse(item.createdAt);
                    if (
                        cursor &&
                        (time > cursor.time ||
                            (time === cursor.time &&
                                !cursor.id &&
                                item.slugId >= cursor.slug))
                    )
                        return [];
                    return [{ item, time, id: 0, slug: item.slugId }];
                }),
                ...pageRows.map((row) => ({
                    item: bySlug.get(row.slugId),
                    time: row.createdAt.getTime(),
                    id: row.id,
                    slug: row.slugId,
                })),
            ].sort(
                (a, b) =>
                    b.time - a.time ||
                    b.id - a.id ||
                    (a.slug < b.slug ? 1 : -1),
            );
            let previewPersonal = 0;
            const page =
                category === "all"
                    ? entries.filter(
                          ({ item }) =>
                              item?.type === "activity_summary" ||
                              (item?.type === "inbox_event" &&
                                  item.category === "projects") ||
                              ++previewPersonal <= 3,
                      )
                    : categories && category !== "personal"
                      ? entries
                      : entries.slice(0, 20);
            const end = page.at(-1);
            const nextCursor =
                category === "all"
                    ? undefined
                    : categories && category !== "personal"
                      ? categories.nextCursor
                      : end && entries.length > page.length
                        ? `${String(end.time)}:${String(end.id)}:${end.slug}`
                        : undefined;
            const notificationList = page.flatMap((row) =>
                row.item ? [row.item] : [],
            );
            for (const item of notificationList) {
                if (item.type === "activity_summary") {
                    destinations.push({
                        slugId: item.slugId,
                        conversationSlugId: item.conversationSlugId,
                    });
                } else if (
                    item.type === "import_completed" &&
                    item.routeTarget.conversationSlugId
                ) {
                    destinations.push({
                        slugId: item.slugId,
                        conversationSlugId: item.routeTarget.conversationSlugId,
                    });
                } else if ("target" in item && item.target) {
                    destinations.push({
                        slugId: item.slugId,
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
                        slugId: item.slugId,
                        conversationSlugId: item.routeTarget.conversationSlugId,
                        target: item,
                    });
                }
            }
            const shown = new Set(notificationList.map((item) => item.slugId));
            const suggestions =
                search &&
                category &&
                !lastSlugId &&
                !projectSlugId &&
                !conversationSlugId
                    ? await inboxSuggestions({
                          tx,
                          userId,
                          projectIds,
                          search,
                          summaries,
                          events,
                      })
                    : undefined;
            const sources = await inboxSources({
                tx,
                projectIds,
                destinations: destinations.filter((d) => shown.has(d.slugId)),
            });
            return {
                suggestions,
                refreshAfterMs: refreshAfterMs(now),
                sources: [
                    ...sources,
                    ...events.flatMap((e) =>
                        shown.has(e.item.slugId) && e.source ? [e.source] : [],
                    ),
                ],
                ...(categories
                    ? {
                          counts: categories.counts,
                          projectPreviews: categories.projectPreviews,
                          moreCategories: categories.moreCategories,
                          invitations: categories.invitations,
                      }
                    : {}),
                unreadCount:
                    unreadCount +
                    unreadUpdates(events) +
                    (categories
                        ? categories.invitationCount +
                          new Set(
                              summaries
                                  .filter((s) => s.item.kind === "review")
                                  .map((s) => s.projectSlugId),
                          ).size
                        : 0) +
                    summaries.filter(
                        ({ item }) =>
                            !item.isRead &&
                            (!categories || item.kind !== "review"),
                    ).length,
                notificationList,
                stickyNotificationList: notifications.stickyNotificationList,
                nextCursor,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function inboxSuggestions({
    tx,
    userId,
    projectIds,
    search,
    summaries,
    events,
}: {
    tx: PostgresTransaction;
    userId: string;
    projectIds: number[];
    search: string;
    summaries: Awaited<ReturnType<typeof readInboxSummaries>>["summaries"];
    events: Awaited<ReturnType<typeof readInboxEvents>>;
}) {
    const personal = personalInboxRows({ db: tx, userId });
    const n = notificationTable;
    const vote = notificationOpinionVoteTable;
    const opinion = notificationNewOpinionTable;
    const exp = notificationExportTable;
    const imp = notificationImportTable;
    const history = tx
        .select({
            id: sql<number>`coalesce(${n.followUpConversationId},${vote.conversationId},${opinion.conversationId},${exp.conversationId},${imp.conversationId},${moderation.conversationId})`,
        })
        .from(n)
        .innerJoin(personal, eq(personal.id, n.id))
        .leftJoin(vote, eq(vote.notificationId, n.id))
        .leftJoin(opinion, eq(opinion.notificationId, n.id))
        .leftJoin(exp, eq(exp.notificationId, n.id))
        .leftJoin(
            imp,
            and(
                eq(imp.notificationId, n.id),
                eq(n.notificationType, "import_completed"),
            ),
        )
        .leftJoin(
            moderation,
            and(
                eq(moderation.projectWide, false),
                or(
                    eq(moderation.notificationId, n.id),
                    eq(moderation.liftNotificationId, n.id),
                ),
            ),
        )
        .where(and(eq(personal.rank, 1), legacyOpinionFilter(tx)));
    const pattern = literalSearch(search);
    const title = conversationContentTable.title;
    const projectTitle = projectContentTable.title;
    const match = or(ilike(title, pattern), ilike(projectTitle, pattern));
    const decisions = decisionTargets({
        tx,
        userId,
        filter: match ?? sql`false`,
    });
    const activities = await tx
        .select({
            projectTitle,
            projectSlugId: projectTable.slugId,
            conversationTitle: title,
            conversationSlugId: conversationTable.slugId,
            conversationType: conversationTable.conversationType,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(projectContentTable, activeProjectContent)
        .where(
            and(
                publishedConversation,
                match,
                or(
                    eq(projectTable.directoryVisibility, "listed"),
                    inArray(projectTable.id, projectIds),
                ),
                or(
                    inArray(conversationTable.id, history),
                    inArray(conversationTable.slugId, [
                        ...new Set(
                            summaries
                                .filter((s) => s.matchesSearch)
                                .map((s) => s.item.conversationSlugId),
                        ),
                    ]),
                    ...decisions.map(({ query }) => {
                        const targets = query.as("inbox_decisions");
                        return inArray(
                            conversationTable.slugId,
                            tx
                                .select({ slug: targets.conversationSlugId })
                                .from(targets),
                        );
                    }),
                ),
            ),
        )
        .orderBy(
            desc(sql`lower(${title})=lower(${search})`),
            desc(sql`lower(${projectTitle})=lower(${search})`),
            desc(ilike(title, pattern)),
            title,
            conversationTable.id,
        )
        .limit(12);
    const query = search.toLowerCase();
    const suggestions = new Map<
        string,
        NonNullable<
            z.infer<typeof Dto.fetchInboxResponse>["suggestions"]
        >[number]
    >();
    for (const source of [
        ...activities,
        ...events.flatMap((e) => (e.source ? [e.source] : [])),
    ]) {
        const {
            projectSlugId,
            projectTitle,
            conversationSlugId,
            conversationTitle,
        } = source;
        if (
            !projectTitle.toLowerCase().includes(query) &&
            !conversationTitle?.toLowerCase().includes(query)
        )
            continue;
        const key = conversationSlugId ?? projectSlugId;
        if (!suggestions.has(key))
            suggestions.set(key, {
                projectSlugId,
                projectTitle,
                conversationSlugId,
                conversationTitle,
                conversationType:
                    "conversationType" in source
                        ? source.conversationType
                        : undefined,
            });
    }
    return [...suggestions.values()].slice(0, 12);
}

function parseInboxCursor(value?: string) {
    const match = value?.match(/^(\d{1,15}):(\d{1,10}):(.+)$/);
    if (!match?.[3]) return;
    return { time: Number(match[1]), id: Number(match[2]), slug: match[3] };
}

function inboxSearchFilter({
    tx,
    userId,
    projectIds,
    search,
    searchTypes,
    projectSlugId,
    conversationSlugId,
}: {
    tx: PostgresTransaction;
    userId: string;
    projectIds: number[];
    search?: string;
    projectSlugId?: string;
    conversationSlugId?: string;
    searchTypes: NonNullable<InboxRequest["searchTypes"]>;
}) {
    const title = and(
        projectSlugId ? eq(projectTable.slugId, projectSlugId) : undefined,
        conversationSlugId
            ? eq(conversationTable.slugId, conversationSlugId)
            : undefined,
        projectSlugId || conversationSlugId
            ? or(
                  eq(projectTable.directoryVisibility, "listed"),
                  inArray(projectTable.id, projectIds),
              )
            : undefined,
        search ? inboxTitleMatch({ search, projectIds }) : undefined,
    );
    const matchingActivities = tx
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(projectContentTable, activeProjectContent)
        .where(and(publishedConversation, title));
    const n = notificationTable;
    const decisionKinds = (
        ["approved", "rejected", "moved", "restored"] as const
    ).filter((kind) => searchTypes.includes(kind));
    const decisions = decisionTargets({
        tx,
        userId,
        filter:
            or(
                title,
                inArray(
                    notificationContributionDecisionTable.decision,
                    decisionKinds,
                ),
            ) ?? sql`false`,
    });
    const direct = (
        [
            "participant_moderation",
            "opinion_vote",
            "follow_up_published",
            ...exportTypes,
            ...importTypes,
        ] as const
    ).filter((type) => searchTypes.includes(type));
    return or(
        inArray(n.notificationType, direct),
        searchTypes.includes("new_statements")
            ? eq(n.notificationType, "new_opinion")
            : undefined,
        inArray(n.followUpConversationId, matchingActivities),
        ...[
            notificationExportTable,
            notificationImportTable,
            notificationOpinionVoteTable,
            notificationNewOpinionTable,
        ].map((detail) =>
            and(
                detail === notificationImportTable
                    ? eq(n.notificationType, "import_completed")
                    : undefined,
                inArray(
                    n.id,
                    tx
                        .select({ id: detail.notificationId })
                        .from(detail)
                        .where(
                            inArray(detail.conversationId, matchingActivities),
                        ),
                ),
            ),
        ),
        exists(
            tx
                .select({ id: moderation.decisionSlugId })
                .from(moderation)
                .where(
                    and(
                        or(
                            eq(moderation.notificationId, n.id),
                            eq(moderation.liftNotificationId, n.id),
                        ),
                        inArray(moderation.conversationId, matchingActivities),
                        conversationSlugId
                            ? eq(moderation.projectWide, false)
                            : undefined,
                    ),
                ),
        ),
        ...decisions.map(({ query }) => {
            const targets = query.as("inbox_decisions");
            return inArray(
                n.slugId,
                tx.select({ slug: targets.slug }).from(targets),
            );
        }),
    );
}

function personalInboxRows({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    const n = notificationTable;
    const vote = notificationOpinionVoteTable;
    const exp = notificationExportTable;
    const imp = notificationImportTable;
    return db
        .select({
            id: n.id,
            isRead: n.isRead,
            createdAt: n.createdAt,
            rank: sql<number>`row_number() over (partition by ${vote.opinionId}, ${exp.exportSlugId}, ${imp.importId},
            case when ${vote.opinionId} is null and ${exp.exportSlugId} is null and ${imp.importId} is null then ${n.id} end
            order by ${n.id} desc)`.as("inbox_rank"),
        })
        .from(n)
        .leftJoin(vote, eq(vote.notificationId, n.id))
        .leftJoin(exp, eq(exp.notificationId, n.id))
        .leftJoin(imp, eq(imp.notificationId, n.id))
        .where(
            and(
                regularNotificationFilter({ db, userId, scope: "inbox" }),
                or(isNull(vote.isSeed), eq(vote.isSeed, false)),
            ),
        )
        .as("personal_inbox");
}

async function countMatchingPersonal({
    db,
    userId,
    searchFilter,
}: {
    db: PostgresTransaction;
    userId: string;
    searchFilter: SQL;
}) {
    const personal = personalInboxRows({ db, userId });
    const [row] = await db
        .select({ total: count() })
        .from(notificationTable)
        .innerJoin(personal, eq(personal.id, notificationTable.id))
        .where(
            and(
                eq(personal.rank, 1),
                eq(personal.isRead, false),
                searchFilter,
                legacyOpinionFilter(db),
            ),
        );
    return row.total;
}

async function readNotificationPage({
    db,
    userId,
    lastSlugId,
    scope,
    cursor,
    unreadOnly,
    searchFilter,
    personalLimit,
}: GetNotificationsProps & {
    scope: NotificationScope;
    cursor?: ReturnType<typeof parseInboxCursor>;
    unreadOnly?: boolean;
    searchFilter?: SQL;
    personalLimit?: number;
}) {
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

    const lastCursor = cursor
        ? { createdAt: new Date(cursor.time), id: cursor.id }
        : await getNotificationSlugIdLastCursor({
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

    const personal = personalInboxRows({ db, userId });
    const totals =
        scope === "inbox"
            ? await db
                  .select({
                      value: count(),
                      now: sql<number>`extract(epoch from clock_timestamp()) * 1000`.mapWith(
                          Number,
                      ),
                  })
                  .from(personal)
                  .where(and(eq(personal.rank, 1), eq(personal.isRead, false)))
            : [];
    const unreadCount = totals.at(0)?.value ?? 0;
    const now = totals.at(0)?.now;
    const pageNotificationRows =
        personalLimit === 0
            ? []
            : await db
                  .select({
                      id: notificationTable.id,
                      slugId: notificationTable.slugId,
                      type: notificationTable.notificationType,
                      followUpConversationId:
                          notificationTable.followUpConversationId,
                      createdAt: notificationTable.createdAt,
                      isRead: notificationTable.isRead,
                  })
                  .from(notificationTable)
                  .where(
                      and(
                          scope === "inbox"
                              ? inArray(
                                    notificationTable.id,
                                    db
                                        .select({ id: personal.id })
                                        .from(personal)
                                        .where(
                                            and(
                                                eq(personal.rank, 1),
                                                unreadOnly
                                                    ? eq(personal.isRead, false)
                                                    : undefined,
                                            ),
                                        ),
                                )
                              : regularNotificationFilter({
                                    db,
                                    userId,
                                    scope,
                                }),
                          cursorFilter,
                          searchFilter,
                          searchFilter ? legacyOpinionFilter(db) : undefined,
                      ),
                  )
                  .orderBy(
                      desc(notificationTable.createdAt),
                      desc(notificationTable.id),
                  )
                  .limit(personalLimit ?? fetchLimit + 1);
    const pageRows =
        scope === "inbox"
            ? pageNotificationRows
            : pageNotificationRows.slice(0, fetchLimit);
    const nextCursor =
        pageNotificationRows.length > fetchLimit
            ? pageRows.at(-1)?.slugId
            : undefined;

    if (pageRows.length === 0) {
        return {
            now,
            unreadCount,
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
        now,
        pageRows,
        nextCursor,
        unreadCount,
        notifications: {
            numNewNotifications,
            notificationList: notificationItemList,
            stickyNotificationList,
        },
    };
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

export interface StatementVoteMilestone {
    opinionId: number;
    opinionSlugId: string;
    contentId: number;
    numVotes: number;
    isSeed: false;
    authorId: string;
}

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
    const notices = milestones.map((milestone) => {
        const body = bodies.get(milestone.contentId);
        if (body === undefined)
            throw new Error("Missing content for statement vote milestone");
        const recipientUserIds = [milestone.authorId];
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
