import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationTable as conversation,
    projectTable,
    projectContentTable,
    opinionTable as opinion,
    opinionContentTable,
    opinionModerationTable,
    rankingItemTable as item,
    rankingItemContentTable,
    rankingConversationConfigTable as config,
} from "@/shared-backend/schema.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { enqueueConversationForMathWork } from "@/shared-backend/analysisScheduler.js";
import { log } from "@/app.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { lockGatheringIdentity } from "./gatheringAccess.js";
import { deleteOpinionBySlugId } from "./comment.js";
import { lockRankingScoringConfig } from "./comparison.js";
import { scheduleRankingStatsRefresh } from "./comparisonQueue.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import { queueComparisonItemsUpdatedEvent } from "./realtimeEventOutbox.js";

// Both checks use the same owner and published-parent boundary as the write.
// A hidden source or a missing page is never a successful deletion receipt.
export async function participantStatementRemoval({
    db,
    didWrite,
    request,
    checkOnly,
    valkey,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    request: z.infer<typeof Dto.participantStatementRemovalRequest>;
    checkOnly: boolean;
    valkey: Valkey | undefined;
}) {
    const { conversationSlugId, target, expectedViewerId, sourceVersion } =
        request;
    const result = await getPrimaryDatabase(db).transaction(async (tx) => {
        const owner = await lockGatheringIdentity({
            tx,
            didWrite,
            forUpdate: !checkOnly,
        });
        if (!owner) throw httpErrors.unauthorized();
        if (owner.userId !== expectedViewerId)
            throw httpErrors.conflict("Viewer changed");
        const scopes = await tx
            .select({ id: conversation.id })
            .from(conversation)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversation.projectId),
            )
            .innerJoin(projectContentTable, activeProjectContent)
            .where(
                and(
                    publishedConversation,
                    eq(conversation.slugId, conversationSlugId),
                    target.kind === "opinion"
                        ? eq(conversation.conversationType, "polis")
                        : eq(conversation.prioritizationType, "comparisons"),
                ),
            )
            .for(checkOnly ? "share" : "no key update", { of: conversation });
        const scope = scopes.at(0);
        if (!scope) throw httpErrors.notFound();
        const conversationId = scope.id;
        if (target.kind === "opinion") {
            const rows = await tx
                .select({
                    deletedAt: opinion.deletedAt,
                    version: opinionContentTable.publicId,
                    moderation: opinionModerationTable.moderationAction,
                })
                .from(opinion)
                .innerJoin(
                    opinionContentTable,
                    eq(opinionContentTable.opinionId, opinion.id),
                )
                .leftJoin(
                    opinionModerationTable,
                    and(
                        eq(opinionModerationTable.opinionId, opinion.id),
                        isNull(opinionModerationTable.deletedAt),
                    ),
                )
                .where(
                    and(
                        eq(opinion.slugId, target.opinionSlugId),
                        eq(opinion.conversationId, conversationId),
                        eq(opinion.authorId, owner.userId),
                        eq(opinion.isSeed, false),
                        isNull(opinion.accountHiddenAt),
                    ),
                )
                .orderBy(desc(opinionContentTable.id))
                .limit(1);
            const row = rows.at(0);
            if (!row || row.moderation === "hide") throw httpErrors.notFound();
            if (checkOnly)
                return {
                    deleted:
                        row.deletedAt !== null && row.version === sourceVersion,
                };
            const mapping = await deleteOpinionBySlugId({
                db: tx,
                userId: owner.userId,
                opinionSlugId: target.opinionSlugId,
                reviewed: request,
            });
            return { deleted: true, mapping };
        }
        const locked = checkOnly
            ? undefined
            : await lockRankingScoringConfig({ db: tx, conversationId });
        const rows = await tx
            .select({
                id: item.id,
                current: item.currentContentId,
                deletedAt: item.deletedAt,
                lifecycle: item.lifecycleStatus,
                moderation: item.moderation,
                version: rankingItemContentTable.publicId,
                contentId: rankingItemContentTable.id,
            })
            .from(item)
            .innerJoin(
                rankingItemContentTable,
                eq(rankingItemContentTable.rankingItemId, item.id),
            )
            .where(
                and(
                    eq(item.slugId, target.itemSlugId),
                    eq(item.conversationId, conversationId),
                    eq(item.authorId, owner.userId),
                    eq(item.isSeed, false),
                    isNull(item.accountHiddenAt),
                ),
            )
            .orderBy(desc(rankingItemContentTable.id))
            .limit(1)
            .for(checkOnly ? "share" : "update", { of: item });
        const row = rows.at(0);
        if (!row || row.moderation === "hide") throw httpErrors.notFound();
        if (checkOnly)
            return {
                deleted:
                    row.deletedAt !== null && row.version === sourceVersion,
            };
        if (
            !locked ||
            row.deletedAt !== null ||
            row.current !== row.contentId ||
            row.version !== sourceVersion
        )
            throw httpErrors.conflict("Statement changed");
        const now = new Date();
        // Clearing currentContentId advances the scoring input revision via
        // the existing trigger. Retained comparison answers are not rewritten.
        await tx
            .update(item)
            .set({ currentContentId: null, deletedAt: now, updatedAt: now })
            .where(eq(item.id, row.id));
        const active =
            row.lifecycle === "active" || row.lifecycle === "in_progress";
        await tx
            .update(config)
            .set({
                itemCount: active ? sql`${config.itemCount} - 1` : undefined,
                totalItemCount: sql`${config.totalItemCount} - 1`,
                updatedAt: now,
            })
            .where(eq(config.id, locked.id));
        await createConversationViewSnapshotsFromCurrentState({
            db: tx,
            conversationId,
            viewReason: "conversation_content_updated",
            emitCommentStatsRealtimeEvent: false,
        });
        await queueComparisonItemsUpdatedEvent({ db: tx, conversationSlugId });
        return { deleted: true, conversationId };
    });
    if (result.mapping)
        enqueueConversationForMathWork({
            valkey,
            schedule: result.mapping,
            log,
        });
    if (result.conversationId !== undefined)
        await scheduleRankingStatsRefresh({
            valkey,
            conversationId: result.conversationId,
            conversationSlugId,
        });
    return { deleted: result.deleted };
}
