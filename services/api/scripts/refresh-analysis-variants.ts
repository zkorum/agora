import { and, eq, exists, gt, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { config, log } from "../src/app.js";
import {
    hasActiveVotesForMathWork,
    scheduleAnalysisUpdate,
} from "../src/shared-backend/analysisScheduler.js";
import { createManagedPostgresDatabase } from "../src/shared-backend/db.js";
import {
    analysisSnapshotResultTable as result,
    analysisSnapshotTable as snapshot,
    conversationTable as conversation,
    polisConversationConfigTable as polis,
} from "../src/shared-backend/schema.js";
import { initializeValkey } from "../src/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "../src/shared-backend/valkeyQueues.js";

// One bounded rollout batch. Advancing the generation makes reruns skip
// already scheduled work, without changing any previously served snapshot.
const { after, limit } = z
    .object({
        after: z.coerce.number().int().nonnegative().default(0),
        limit: z.coerce.number().int().min(1).max(100).default(25),
    })
    .parse({ after: process.argv[2], limit: process.argv[3] });
const database = await createManagedPostgresDatabase({ config, log });
try {
    const valkey = await initializeValkey({
        valkeyUrl: config.QUEUE_VALKEY_URL,
        type: "Queue",
        log,
    });
    if (!valkey) throw new Error("Analysis queue is required");
    try {
        const batch = await database.db.transaction(async (tx) => {
            const currentResult = tx
                .select({ id: result.id })
                .from(result)
                .innerJoin(snapshot, eq(snapshot.id, result.analysisSnapshotId))
                .where(
                    and(
                        eq(snapshot.conversationId, conversation.id),
                        eq(snapshot.dataGeneration, polis.analysisDataGeneration),
                        eq(result.outcome, "success"),
                        eq(result.variantsEnabled, false),
                    ),
                );
            const rows = await tx
                .select({ id: conversation.id })
                .from(conversation)
                .innerJoin(polis, eq(polis.id, conversation.polisConfigId))
                .where(
                    and(
                        gt(conversation.id, after),
                        isNull(conversation.deletedAt),
                        isNotNull(conversation.currentContentId),
                        eq(conversation.isClosed, false),
                        eq(conversation.isImporting, false),
                        exists(currentResult),
                    ),
                )
                .orderBy(conversation.id)
                .limit(limit)
                .for("no key update", { of: conversation });
            const scheduled: number[] = [];
            for (const { id: conversationId } of rows) {
                if (
                    !(await hasActiveVotesForMathWork({
                        db: tx,
                        conversationId,
                    }))
                )
                    continue;
                await scheduleAnalysisUpdate({ db: tx, conversationId, log });
                scheduled.push(conversationId);
            }
            return { scheduled, last: rows.at(-1)?.id };
        });
        for (const id of batch.scheduled) {
            await valkey.zadd(VALKEY_QUEUE_KEYS.ANALYSIS_DIRTY, {
                [String(id)]: Date.now(),
            });
        }
        log.info(
            {
                event: "math_queue",
                conversationId: batch.last,
                count: batch.scheduled.length,
            },
            "[AnalysisScheduler] Variant refresh batch complete",
        );
    } finally {
        valkey.close();
    }
} finally {
    await database.close();
}
