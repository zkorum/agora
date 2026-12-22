import { and, eq, inArray } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationTable,
    gatheringFieldTable,
    gatheringFieldTranslationTable,
} from "@/shared-backend/schema.js";
import type { TranslationWorkInput } from "./contentTranslation.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

export async function* gatheringTranslationBatches({
    tx,
    conversationIds,
    targetLanguageCodes,
}: {
    tx: PostgresTransaction;
    conversationIds: number[];
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
}) {
    if (!targetLanguageCodes.length) return;
    const fields = await tx
        .select({
            id: gatheringFieldTable.id,
            conversationId: conversationTable.id,
        })
        .from(gatheringFieldTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.gatheringConfigId,
                gatheringFieldTable.configId,
            ),
        )
        .where(inArray(conversationTable.id, conversationIds));
    if (fields.length > 0) {
        const translated = await tx
            .select({
                id: gatheringFieldTranslationTable.fieldId,
                language: gatheringFieldTranslationTable.displayLanguageCode,
            })
            .from(gatheringFieldTranslationTable)
            .where(
                and(
                    inArray(
                        gatheringFieldTranslationTable.fieldId,
                        fields.map(({ id }) => id),
                    ),
                    inArray(
                        gatheringFieldTranslationTable.displayLanguageCode,
                        [...targetLanguageCodes],
                    ),
                ),
            );
        const byLanguage = new Map<
            SupportedDisplayLanguageCodes,
            Set<string>
        >();
        for (const { id, language } of translated) {
            const ids = byLanguage.get(language) ?? new Set<string>();
            ids.add(id);
            byLanguage.set(language, ids);
        }
        for (const targetLanguageCode of targetLanguageCodes) {
            const translatedIds = byLanguage.get(targetLanguageCode);
            const inputs: TranslationWorkInput[] = fields
                .filter(({ id }) => !translatedIds?.has(id))
                .map(({ id, conversationId }) => ({
                    sourceKind: "gathering_field",
                    conversationId,
                    gatheringFieldId: id,
                    targetLanguageCode,
                }));
            yield inputs;
        }
    }
}
