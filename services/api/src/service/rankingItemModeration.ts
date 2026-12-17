import { httpErrors } from "@fastify/sensible";
import { notifyContributionDecision } from "./contributionDecision.js";
import {
    latestSiteDecision,
    reportedCondition,
    reportedCount,
    recordLocalAction,
} from "./abuseReport/facilitatorReview.js";
import {
    and,
    count,
    desc,
    eq,
    exists,
    gt,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import {
    matchesModerationText,
    publishedTotals,
    searchPageIds,
    type PublishedCounts,
} from "./moderationSearch.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { readableRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    comparisonItemModerationTable as decisions,
    conversationAnalysisCloseTable as close,
    conversationContentTable,
    conversationTable as conversation,
    rankingConversationConfigTable as config,
    qvConfigTable,
    projectTable,
    rankingItemContentTable as content,
    rankingItemExternalSourceTable as external,
    rankingItemTable as item,
    userTable,
} from "@/shared-backend/schema.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import {
    canAccessProject,
    eligibleOwners,
    publishedSource,
} from "./draftManagementAccess.js";
import { hasProjectCapability } from "./projectAccess.js";
import { siteModeratorViewerCondition } from "./moderationVisibility.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { scheduleRankingStatsRefresh } from "./comparisonQueue.js";
import { lockRankingScoringConfig } from "./comparison.js";
import {
    queueComparisonItemsUpdatedEvent,
    queueSourceInvalidationEvent,
} from "./realtimeEventOutbox.js";

type RankingMethod = "comparisons" | "qv";

// Keep the same lock order as ballot edits and scoring publication:
// conversation first, method configuration second, item last.
async function lockModerationConfig({
    tx,
    method,
    conversationId,
    qvConfigId,
}: {
    tx: PostgresTransaction;
    method: RankingMethod;
    conversationId: number;
    qvConfigId: number | null;
}) {
    if (method === "comparisons") {
        const row = await lockRankingScoringConfig({ db: tx, conversationId });
        if (row === undefined)
            throw httpErrors.conflict("Missing comparison configuration");
        return { method, ...row } as const;
    }
    if (qvConfigId === null)
        throw httpErrors.conflict("Missing QV configuration");
    const rows = await tx
        .select({
            id: qvConfigTable.id,
            itemCount: qvConfigTable.itemCount,
            statementsLockedAt: qvConfigTable.statementsLockedAt,
            statementSetRevision: qvConfigTable.statementSetRevision,
        })
        .from(qvConfigTable)
        .where(eq(qvConfigTable.id, qvConfigId))
        .for("update");
    const row = rows.at(0);
    if (row === undefined)
        throw httpErrors.conflict("Missing QV configuration");
    return { method, ...row } as const;
}

export async function moderateRankingItem({
    db,
    userId,
    request,
    valkey,
    method,
    scopeMode = "legacy",
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.moderateRankingItemRequest>;
    valkey: Valkey | undefined;
    method: RankingMethod;
    scopeMode?: "legacy" | "project";
}): Promise<void> {
    const { conversationSlugId, itemSlugId, action, reason } = request;
    const changed = await getPrimaryDatabase(db).transaction(async (tx) => {
        const scopes = await tx
            .select({
                id: conversation.id,
                projectId: conversation.projectId,
                isSiteModerator: siteModeratorViewerCondition({
                    db: tx,
                    userId,
                }),
                qvConfigId: conversation.creditVotingConfigId,
            })
            .from(conversation)
            .where(
                and(
                    eq(conversation.slugId, conversationSlugId),
                    eq(conversation.prioritizationType, method),
                    readableAnalysisConversationCondition(tx),
                ),
            )
            .for("no key update");
        const scope = scopes.at(0);
        if (scope === undefined)
            throw httpErrors.notFound("Prioritizing activity not found");
        if (method === "qv" && action === "move") throw httpErrors.forbidden();
        const hasSiteAccess = scopeMode === "legacy" && scope.isSiteModerator;
        if (!hasSiteAccess) {
            if (method === "qv" || action === "hide")
                throw httpErrors.forbidden();
            const canModerate =
                scopeMode === "project"
                    ? await tx.$count(
                          projectTable,
                          and(
                              eq(projectTable.id, scope.projectId),
                              canAccessProject({
                                  db: tx,
                                  userId,
                                  roles: organizationRolesWithCapability(
                                      "conversation_moderate",
                                  ),
                              }),
                          ),
                      )
                    : await hasProjectCapability({
                          db: tx,
                          projectId: scope.projectId,
                          userId,
                          capability: "conversation_moderate",
                      });
            if (!canModerate) throw httpErrors.forbidden();
        }
        const locked = await lockModerationConfig({
            tx,
            method,
            conversationId: scope.id,
            qvConfigId: scope.qvConfigId,
        });
        const rows = await tx
            .select({
                id: item.id,
                moderation: item.moderation,
                authorId: item.authorId,
                contentId: item.currentContentId,
            })
            .from(item)
            .leftJoin(userTable, eq(userTable.id, item.authorId))
            .leftJoin(external, eq(external.rankingItemId, item.id))
            .where(
                and(
                    eq(item.conversationId, scope.id),
                    eq(item.slugId, itemSlugId),
                    eq(item.isSeed, method === "qv"),
                    isNull(external.id),
                    readableRankingItemSourceCondition(),
                    hasSiteAccess
                        ? undefined
                        : or(
                              isNull(item.moderation),
                              eq(item.moderation, "move"),
                          ),
                ),
            )
            .for("update", { of: item });
        const target = rows.at(0);
        if (target === undefined)
            throw httpErrors.notFound("Statement not found");
        if (
            !hasSiteAccess &&
            (target.authorId === userId ||
                (target.moderation !== null &&
                    (await latestSiteDecision({
                        tx,
                        table: item,
                        id: target.id,
                    }))))
        )
            throw httpErrors.forbidden();
        const next = action === "restore" ? null : action;
        if (target.moderation === next) return undefined;
        if (
            method !== "qv" &&
            target.authorId &&
            target.contentId &&
            action !== "hide" &&
            target.moderation !== "hide"
        )
            await notifyContributionDecision({
                tx,
                authorId: target.authorId,
                contentId: target.contentId,
                content: "rankingItemContentId",
                decision: action === "move" ? "moved" : "restored",
            });
        await tx.insert(decisions).values({
            rankingItemId: target.id,
            moderatorId: userId,
            siteDecision: hasSiteAccess,
            action,
            reason,
        });
        await tx
            .update(item)
            .set({ moderation: next })
            .where(eq(item.id, target.id));
        if (!hasSiteAccess)
            await recordLocalAction({
                tx,
                table: item,
                id: target.id,
                userId,
                action,
            });
        await queueSourceInvalidationEvent(tx);
        // Raw QV ranks the visible subset of independent item totals at read
        // time. No new ballot capture or change to the close binding is needed.
        if (locked.method === "qv") {
            await tx
                .update(qvConfigTable)
                .set({
                    itemCount: locked.itemCount + (next === null ? 1 : -1),
                    // A saved ballot certifies the locked catalogue revision. Only
                    // unstarted Setup editors need their optimistic revision bumped.
                    statementSetRevision:
                        locked.statementsLockedAt === null
                            ? locked.statementSetRevision + 1
                            : undefined,
                })
                .where(eq(qvConfigTable.id, locked.id));
            return undefined;
        }
        // Move -> Hide changes text access, not the numerical projection.
        const inputsChanged = target.moderation === null || next === null;
        if (inputsChanged) {
            const revision = locked.scoringInputRevision + 1;
            await tx
                .update(config)
                .set({
                    scoringInputRevision: revision,
                    scoringInvalidationRevision: revision,
                })
                .where(eq(config.id, locked.id));
            await tx
                .update(close)
                .set({
                    minimumClosingResultRevision: revision,
                    requestedResultRevision: revision,
                })
                .from(conversation)
                .where(
                    and(
                        eq(conversation.id, scope.id),
                        currentAnalysisCloseCondition(),
                    ),
                );
        }
        await queueComparisonItemsUpdatedEvent({ db: tx, conversationSlugId });
        return inputsChanged ? scope.id : undefined;
    });
    if (changed !== undefined)
        await scheduleRankingStatsRefresh({
            valkey,
            conversationId: changed,
            conversationSlugId,
        });
}

export async function listManagedComparisonItems({
    db,
    userId,
    request,
    pageSize = 50,
    metadataOnly = false,
    feed = false,
    reportedOnly = false,
    search,
    filter = "all",
    onCounts,
}: {
    pageSize?: number;
    metadataOnly?: boolean;
    feed?: boolean;
    reportedOnly?: boolean;
    search?: string;
    filter?: "visible" | "moderated" | "all";
    onCounts?: PublishedCounts;
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.managedComparisonItemsRequest>;
}): Promise<z.infer<typeof Dto.managedComparisonItems>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const scopes = await tx
                .select({
                    id: conversation.id,
                    title: conversationContentTable.title,
                    prioritizationType: conversation.prioritizationType,
                    canEditConversation: exists(
                        eligibleOwners({
                            db: tx,
                            userId,
                            roles: organizationRolesWithCapability(
                                "conversation_edit",
                            ),
                        }),
                    ).mapWith(Boolean),
                })
                .from(conversation)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversation.projectId),
                )
                .innerJoin(
                    conversationContentTable,
                    eq(
                        conversationContentTable.id,
                        conversation.currentContentId,
                    ),
                )
                .where(
                    and(
                        eq(conversation.slugId, request.conversationSlugId),
                        publishedSource,
                        canAccessProject({
                            db: tx,
                            userId,
                            roles: organizationRolesWithCapability(
                                "conversation_moderate",
                            ),
                        }),
                    ),
                );
            const scope = scopes.at(0);
            if (!scope) throw httpErrors.notFound();
            if (
                scope.prioritizationType !== "comparisons" &&
                !(feed && scope.prioritizationType === "qv")
            )
                return { kind: "other" };
            const eligible = and(
                eq(item.conversationId, scope.id),
                feed ? undefined : eq(item.isSeed, false),
                feed ? undefined : isNull(external.id),
                readableRankingItemSourceCondition(),
                or(isNull(item.moderation), eq(item.moderation, "move")),
            );
            const matches = search
                ? matchesModerationText({
                      search,
                      text: content.contentPlainText,
                      html: content.content,
                  })
                : undefined;
            let matchedIds: number[] | undefined;
            if (onCounts) {
                const collect =
                    search &&
                    !metadataOnly &&
                    !request.afterItemSlugId &&
                    !request.itemSlugId &&
                    !reportedOnly;
                const groups = await tx
                    .select({
                        decision: item.moderation,
                        reported: reportedCount({ tx, table: item }),
                        total: count(),
                        ...(collect
                            ? {
                                  ids: searchPageIds({
                                      id: item.id,
                                      order: item.slugId,
                                      pageSize,
                                  }),
                              }
                            : {}),
                    })
                    .from(item)
                    .innerJoin(content, eq(content.id, item.currentContentId))
                    .leftJoin(userTable, eq(userTable.id, item.authorId))
                    .leftJoin(external, eq(external.rankingItemId, item.id))
                    .where(and(eligible, matches))
                    .groupBy(item.moderation);
                onCounts(publishedTotals(groups));
                if (collect)
                    matchedIds = groups.flatMap((group) => group.ids ?? []);
            }
            const move = tx
                .select({ reason: decisions.reason })
                .from(decisions)
                .where(
                    and(
                        eq(decisions.rankingItemId, item.id),
                        eq(decisions.action, "move"),
                    ),
                )
                .orderBy(desc(decisions.id))
                .limit(1)
                .as("last_move");
            const rows = await tx
                .select({
                    itemSlugId: item.slugId,
                    content: content.content,
                    moderation: item.moderation,
                    reason: move.reason,
                })
                .from(item)
                .innerJoin(content, eq(content.id, item.currentContentId))
                .leftJoin(userTable, eq(userTable.id, item.authorId))
                .leftJoin(external, eq(external.rankingItemId, item.id))
                .leftJoinLateral(move, eq(item.moderation, "move"))
                .where(
                    and(
                        eligible,
                        reportedOnly
                            ? reportedCondition({ tx, table: item })
                            : undefined,
                        matchedIds ? inArray(item.id, matchedIds) : matches,
                        filter === "visible"
                            ? isNull(item.moderation)
                            : filter === "moderated"
                              ? eq(item.moderation, "move")
                              : undefined,
                        request.itemSlugId
                            ? eq(item.slugId, request.itemSlugId)
                            : undefined,
                        request.afterItemSlugId !== undefined
                            ? gt(item.slugId, request.afterItemSlugId)
                            : undefined,
                    ),
                )
                .orderBy(item.slugId)
                .limit(metadataOnly ? 0 : pageSize + 1);
            const items: Extract<
                z.infer<typeof Dto.managedComparisonItems>,
                { kind: "comparisons" }
            >["items"] = rows.slice(0, pageSize).map((row) => ({
                itemSlugId: row.itemSlugId,
                content: requireRankingItemDocument(row.content),
                state:
                    row.moderation === "move"
                        ? { kind: "moved", reason: row.reason ?? undefined }
                        : { kind: "visible" },
            }));
            return {
                kind: "comparisons",
                title: scope.title,
                canEditConversation: scope.canEditConversation,
                items,
                nextItemSlugId:
                    rows.length > pageSize
                        ? (items.at(-1) ?? rows[0]).itemSlugId
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readRankingItemModerationHistory({
    db,
    userId,
    request,
    method,
}: {
    db: PostgresJsDatabase;
    userId: string | undefined;
    request: z.infer<typeof Dto.rankingItemModerationHistoryRequest>;
    method: RankingMethod;
}): Promise<z.infer<typeof Dto.rankingItemModerationHistoryResponse>> {
    const primary = getPrimaryDatabase(db);
    const canReadHidden =
        userId === undefined
            ? undefined
            : siteModeratorViewerCondition({ db: primary, userId });
    const last = primary
        .select({ action: decisions.action, reason: decisions.reason })
        .from(decisions)
        .where(eq(decisions.rankingItemId, item.id))
        .orderBy(desc(decisions.id))
        .limit(1)
        .as("last_decision");
    const rows = await primary
        .select({
            id: item.id,
            itemSlugId: item.slugId,
            action: item.moderation,
            reason: last.reason,
            content: content.content,
        })
        .from(conversation)
        .innerJoin(item, eq(item.conversationId, conversation.id))
        .innerJoin(content, eq(content.id, item.currentContentId))
        .leftJoin(userTable, eq(userTable.id, item.authorId))
        .innerJoinLateral(last, eq(last.action, item.moderation))
        .where(
            and(
                eq(conversation.slugId, request.conversationSlugId),
                eq(conversation.prioritizationType, method),
                readableAnalysisConversationCondition(primary),
                readableRankingItemSourceCondition(),
                isNotNull(item.moderation),
                or(eq(item.moderation, "move"), canReadHidden),
                request.beforeId === undefined
                    ? undefined
                    : lt(item.id, request.beforeId),
            ),
        )
        .orderBy(desc(item.id))
        .limit(51);
    const items = rows.slice(0, 50).flatMap((row) =>
        row.action === null
            ? []
            : [
                  {
                      ...row,
                      action: row.action,
                      content: requireRankingItemDocument(row.content),
                  },
              ],
    );
    return {
        items,
        nextBeforeId: rows.length > 50 ? items.at(-1)?.id : undefined,
    };
}
