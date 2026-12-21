import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    count,
    desc,
    eq,
    inArray,
    isNotNull,
    isNull,
    ne,
    notExists,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    abuseReportTable as report,
    facilitatorReportReviewTable as review,
    abuseReportActionTable as history,
    opinionTable as opinion,
    opinionModerationTable as decision,
    opinionContentTable as wording,
    gatheringResponseTable as response,
    gatheringResponseContentTable as version,
    gatheringModerationTable as gatheringDecisions,
    rankingItemTable as item,
    rankingItemContentTable as document,
    comparisonItemModerationTable as itemDecisions,
    rankingItemExternalSourceTable as external,
    userTable,
    conversationTable as activity,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    currentOpinionSourceCondition,
    readableRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import type {
    dismissReports,
    reviewReference,
    reviewTarget,
} from "@/shared/types/abuse-report.js";
import { gatheringResponseEligibility } from "../gatheringEligibility.js";
import { anyIdIn, moderationWriteBatches } from "../moderationBatches.js";
import { hasConversationCapabilityBySlug } from "../organizationAuthorization.js";
import type { Viewer } from "./submission.js";

type Tx = PostgresTransaction;
export type Contribution = typeof opinion | typeof response | typeof item;
function foreignKey(table: Contribution) {
    return table === opinion
        ? report.opinionId
        : table === response
          ? report.responseId
          : report.itemId;
}

export function reportedCondition({
    tx,
    table,
}: {
    tx: Tx;
    table: Contribution;
}) {
    const key = foreignKey(table);
    return inArray(
        table.id,
        tx
            .select({ id: key })
            .from(report)
            .innerJoin(review, eq(review.reportId, report.id))
            .where(eq(review.status, "open")),
    );
}

export function reportedCount(args: Parameters<typeof reportedCondition>[0]) {
    // Count contributions, not reports, in the same filtered snapshot as the other totals.
    return sql<number>`count(*) filter (where ${reportedCondition(args)})`.mapWith(
        Number,
    );
}

export async function reportChanges({
    tx,
    table,
    conversationId,
}: {
    tx: Tx;
    table: Contribution;
    conversationId: number;
}) {
    const row = (
        await tx
            .select({
                open: sql<number>`count(distinct ${table.id}) filter (where ${eq(review.status, "open")})`.mapWith(
                    Number,
                ),
                total: count(),
                last: sql<number>`max(${review.reportId})`.mapWith(Number),
                resolved: count(review.reviewedAt),
            })
            .from(table)
            .leftJoin(userTable, eq(userTable.id, table.authorId))
            .innerJoin(report, eq(foreignKey(table), table.id))
            .innerJoin(review, eq(review.reportId, report.id))
            .where(
                and(
                    eq(table.conversationId, conversationId),
                    table === opinion
                        ? and(
                              currentOpinionSourceCondition(),
                              notExists(
                                  tx
                                      .select({ id: decision.id })
                                      .from(decision)
                                      .where(
                                          and(
                                              eq(
                                                  decision.opinionId,
                                                  opinion.id,
                                              ),
                                              isNull(decision.deletedAt),
                                              eq(
                                                  decision.moderationAction,
                                                  "hide",
                                              ),
                                          ),
                                      ),
                              ),
                          )
                        : table === response
                          ? gatheringResponseEligibility(tx)
                          : and(
                                readableRankingItemSourceCondition(),
                                or(
                                    isNull(item.moderation),
                                    ne(item.moderation, "hide"),
                                ),
                            ),
                ),
            )
    ).at(0);
    return row;
}

export async function recordLocalAction({
    tx,
    table,
    id,
    userId,
    action,
}: {
    tx: Tx;
    table: Contribution;
    id: number | number[];
    userId: string;
    action: "move" | "hide" | "restore";
}) {
    const decisionSlugId = randomUUID();
    const related = tx
        .select({ id: report.id })
        .from(report)
        .where(eq(foreignKey(table), Array.isArray(id) ? anyIdIn(id) : id));
    const rows = await tx
        .select({ reportId: review.reportId })
        .from(review)
        .where(inArray(review.reportId, related));
    if (!rows.length) return;
    for (const batch of moderationWriteBatches(rows))
        await tx.insert(history).values(
            batch.map(({ reportId }) => ({
                reportId,
                decisionSlugId,
                userId,
                action,
            })),
        );
    if (action !== "restore")
        await tx
            .update(review)
            .set({
                status: "moderated",
                reviewedByUserId: userId,
                reviewedAt: new Date(),
                decisionSlugId,
            })
            .where(
                and(
                    eq(review.status, "open"),
                    inArray(review.reportId, related),
                ),
            );
}

export async function latestSiteDecision({
    tx,
    table,
    id,
}: {
    tx: Tx;
    table: typeof item | typeof response;
    id: number;
}) {
    const last = (
        table === response
            ? await tx
                  .select({ site: gatheringDecisions.siteDecision })
                  .from(gatheringDecisions)
                  .where(eq(gatheringDecisions.responseId, id))
                  .orderBy(desc(gatheringDecisions.id))
                  .limit(1)
            : await tx
                  .select({ site: itemDecisions.siteDecision })
                  .from(itemDecisions)
                  .where(eq(itemDecisions.rankingItemId, id))
                  .orderBy(desc(itemDecisions.id))
                  .limit(1)
    ).at(0);
    return last?.site !== false;
}

interface Scope {
    tx: Tx;
    conversationId: number;
    table: Contribution;
    slugs: string[];
}
export async function contributions({
    tx,
    conversationId,
    table,
    slugs,
}: Scope) {
    const match = and(
        eq(table.conversationId, conversationId),
        inArray(table.slugId, slugs),
    );
    const selection = {
        id: table.id,
        contributionSlugId: table.slugId,
        isSeed: "isSeed" in table ? table.isSeed : sql<boolean>`false`,
        authorId: table.authorId,
    };
    if (table === opinion)
        return await tx
            .select({
                ...selection,
                sourceVersion: wording.publicId,
                restricted: sql<boolean>`${decision.id} is not null and ${decision.siteDecision} is not false`,
            })
            .from(opinion)
            .innerJoin(wording, eq(wording.id, opinion.currentContentId))
            .leftJoin(userTable, eq(userTable.id, opinion.authorId))
            .leftJoin(
                decision,
                and(
                    eq(decision.opinionId, opinion.id),
                    isNull(decision.deletedAt),
                ),
            )
            .where(
                and(
                    match,
                    currentOpinionSourceCondition(),
                    or(
                        isNull(decision.id),
                        ne(decision.moderationAction, "hide"),
                    ),
                ),
            );
    if (table === response) {
        const latest = tx
            .select({ site: gatheringDecisions.siteDecision })
            .from(gatheringDecisions)
            .where(eq(gatheringDecisions.responseId, response.id))
            .orderBy(desc(gatheringDecisions.id))
            .limit(1);
        return await tx
            .select({
                ...selection,
                sourceVersion: version.publicId,
                moderation: response.moderation,
                restricted: sql<boolean>`${response.moderation} is not null and (${latest}) is not false`,
            })
            .from(response)
            .innerJoin(version, eq(version.id, response.currentContentId))
            .where(
                and(
                    match,
                    gatheringResponseEligibility(tx),
                    or(
                        isNull(response.moderation),
                        ne(response.moderation, "hide"),
                        sql`(${latest}) is false`,
                    ),
                ),
            );
    }
    const latest = tx
        .select({ site: itemDecisions.siteDecision })
        .from(itemDecisions)
        .where(eq(itemDecisions.rankingItemId, item.id))
        .orderBy(desc(itemDecisions.id))
        .limit(1);
    return await tx
        .select({
            ...selection,
            sourceVersion: document.publicId,
            restricted: sql<boolean>`${external.id} is not null or (${item.moderation} is not null and (${latest}) is not false)`,
        })
        .from(item)
        .innerJoin(document, eq(document.id, item.currentContentId))
        .leftJoin(userTable, eq(userTable.id, item.authorId))
        .leftJoin(external, eq(external.rankingItemId, item.id))
        .where(
            and(
                match,
                readableRankingItemSourceCondition(),
                or(isNull(item.moderation), ne(item.moderation, "hide")),
            ),
        );
}

export async function reviewSummaries(scope: Scope & { userId: string }) {
    if (!scope.slugs.length) return [];
    const rows = await contributions(scope);
    const key = foreignKey(scope.table);
    const counts = await scope.tx
        .select({
            id: key,
            open: sql<number>`count(*) filter (where ${eq(review.status, "open")})`.mapWith(
                Number,
            ),
        })
        .from(report)
        .innerJoin(review, eq(review.reportId, report.id))
        .where(
            inArray(
                key,
                rows.map((row) => row.id),
            ),
        )
        .groupBy(key);
    const byId = new Map(counts.map((row) => [row.id, row.open]));
    return rows.map(
        ({
            id,
            contributionSlugId,
            isSeed,
            authorId,
            sourceVersion,
            restricted,
        }) => ({
            contributionSlugId,
            sourceVersion,
            isSeed,
            openCount: byId.get(id) ?? 0,
            hasHistory: byId.has(id),
            canModerate:
                !isSeed &&
                !restricted &&
                authorId !== null &&
                authorId !== scope.userId,
        }),
    );
}

type Target = z.infer<typeof reviewTarget>;
async function reviewScope({
    tx,
    userId,
    target,
    write,
}: {
    tx: Tx;
    userId: string;
    target: Target;
    write: boolean;
}): Promise<SQL> {
    const query = tx
        .select({ id: activity.id, type: activity.conversationType })
        .from(activity)
        .innerJoin(projectTable, eq(projectTable.id, activity.projectId))
        .where(
            and(
                eq(activity.slugId, target.conversationSlugId),
                isNull(activity.deletedAt),
                isNull(projectTable.deletedAt),
                eq(activity.isImporting, false),
                isNotNull(activity.currentContentId),
            ),
        );
    const parent = (
        await (write ? query.for("no key update", { of: activity }) : query)
    ).at(0);
    if (
        !parent ||
        !(await hasConversationCapabilityBySlug({
            db: tx,
            userId,
            conversationSlugId: target.conversationSlugId,
            capability: "conversation_moderate",
        }))
    )
        throw httpErrors.notFound();
    const table =
        parent.type === "polis"
            ? opinion
            : parent.type === "gathering"
              ? response
              : item;
    const row = (
        await contributions({
            tx,
            table,
            conversationId: parent.id,
            slugs: [target.contributionSlugId],
        })
    ).at(0);
    if (!row) throw httpErrors.notFound();
    return eq(foreignKey(table), row.id);
}

export async function readReviews({
    db,
    userId,
    target,
}: Viewer & { target: Target }) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const where = await reviewScope({
                tx,
                userId,
                target,
                write: false,
            });
            // No reporter identifiers, submission timestamps, evidence or site state in this projection.
            const rows = await tx
                .select({
                    reviewSlugId: review.slugId,
                    reason: report.reason,
                    explanation: report.explanation,
                    sourceVersion: report.sourceVersion,
                    status: review.status,
                })
                .from(review)
                .innerJoin(report, eq(report.id, review.reportId))
                .where(where)
                .orderBy(desc(eq(review.status, "open")), desc(report.id))
                .limit(100);
            return {
                reports: rows.flatMap((row) =>
                    row.sourceVersion
                        ? [
                              {
                                  ...row,
                                  sourceVersion: row.sourceVersion,
                                  explanation: row.explanation ?? undefined,
                              },
                          ]
                        : [],
                ),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function reviewDecision({
    db,
    userId,
    target,
}: Viewer & {
    target: z.infer<typeof dismissReports> | z.infer<typeof reviewReference>;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const where = await reviewScope({
                tx,
                userId,
                target,
                write: "reviewSlugIds" in target,
            });
            const scoped = inArray(
                review.reportId,
                tx.select({ id: report.id }).from(report).where(where),
            );
            if ("reviewSlugIds" in target) {
                const changed = await tx
                    .update(review)
                    .set({
                        status: "dismissed",
                        reviewedAt: new Date(),
                        reviewedByUserId: userId,
                        decisionSlugId: target.decisionSlugId,
                    })
                    .where(
                        and(
                            scoped,
                            eq(review.status, "open"),
                            inArray(review.slugId, target.reviewSlugIds),
                        ),
                    )
                    .returning({ id: review.reportId });
                if (changed.length !== target.reviewSlugIds.length)
                    throw httpErrors.conflict("Reports changed");
                await tx.insert(history).values(
                    changed.map(({ id }) => ({
                        reportId: id,
                        decisionSlugId: target.decisionSlugId,
                        userId,
                        action: "dismiss" as const,
                    })),
                );
                return { confirmed: true };
            }
            return {
                confirmed:
                    (await tx.$count(
                        review,
                        and(
                            scoped,
                            eq(review.reviewedByUserId, userId),
                            eq(review.decisionSlugId, target.decisionSlugId),
                        ),
                    )) > 0,
            };
        },
        // A writer takes the activity lock before checking access. Read its
        // current state after waiting for a vote/count update, then use the
        // exact open review IDs as the write precondition.
        "reviewSlugIds" in target
            ? { isolationLevel: "read committed" }
            : { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
