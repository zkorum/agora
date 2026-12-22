import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";

export interface RankingRefreshTarget {
    conversationId: number;
    conversationSlugId: string;
}

export async function enqueueRankingRefreshes({
    valkey,
    targets,
    weight,
}: {
    valkey: Valkey;
    targets: readonly RankingRefreshTarget[];
    weight: number;
}) {
    const members: Record<string, number> = {};
    for (const { conversationId, conversationSlugId } of targets) {
        members[`${String(conversationId)}:${conversationSlugId}`] = weight;
    }
    await valkey.zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, members);
}

export async function scheduleRankingStatsRefresh({
    valkey,
    weight,
    ...target
}: RankingRefreshTarget & {
    valkey: Valkey | undefined;
    weight?: number;
}): Promise<void> {
    await wakeRankingStatsRefreshes({ valkey, targets: [target], weight });
}

/** Wake the ordinary scoring worker after commit; reconciliation recovers missed wakes. */
export async function wakeRankingStatsRefreshes({
    valkey,
    targets,
    weight = 0,
}: {
    valkey: Valkey | undefined;
    targets: readonly RankingRefreshTarget[];
    weight?: number;
}): Promise<void> {
    if (valkey === undefined || targets.length === 0) return;
    try {
        await enqueueRankingRefreshes({ valkey, targets, weight });
    } catch (error) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "dependency_failed", failure: "rankingWakeup" },
            error,
        });
    }
}
