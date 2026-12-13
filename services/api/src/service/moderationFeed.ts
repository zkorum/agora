import { httpErrors } from "@fastify/sensible";
import { createHash } from "node:crypto";
import {
    reportChanges,
    reviewSummaries,
} from "./abuseReport/facilitatorReview.js";
import {
    and,
    count,
    sum,
    gt,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    sql,
} from "drizzle-orm";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    userTable,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseSubmissionTable,
    gatheringResponseTable,
    opinionModerationTable,
    opinionTable,
    rankingItemTable,
} from "@/shared-backend/schema.js";
import { searchPageIds } from "./moderationSearch.js";
import { listManagedMappingOpinions } from "./mappingModeration.js";
import { listManagedComparisonItems } from "./rankingItemModeration.js";
import { listManagedGatheringResponses } from "./gathering.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

import {
    type Context,
    type Receipt,
    type SubmissionScope,
    pageSize,
    scope,
    anchorId,
    readSubmissionPage,
    submissionSearch,
} from "./contributionSubmissions.js";
type FeedRequest = z.infer<typeof Dto.moderationFeedRequest>;
type Feed = z.infer<typeof Dto.moderationFeed>;

function publishedTable({ table }: SubmissionScope) {
    return table === opinionSubmissionTable
        ? opinionTable
        : table === gatheringResponseSubmissionTable
          ? gatheringResponseTable
          : rankingItemTable;
}

async function moderationFeedScope({
    tx,
    didWrite,
    conversationSlugId,
    snapshot = false,
}: {
    tx: PostgresTransaction;
    didWrite: string;
    conversationSlugId: string;
    snapshot?: boolean;
}) {
    const access = await scope({
        tx,
        didWrite,
        conversationSlugId,
        audience: "facilitator",
        snapshot,
        write: false,
    });
    if (!access.identity.isRegistered || !access.identity.isLoggedIn)
        throw httpErrors.forbidden();
    return access;
}

// A change hint, never a cache validator or write precondition. New pending
// rows contribute zero: their own notice uses the indexed high-water mark.
async function moderationRevision({
    tx,
    access,
}: {
    tx: PostgresTransaction;
    access: SubmissionScope;
}) {
    const { table, conversation } = access;
    const [privateChanges] = await tx
        .select({
            edits: sum(sql`${table.revision} - 1`),
            resolved: count(table.resolvedAt),
        })
        .from(table)
        .where(eq(table.conversationId, conversation.id));
    const published = publishedTable(access);
    const eligible = and(
        eq(published.conversationId, conversation.id),
        isNotNull(published.currentContentId),
        isNull(published.accountHiddenAt),
        isNull(published.deletedAt),
    );
    const groups = !("moderation" in published)
        ? await tx
              .select({
                  action: opinionModerationTable.moderationAction,
                  total: count(),
                  versions: sum(opinionTable.currentContentId),
              })
              .from(opinionTable)
              .leftJoin(
                  opinionModerationTable,
                  and(
                      eq(opinionModerationTable.opinionId, opinionTable.id),
                      isNull(opinionModerationTable.deletedAt),
                  ),
              )
              .where(eligible)
              .groupBy(opinionModerationTable.moderationAction)
              .orderBy(opinionModerationTable.moderationAction)
        : await tx
              .select({
                  action: published.moderation,
                  total: count(),
                  versions: sum(published.currentContentId),
              })
              .from(published)
              .where(eligible)
              .groupBy(published.moderation)
              .orderBy(published.moderation);
    const reports = await reportChanges({
        tx,
        table: published,
        conversationId: conversation.id,
    });
    const revision = createHash("sha256")
        .update(
            JSON.stringify([
                conversation.isClosed,
                privateChanges.edits ?? "0",
                privateChanges.resolved,
                groups,
                reports,
            ]),
        )
        .digest("base64url");
    return { revision, reports };
}

export async function newSubmissionCount({
    db,
    didWrite,
    request,
}: Context & {
    request: z.infer<typeof Dto.newSubmissionsRequest>;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const access = await moderationFeedScope({
                tx,
                didWrite,
                conversationSlugId: request.conversationSlugId,
                snapshot: true,
            });
            const { table, conversation } = access;
            const after = request.afterSubmissionSlugId
                ? await anchorId({
                      tx,
                      scope: access,
                      slugId: request.afterSubmissionSlugId,
                      author: false,
                  })
                : undefined;
            const row = (
                await tx
                    .select({ count: count() })
                    .from(table)
                    .innerJoin(userTable, eq(userTable.id, table.authorId))
                    .where(
                        and(
                            eq(table.conversationId, conversation.id),
                            eq(table.status, "pending"),
                            eq(userTable.isDeleted, false),
                            isNull(userTable.authRestrictedAt),
                            after !== undefined
                                ? gt(table.id, after)
                                : undefined,
                            submissionSearch({
                                tx,
                                table,
                                search: request.search,
                            }),
                        ),
                    )
            ).at(0);
            const changes =
                request.sinceRevision === undefined
                    ? {
                          revision: undefined,
                          reports: await reportChanges({
                              tx,
                              table: publishedTable(access),
                              conversationId: conversation.id,
                          }),
                      }
                    : await moderationRevision({ tx, access });
            return {
                count: row?.count ?? 0,
                changed:
                    changes.revision === undefined
                        ? undefined
                        : request.sinceRevision !== changes.revision,
                reported: changes.reports?.open ?? 0,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readModerationFeed({
    db,
    didWrite,
    request,
    displayLanguage,
}: Context & {
    request: FeedRequest;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Feed> {
    const { conversationSlugId, cursor, search } = request;
    const reportedOnly = request.filter === "reported";
    const filter = request.filter === "reported" ? "all" : request.filter;
    // A non-locking snapshot keeps authorization, counts and rows consistent
    // without blocking approvals or upgrading stale rows to share locks.
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const access = await moderationFeedScope({
                tx,
                didWrite,
                conversationSlugId,
                snapshot: true,
            });
            const { conversation, identity, table } = access;
            const isQv = conversation.qvConfigId !== null;
            const summary = cursor
                ? undefined
                : await countSubmissions({ tx, access, search });
            const counts = summary?.counts;
            // Anchor before applying search, even if the search matched no rows.
            const changes = cursor
                ? undefined
                : {
                      revision: (await moderationRevision({ tx, access }))
                          .revision,
                      latestPendingSlugId: (
                          await tx
                              .select({ slug: table.slugId })
                              .from(table)
                              .innerJoin(
                                  userTable,
                                  eq(userTable.id, table.authorId),
                              )
                              .where(
                                  and(
                                      eq(table.conversationId, conversation.id),
                                      eq(table.status, "pending"),
                                      eq(userTable.isDeleted, false),
                                      isNull(userTable.authRestrictedAt),
                                  ),
                              )
                              .orderBy(desc(table.id))
                              .limit(1)
                      ).at(0)?.slug,
                  };
            const submissions: Receipt[] = [];
            let nextCursor: Feed["nextCursor"];
            const includePublished = filter !== "pending";
            // The three ordered sections share a single page budget and cursor.
            // Use one extra row to establish whether a following page exists.
            for (const status of ["pending", "rejected"] as const) {
                if (reportedOnly || isQv) break;
                if (
                    cursor?.kind === "published" ||
                    filter === "visible" ||
                    (status === "pending" &&
                        (filter === "moderated" ||
                            cursor?.kind === "rejected")) ||
                    (status === "rejected" && filter === "pending")
                )
                    continue;
                const page = await readSubmissionPage({
                    tx,
                    access,
                    author: false,
                    status,
                    search,
                    matchedIds: summary?.matchedIds,
                    before: cursor?.kind === status ? cursor.slugId : undefined,
                    limit: pageSize - submissions.length,
                });
                submissions.push(...page.submissions);
                if (page.more) {
                    nextCursor = submissionCursor(submissions);
                    break;
                }
            }
            const remaining = includePublished
                ? pageSize - submissions.length
                : 0;
            const after =
                cursor?.kind === "published" ? cursor.slugId : undefined;
            const args = {
                db: tx,
                reportedOnly,
                onCounts: counts
                    ? ({
                          visible,
                          moderated,
                          reported,
                      }: {
                          visible: number;
                          moderated: number;
                          reported: number;
                      }) => {
                          counts.visible = visible;
                          counts.reported = reported;
                          counts.moderated += moderated;
                          counts.all += visible + moderated;
                      }
                    : undefined,
                userId: identity.userId,
                pageSize: remaining,
                metadataOnly: !includePublished || nextCursor !== undefined,
                search,
            };
            const common = {
                isQv,
                submissions,
                isClosed: conversation.isClosed,
                counts,
                changes,
            };
            const summaries = (slugs: string[]) =>
                reviewSummaries({
                    tx,
                    userId: identity.userId,
                    conversationId: conversation.id,
                    slugs,
                    table: publishedTable(access),
                });
            function continuation(
                slugId: string | undefined,
            ): Feed["nextCursor"] {
                if (nextCursor || !includePublished) return nextCursor;
                if (!slugId) return undefined;
                return remaining === 0
                    ? submissionCursor(submissions)
                    : { kind: "published", slugId };
            }
            if (table === opinionSubmissionTable) {
                const page = await listManagedMappingOpinions({
                    ...args,
                    displayLanguage,
                    request: {
                        conversationSlugId,
                        filter:
                            filter === "visible" || filter === "pending"
                                ? "new"
                                : filter,
                        afterOpinionSlugId: after,
                    },
                });
                if (page.kind === "other") throw httpErrors.notFound();
                const { nextOpinionSlugId, ...published } = page;
                return {
                    ...common,
                    published,
                    reviews: await summaries(
                        published.items.map((row) => row.opinionSlugId),
                    ),
                    nextCursor: continuation(nextOpinionSlugId),
                };
            }
            if (table === prioritizationItemSubmissionTable) {
                const page = await listManagedComparisonItems({
                    ...args,
                    feed: true,
                    filter: filter === "pending" ? "all" : filter,
                    request: { conversationSlugId, afterItemSlugId: after },
                });
                if (page.kind === "other") throw httpErrors.notFound();
                const { nextItemSlugId, ...published } = page;
                return {
                    ...common,
                    published,
                    reviews: await summaries(
                        published.items.map((row) => row.itemSlugId),
                    ),
                    nextCursor: continuation(nextItemSlugId),
                };
            }
            // The feed owns its counts. Analysis counters do not describe
            // filtered results and are not recalculated on continuations.
            const {
                nextCursor: next,
                responseCount: _responses,
                participantCount: _participants,
                ...page
            } = await listManagedGatheringResponses({
                ...args,
                snapshot: true,
                request: {
                    conversationSlugId,
                    view:
                        filter === "moderated" || filter === "all"
                            ? filter
                            : "moderation",
                    beforeResponseSlugId: after,
                },
            });
            return {
                ...common,
                published: { ...page, kind: "gathering" },
                reviews: await summaries(
                    page.responses.map((row) => row.responseSlugId),
                ),
                nextCursor: continuation(next),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

async function countSubmissions({
    tx,
    access,
    search,
}: {
    tx: PostgresTransaction;
    access: SubmissionScope;
    search?: string;
}) {
    const { table, conversation } = access;
    const rows = await tx
        .select({
            status: table.status,
            total: count(),
            ...(search
                ? {
                      ids: searchPageIds({
                          id: table.id,
                          order: desc(table.id),
                          pageSize,
                      }),
                  }
                : {}),
        })
        .from(table)
        .innerJoin(userTable, eq(userTable.id, table.authorId))
        .where(
            and(
                eq(table.conversationId, conversation.id),
                inArray(table.status, ["pending", "rejected"]),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
                submissionSearch({ tx, table, search }),
            ),
        )
        .groupBy(table.status);
    const pending = rows.find((row) => row.status === "pending")?.total ?? 0;
    const moderated = rows.find((row) => row.status === "rejected")?.total ?? 0;
    return {
        counts: {
            pending,
            moderated,
            visible: 0,
            reported: 0,
            all: pending + moderated,
        },
        matchedIds: search ? rows.flatMap((row) => row.ids ?? []) : undefined,
    };
}

function submissionCursor(submissions: Receipt[]): Feed["nextCursor"] {
    const last = submissions.at(-1);
    if (!last || last.status === "approved")
        throw new Error("Missing moderation page anchor");
    return { kind: last.status, slugId: last.submissionSlugId };
}
