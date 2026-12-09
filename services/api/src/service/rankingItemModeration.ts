import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { readableRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    comparisonItemModerationTable as decisions,
    conversationAnalysisCloseTable as close,
    conversationTable as conversation,
    rankingConversationConfigTable as config,
    qvConfigTable,
    rankingItemContentTable as content,
    rankingItemExternalSourceTable as external,
    rankingItemTable as item,
    userTable,
} from "@/shared-backend/schema.js";
import type { Valkey } from "@/shared-backend/valkey.js";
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
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.moderateRankingItemRequest>;
    valkey: Valkey | undefined;
    method: RankingMethod;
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
        if (!scope.isSiteModerator) {
            if (method === "qv" || action === "hide")
                throw httpErrors.forbidden();
            const canModerate = await hasProjectCapability({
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
            .select({ id: item.id, moderation: item.moderation })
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
                    scope.isSiteModerator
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
        const next = action === "restore" ? null : action;
        if (target.moderation === next) return undefined;
        await tx.insert(decisions).values({
            rankingItemId: target.id,
            moderatorId: userId,
            action,
            reason,
        });
        await tx
            .update(item)
            .set({ moderation: next })
            .where(eq(item.id, target.id));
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
