import { and, eq, isNull, sql } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import { log } from "@/app.js";
import { generateRandomSlugId } from "@/crypto.js";
import type { ModerationReason } from "@/shared/types/zod.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import {
    opinionModerationTable,
    opinionTable,
    gatheringResponseTable,
    gatheringModerationTable,
    rankingItemTable,
    rankingConversationConfigTable as config,
    comparisonItemModerationTable,
    notificationTable,
    notificationContributionDecisionTable,
    conversationTable,
    conversationAnalysisCloseTable as close,
} from "@/shared-backend/schema.js";
import { recordLocalAction } from "./abuseReport/facilitatorReview.js";
import { anyIdIn, moderationWriteBatches } from "./moderationBatches.js";
import { currentAnalysisCloseCondition } from "./closedAnalysisQueries.js";
import {
    queueComparisonItemsUpdatedEvent,
    queueSourceInvalidationEvent,
} from "./realtimeEventOutbox.js";
import { lockGatheringConversation } from "./gatheringAccess.js";
import { queuePublicGatheringResponseChange } from "./gathering.js";

interface Source {
    id: number;
    contentId: number;
    conversationId: number;
}
interface Batch {
    tx: PostgresTransaction;
    userId: string;
    authorId: string;
    reason: ModerationReason;
    explanation: string;
    opinions: Source[];
    items: Source[];
    responses: Source[];
    parents: { id: number; slugId: string; configId: number | null }[];
}

async function notifyMoves({
    tx,
    authorId,
    opinions,
    items,
    responses,
}: Batch) {
    const targets = [
        ...opinions.map((row) => ({ opinionContentId: row.contentId })),
        ...items.map((row) => ({ rankingItemContentId: row.contentId })),
        ...responses.map((row) => ({
            gatheringResponseContentId: row.contentId,
        })),
    ];
    for (const group of moderationWriteBatches(targets)) {
        const notices = group.map(() => ({
            slugId: generateRandomSlugId(),
            userId: authorId,
            notificationType: "contribution_decision" as const,
        }));
        const inserted = await tx
            .insert(notificationTable)
            .values(notices)
            .returning({
                id: notificationTable.id,
                slugId: notificationTable.slugId,
            });
        const ids = new Map(inserted.map((row) => [row.slugId, row.id]));
        await tx.insert(notificationContributionDecisionTable).values(
            group.map((target, index) => {
                const notificationId = ids.get(notices[index].slugId);
                if (notificationId === undefined)
                    throw new Error("Missing contribution notice");
                return {
                    notificationId,
                    decision: "moved" as const,
                    ...target,
                };
            }),
        );
    }
}

function moveDetails({ userId, reason, explanation }: Batch) {
    const reasonText =
        reason === "off_topic"
            ? "Off-topic"
            : reason[0].toUpperCase() + reason.slice(1);
    return {
        moderatorId: userId,
        siteDecision: false,
        action: "move" as const,
        reason: explanation ? `${reasonText}: ${explanation}` : reasonText,
    };
}

async function moveComparisonItems(batch: Batch) {
    const { tx, userId, items, parents } = batch;
    if (!items.length) return [];
    const details = moveDetails(batch);
    const { action } = details;
    const comparisons = new Set(items.map((row) => row.conversationId));
    const targets = parents
        .filter((p) => comparisons.has(p.id))
        .map((p) => ({
            conversationId: p.id,
            conversationSlugId: p.slugId,
        }));
    const ids = items.map((row) => row.id);
    const configIds = parents.flatMap((p) =>
        comparisons.has(p.id) && p.configId !== null ? [p.configId] : [],
    );
    if (configIds.length !== targets.length) throw httpErrors.conflict();
    await tx
        .update(config)
        .set({
            scoringInputRevision: sql`${config.scoringInputRevision} + 1`,
            scoringInvalidationRevision: sql`${config.scoringInputRevision} + 1`,
        })
        .where(eq(config.id, anyIdIn(configIds)));
    await tx
        .update(close)
        .set({
            minimumClosingResultRevision: config.scoringInputRevision,
            requestedResultRevision: config.scoringInputRevision,
        })
        .from(conversationTable)
        .innerJoin(config, eq(config.id, conversationTable.rankingConfigId))
        .where(
            and(
                eq(conversationTable.id, anyIdIn([...comparisons])),
                currentAnalysisCloseCondition(),
            ),
        );
    const changed = await tx
        .update(rankingItemTable)
        .set({ moderation: action })
        .where(
            and(
                eq(rankingItemTable.id, anyIdIn(ids)),
                isNull(rankingItemTable.moderation),
            ),
        )
        .returning({ id: rankingItemTable.id });
    if (changed.length !== ids.length) throw httpErrors.conflict();
    for (const group of moderationWriteBatches(ids))
        await tx
            .insert(comparisonItemModerationTable)
            .values(
                group.map((rankingItemId) => ({ ...details, rankingItemId })),
            );
    await recordLocalAction({
        tx,
        userId,
        action,
        table: rankingItemTable,
        id: ids,
    });
    for (const target of targets)
        await queueComparisonItemsUpdatedEvent({ db: tx, ...target });
    return targets;
}

async function moveGatheringResponses(batch: Batch) {
    const { tx, userId, responses, parents } = batch;
    if (!responses.length) return;
    const details = moveDetails(batch);
    const { action } = details;
    const ids = responses.map((row) => row.id);
    const changed = await tx
        .update(gatheringResponseTable)
        .set({ moderation: action })
        .where(
            and(
                eq(gatheringResponseTable.id, anyIdIn(ids)),
                isNull(gatheringResponseTable.moderation),
            ),
        )
        .returning({ id: gatheringResponseTable.id });
    if (changed.length !== ids.length) throw httpErrors.conflict();
    for (const group of moderationWriteBatches(ids))
        await tx
            .insert(gatheringModerationTable)
            .values(group.map((responseId) => ({ ...details, responseId })));
    await recordLocalAction({
        tx,
        userId,
        action,
        table: gatheringResponseTable,
        id: ids,
    });
    const gatherings = new Set(responses.map((row) => row.conversationId));
    for (const parent of parents.filter((row) => gatherings.has(row.id))) {
        const conversation = await lockGatheringConversation({
            tx,
            conversationSlugId: parent.slugId,
            accessMode: "snapshot",
        });
        await queuePublicGatheringResponseChange({ tx, conversation });
    }
}

async function moveOpinions({
    tx,
    userId,
    opinions,
    reason,
    explanation,
}: Batch) {
    if (!opinions.length) return;
    const ids = opinions.map((row) => row.id);
    for (const group of moderationWriteBatches(ids))
        await tx.insert(opinionModerationTable).values(
            group.map((opinionId) => ({
                opinionId,
                authorId: userId,
                siteDecision: false,
                moderationAction: "move" as const,
                moderationReason: reason,
                moderationExplanation: explanation,
            })),
        );
    await recordLocalAction({
        tx,
        userId,
        action: "move",
        table: opinionTable,
        id: ids,
    });
    for (const conversationId of new Set(
        opinions.map((row) => row.conversationId),
    )) {
        await scheduleConversationAnalysisRefresh({
            db: tx,
            conversationId,
            log,
            moderationChanged: true,
        });
    }
}

async function moveAnalysisSources(batch: Batch) {
    if (!batch.opinions.length && !batch.items.length) return [];
    const targets = await moveComparisonItems(batch);
    await moveOpinions(batch);
    await queueSourceInvalidationEvent(batch.tx);
    return targets;
}

export async function moveContributions(batch: Batch) {
    const targets = await moveAnalysisSources(batch);
    await moveGatheringResponses(batch);
    await notifyMoves(batch);
    return targets;
}
