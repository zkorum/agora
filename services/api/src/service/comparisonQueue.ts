import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";

export interface RankingRefreshTarget {
    conversationId: number;
    conversationSlugId: string;
}

export async function scheduleRankingStatsRefresh({
    valkey,
    ...target
}: RankingRefreshTarget & { valkey: Valkey | undefined }): Promise<void> {
    await wakeRankingStatsRefreshes({ valkey, targets: [target] });
}

/** Wake the ordinary scoring worker after commit; reconciliation recovers missed wakes. */
export async function wakeRankingStatsRefreshes({
    valkey,
    targets,
}: {
    valkey: Valkey | undefined;
    targets: readonly RankingRefreshTarget[];
}): Promise<void> {
    if (valkey === undefined || targets.length === 0) return;
    const members: Record<string, number> = {};
    for (const { conversationId, conversationSlugId } of targets) {
        members[`${String(conversationId)}:${conversationSlugId}`] = 0;
    }
    try {
        await valkey.zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, members);
    } catch (error) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error" },
            error,
        });
    }
}
