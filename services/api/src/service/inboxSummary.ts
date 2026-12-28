import {
    and,
    count,
    countDistinct,
    eq,
    exists,
    gt,
    ilike,
    inArray,
    isNotNull,
    isNull,
    max,
    ne,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import type { z } from "zod";
import { alias } from "drizzle-orm/pg-core";
import type { Dto } from "@/shared/types/dto.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationTable as activity,
    conversationContentTable as content,
    conversationInboxTable as inbox,
    gatheringResponseSubmissionTable,
    gatheringResponseTable,
    inboxContributionTable as change,
    inboxReceiptTable as receipt,
    opinionModerationTable,
    opinionSubmissionTable,
    opinionTable,
    prioritizationItemSubmissionTable,
    projectContentTable,
    projectPublicSlugTable as address,
    projectTable,
    rankingItemTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { getProjectIdsWithCapability } from "./projectAccess.js";
import { literalSearch } from "./explore/directory.js";

type Page = z.infer<typeof Dto.fetchInboxResponse>;
type Summary = Extract<
    Page["notificationList"][number],
    { type: "activity_summary" }
>;
interface Scope {
    tx: PostgresTransaction;
    userId: string;
}
type Receipt = typeof receipt.$inferInsert;

export function inboxTitleMatch({
    search,
    projectIds,
}: {
    search: string;
    projectIds: number[];
}) {
    const pattern = literalSearch(search);
    return or(
        ilike(content.title, pattern),
        and(
            or(
                eq(projectTable.directoryVisibility, "listed"),
                inArray(projectTable.id, projectIds),
            ),
            ilike(projectContentTable.title, pattern),
        ),
    );
}

const activeAuthor = and(
    eq(userTable.isDeleted, false),
    isNull(userTable.authRestrictedAt),
);
type Submission =
    | typeof opinionSubmissionTable
    | typeof gatheringResponseSubmissionTable
    | typeof prioritizationItemSubmissionTable;
type Contribution =
    | typeof opinionTable
    | typeof gatheringResponseTable
    | typeof rankingItemTable;

function visibleContribution({
    tx,
    table,
    userId,
}: Scope & { table: Contribution }) {
    return and(
        ne(table.authorId, userId),
        activeAuthor,
        isNull(table.deletedAt),
        isNull(table.accountHiddenAt),
        isNotNull(table.currentContentId),
        "isSeed" in table ? eq(table.isSeed, false) : undefined,
        "moderation" in table
            ? isNull(table.moderation)
            : notExists(
                  tx
                      .select({ id: opinionModerationTable.id })
                      .from(opinionModerationTable)
                      .where(
                          and(
                              eq(
                                  opinionModerationTable.opinionId,
                                  opinionTable.id,
                              ),
                              isNull(opinionModerationTable.deletedAt),
                          ),
                      ),
              ),
    );
}

export async function unreadSummaryCount({
    tx,
    userId,
    projectIds,
}: Scope & { projectIds: number[] }) {
    if (!projectIds.length) return 0;
    const milestone = alias(receipt, "milestone_read");
    function pending(table: Submission) {
        return exists(
            tx
                .select({ id: table.id })
                .from(table)
                .innerJoin(userTable, eq(userTable.id, table.authorId))
                .where(
                    and(
                        eq(table.conversationId, activity.id),
                        eq(table.status, "pending"),
                        activeAuthor,
                    ),
                ),
        );
    }
    function unread(table: Contribution) {
        return exists(
            tx
                .select({ id: change.conversationId })
                .from(change)
                .innerJoin(
                    table,
                    and(
                        eq(table.conversationId, change.conversationId),
                        eq(table.slugId, change.contributionSlugId),
                    ),
                )
                .innerJoin(userTable, eq(userTable.id, table.authorId))
                .where(
                    and(
                        eq(change.conversationId, activity.id),
                        gt(
                            change.revision,
                            sql`coalesce(${receipt.revision},0)`,
                        ),
                        visibleContribution({ tx, userId, table }),
                    ),
                ),
        );
    }
    const reviews = or(
        pending(opinionSubmissionTable),
        pending(gatheringResponseSubmissionTable),
        pending(prioritizationItemSubmissionTable),
    );
    const contributions = or(
        unread(opinionTable),
        unread(gatheringResponseTable),
        unread(rankingItemTable),
    );
    const [totals] = await tx
        .select({
            reviews: countDistinct(
                sql`case when ${reviews} then ${activity.projectId} end`,
            ),
            contributions: count(
                sql`case when ${contributions} then ${activity.id} end`,
            ),
            milestones: count(
                sql`case when ${inbox.milestoneAt} is not null and ${inbox.milestone} > coalesce(${milestone.revision},0) then ${activity.id} end`,
            ),
        })
        .from(activity)
        .innerJoin(projectTable, eq(projectTable.id, activity.projectId))
        .innerJoin(projectContentTable, activeProjectContent)
        .leftJoin(inbox, eq(inbox.conversationId, activity.id))
        .leftJoin(
            receipt,
            and(
                eq(receipt.conversationId, activity.id),
                eq(receipt.userId, userId),
                eq(receipt.kind, "contributions"),
            ),
        )
        .leftJoin(
            milestone,
            and(
                eq(milestone.conversationId, activity.id),
                eq(milestone.userId, userId),
                eq(milestone.kind, "milestone"),
            ),
        )
        .where(
            and(inArray(activity.projectId, projectIds), publishedConversation),
        );
    return totals.reviews + totals.contributions + totals.milestones;
}

export async function readInboxSummaries({
    tx,
    userId,
    search,
}: Scope & { search?: string }) {
    const projectIds = await getProjectIdsWithCapability({
        db: tx,
        userId,
        capability: "conversation_moderate",
    });
    const summaries: {
        item: Summary;
        projectSlugId: string;
        position: Receipt;
        matchesSearch: boolean;
    }[] = [];
    if (!projectIds.length) return { projectIds, summaries };
    const activities = await tx
        .select({
            id: activity.id,
            projectSlugId: projectTable.slugId,
            conversationSlugId: activity.slugId,
            conversationTitle: content.title,
            conversationType: activity.conversationType,
            milestone: inbox.milestone,
            milestoneAt: inbox.milestoneAt,
            matchesSearch: search
                ? sql<boolean>`${inboxTitleMatch({ search, projectIds })}`
                : sql<boolean>`true`,
        })
        .from(activity)
        .innerJoin(content, eq(content.id, activity.currentContentId))
        .innerJoin(projectTable, eq(projectTable.id, activity.projectId))
        .innerJoin(projectContentTable, activeProjectContent)
        .leftJoin(inbox, eq(inbox.conversationId, activity.id))
        .where(
            and(inArray(activity.projectId, projectIds), publishedConversation),
        );
    if (!activities.length) return { projectIds, summaries };
    const ids = activities.map((a) => a.id);
    const positions = await tx
        .select()
        .from(receipt)
        .where(
            and(
                eq(receipt.userId, userId),
                inArray(receipt.conversationId, ids),
            ),
        );
    const reads = new Map(
        positions.map((p) => [
            `${p.kind}:${String(p.conversationId)}`,
            p.revision,
        ]),
    );
    const byId = new Map(activities.map((a) => [a.id, a]));
    function add({
        id,
        kind,
        revision,
        date,
        count,
        updatedCount = 0,
        username,
        contributionSlugId,
    }: {
        id: number;
        kind: Summary["kind"];
        revision: number;
        date: Date;
        count: number;
        updatedCount?: number;
        username?: string;
        contributionSlugId?: string;
    }) {
        const a = byId.get(id);
        if (!a) return;
        const previousRevision = reads.get(`${kind}:${String(id)}`) ?? 0;
        summaries.push({
            projectSlugId: a.projectSlugId,
            matchesSearch: a.matchesSearch,
            item: {
                type: "activity_summary",
                kind,
                slugId: `${kind}:${a.conversationSlugId}`,
                createdAt: date.toISOString(),
                conversationSlugId: a.conversationSlugId,
                conversationTitle: a.conversationTitle,
                conversationType: a.conversationType,
                count,
                updatedCount,
                username,
                contributionSlugId,
                version: String(revision),
                isRead: revision <= previousRevision,
            },
            position: {
                userId,
                conversationId: id,
                kind,
                revision,
                previousRevision,
            },
        });
    }
    for (const a of activities)
        if (a.milestone && a.milestoneAt)
            add({
                id: a.id,
                kind: "milestone",
                revision: a.milestone,
                count: a.milestone,
                date: a.milestoneAt,
            });
    async function pending(table: Submission) {
        return await tx
            .select({
                id: table.conversationId,
                count: count(),
                revision: max(table.id),
                date: max(table.updatedAt),
            })
            .from(table)
            .innerJoin(userTable, eq(userTable.id, table.authorId))
            .where(
                and(
                    inArray(table.conversationId, ids),
                    eq(table.status, "pending"),
                    activeAuthor,
                ),
            )
            .groupBy(table.conversationId);
    }
    const queues = await Promise.all([
        pending(opinionSubmissionTable),
        pending(gatheringResponseSubmissionTable),
        pending(prioritizationItemSubmissionTable),
    ]);
    for (const row of queues.flat())
        if (row.date && row.revision)
            add({
                ...row,
                kind: "review",
                date: row.date,
                revision: row.revision,
            });

    async function contributions(table: Contribution) {
        const unread = sql<boolean>`${change.revision} > coalesce(${receipt.revision},0)`;
        const start = sql`case when ${unread} then coalesce(${receipt.revision},0) else coalesce(${receipt.previousRevision},0) end`;
        return await tx
            .select({
                id: change.conversationId,
                revision: max(change.revision),
                date: max(change.updatedAt),
                total: count(),
                added: sql<number>`count(*) filter (where ${change.createdRevision} > ${start})`.mapWith(
                    Number,
                ),
                username: max(userTable.username),
                slug: max(change.contributionSlugId),
            })
            .from(change)
            .innerJoin(
                table,
                and(
                    eq(table.conversationId, change.conversationId),
                    eq(table.slugId, change.contributionSlugId),
                ),
            )
            .innerJoin(userTable, eq(userTable.id, table.authorId))
            .leftJoin(
                receipt,
                and(
                    eq(receipt.userId, userId),
                    eq(receipt.kind, "contributions"),
                    eq(receipt.conversationId, change.conversationId),
                ),
            )
            .where(
                and(
                    inArray(change.conversationId, ids),
                    gt(
                        change.revision,
                        sql`coalesce(${receipt.previousRevision},0)`,
                    ),
                    visibleContribution({ tx, userId, table }),
                ),
            )
            .groupBy(change.conversationId, unread);
    }
    const changes = await Promise.all([
        contributions(opinionTable),
        contributions(gatheringResponseTable),
        contributions(rankingItemTable),
    ]);
    const latest = new Map<number, (typeof changes)[number][number]>();
    for (const row of changes.flat())
        if ((latest.get(row.id)?.revision ?? 0) < (row.revision ?? 0))
            latest.set(row.id, row);
    for (const row of latest.values())
        if (row.date && row.revision)
            add({
                id: row.id,
                kind: "contributions",
                revision: row.revision,
                date: row.date,
                count: row.added,
                updatedCount: row.total - row.added,
                username:
                    row.total === 1 ? (row.username ?? undefined) : undefined,
                contributionSlugId:
                    row.total === 1 ? (row.slug ?? undefined) : undefined,
            });
    return { projectIds, summaries };
}

export async function acknowledgeSummaries({
    tx,
    userId,
    row,
    selection,
}: Scope & {
    row?: z.infer<typeof Dto.markInboxReadRequest>;
    selection?: z.infer<typeof Dto.inboxSelection>;
}) {
    const { summaries } = await readInboxSummaries({ tx, userId });
    const values = summaries
        .filter(
            ({ item, projectSlugId }) =>
                !item.isRead &&
                (!selection ||
                    (item.kind !== "review" &&
                        (!selection.projectSlugId ||
                            selection.projectSlugId === projectSlugId) &&
                        (!selection.conversationSlugId ||
                            selection.conversationSlugId ===
                                item.conversationSlugId))) &&
                (!row ||
                    (item.slugId === row.slugId &&
                        item.version === row.version)),
        )
        .map((s) => s.position);
    if (!values.length) return;
    await tx
        .insert(receipt)
        .values(values)
        .onConflictDoUpdate({
            target: [receipt.userId, receipt.conversationId, receipt.kind],
            set: {
                revision: sql`excluded.revision`,
                previousRevision: receipt.revision,
            },
            setWhere: gt(sql`excluded.revision`, receipt.revision),
        });
}

export async function inboxSources({
    tx,
    projectIds,
    destinations,
}: {
    tx: PostgresTransaction;
    projectIds: number[];
    destinations: {
        slugId: string;
        conversationSlugId: string;
        projectWide?: boolean;
        target?: { publicSlug?: string };
    }[];
}) {
    if (!destinations.length) return [];
    const rows = await tx
        .select({
            projectId: activity.projectId,
            directoryVisibility: projectTable.directoryVisibility,
            projectSlugId: projectTable.slugId,
            projectTitle: projectContentTable.title,
            publicSlug: address.slug,
            conversationTitle: content.title,
            conversationSlugId: activity.slugId,
            prioritizationType: activity.prioritizationType,
        })
        .from(activity)
        .innerJoin(content, eq(content.id, activity.currentContentId))
        .innerJoin(projectTable, eq(projectTable.id, activity.projectId))
        .innerJoin(projectContentTable, activeProjectContent)
        .leftJoin(
            address,
            and(
                eq(address.projectId, activity.projectId),
                eq(address.isCurrent, true),
            ),
        )
        .where(
            and(
                publishedConversation,
                inArray(
                    activity.slugId,
                    destinations.map((d) => d.conversationSlugId),
                ),
            ),
        );
    const bySlug = new Map(rows.map((r) => [r.conversationSlugId, r]));
    const managed = new Set(projectIds);
    return destinations.flatMap(
        ({ slugId, conversationSlugId, projectWide, target }) => {
            const source = bySlug.get(conversationSlugId);
            if (!source) return [];
            const canManage = managed.has(source.projectId);
            if (!canManage && source.directoryVisibility === "unlisted")
                return [];
            const publicSlug = source.publicSlug ?? undefined;
            if (target) target.publicSlug = publicSlug;
            return [
                {
                    slugId,
                    projectSlugId: source.projectSlugId,
                    projectTitle: source.projectTitle,
                    publicSlug,
                    canManage,
                    conversationTitle: projectWide
                        ? undefined
                        : source.conversationTitle,
                    conversationSlugId: projectWide
                        ? undefined
                        : conversationSlugId,
                    prioritizationType: projectWide
                        ? undefined
                        : (source.prioritizationType ?? undefined),
                },
            ];
        },
    );
}
