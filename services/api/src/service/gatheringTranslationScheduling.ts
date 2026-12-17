import type { PostgresTransaction } from "@/shared-backend/db.js";
import { createEagerTranslationWorkBatch } from "./contentTranslation.js";
import { readConversationTranslationPolicy } from "./conversationTranslationPolicy.js";
import {
    gatheringTranslationBatches,
    type GatheringTranslationScheduleScope,
} from "./gatheringTranslationSources.js";

export type { GatheringTranslationScheduleScope };

export async function createEagerGatheringTranslationWork({
    tx,
    conversationSlugId,
    now,
    scope,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
    now: Date;
    scope: GatheringTranslationScheduleScope;
}): Promise<number[]> {
    const conversation = await readConversationTranslationPolicy({
        tx,
        conversationSlugId,
    });
    if (!conversation?.policy.dynamicTranslationEnabled) return [];
    const targetLanguageCodes =
        conversation.policy.effectiveTargetLanguageCodes;
    if (!targetLanguageCodes.length) return [];
    const workIds: number[] = [];
    for await (const inputs of gatheringTranslationBatches({
        tx,
        conversationIds: [conversation.conversationId],
        targetLanguageCodes,
        scope,
    })) {
        workIds.push(
            ...(await createEagerTranslationWorkBatch({ db: tx, inputs, now })),
        );
    }
    return workIds;
}
