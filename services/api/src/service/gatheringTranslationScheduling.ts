import type { PostgresTransaction } from "@/shared-backend/db.js";
import { createEagerTranslationWorkBatch } from "./contentTranslation.js";
import { readConversationTranslationPolicy } from "./conversationTranslationPolicy.js";
import { gatheringTranslationBatches } from "./gatheringTranslationSources.js";

export async function createEagerGatheringTranslationWork({
    tx,
    conversationSlugId,
    now,
}: {
    tx: PostgresTransaction;
    conversationSlugId: string;
    now: Date;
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
    })) {
        workIds.push(
            ...(await createEagerTranslationWorkBatch({ db: tx, inputs, now })),
        );
    }
    return workIds;
}
