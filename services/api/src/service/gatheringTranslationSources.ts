import { and, asc, count, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationTable,
    gatheringConfigTable,
    gatheringFieldTable,
    gatheringFieldTranslationTable,
    gatheringResponseTable,
    gatheringAnswerTable,
    gatheringAnswerTranslationTable,
} from "@/shared-backend/schema.js";
import type { TranslationWorkInput } from "./contentTranslation.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { gatheringResponseEligibility } from "./gatheringEligibility.js";

const TRANSLATION_SOURCE_PAGE_SIZE = 500;
export type GatheringTranslationScheduleScope =
    | { kind: "conversation" }
    | { kind: "response"; contentId: number };

/** Callers retain the conversation lifecycle lock so pagination sees a stable source set.
 * Schedule references in bounded batches, without loading original or translated text.
 */
export async function* gatheringTranslationBatches({
    tx,
    conversationIds,
    targetLanguageCodes,
    scope,
}: {
    tx: PostgresTransaction;
    conversationIds: number[];
    targetLanguageCodes: readonly SupportedDisplayLanguageCodes[];
    scope: GatheringTranslationScheduleScope;
}) {
    if (scope.kind === "conversation") {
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
            for (const targetLanguageCode of targetLanguageCodes) {
                const translated = await tx
                    .select({ id: gatheringFieldTranslationTable.fieldId })
                    .from(gatheringFieldTranslationTable)
                    .where(
                        and(
                            inArray(
                                gatheringFieldTranslationTable.fieldId,
                                fields.map(({ id }) => id),
                            ),
                            eq(
                                gatheringFieldTranslationTable.displayLanguageCode,
                                targetLanguageCode,
                            ),
                        ),
                    );
                const translatedIds = new Set(translated.map(({ id }) => id));
                const inputs: TranslationWorkInput[] = fields
                    .filter(({ id }) => !translatedIds.has(id))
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
    let afterResponseId: number | undefined;
    while (true) {
        const page = await tx
            .select({
                responseId: gatheringResponseTable.id,
                conversationId: gatheringResponseTable.conversationId,
                contentId: gatheringResponseTable.currentContentId,
            })
            .from(gatheringResponseTable)
            .innerJoin(
                gatheringConfigTable,
                eq(gatheringConfigTable.id, gatheringResponseTable.configId),
            )
            .where(
                and(
                    inArray(
                        gatheringResponseTable.conversationId,
                        conversationIds,
                    ),
                    eq(gatheringConfigTable.responseVisibility, "everyone"),
                    // A language change or amendment can revisit the whole
                    // collection. Participant text still requires a reader request.
                    eq(gatheringResponseTable.isSeed, true),
                    or(
                        isNull(gatheringResponseTable.moderation),
                        eq(gatheringResponseTable.moderation, "move"),
                    ),
                    gatheringResponseEligibility(tx),
                    afterResponseId === undefined
                        ? undefined
                        : gt(gatheringResponseTable.id, afterResponseId),
                    scope.kind === "response"
                        ? eq(
                              gatheringResponseTable.currentContentId,
                              scope.contentId,
                          )
                        : undefined,
                ),
            )
            .orderBy(asc(gatheringResponseTable.id))
            .limit(TRANSLATION_SOURCE_PAGE_SIZE);
        const contentIds = page.flatMap(({ contentId }) =>
            contentId === null ? [] : [contentId],
        );
        if (contentIds.length > 0) {
            for (const targetLanguageCode of targetLanguageCodes) {
                const coverage = await tx
                    .select({
                        contentId: gatheringAnswerTable.contentId,
                        answerCount: count(),
                        translatedCount: count(
                            gatheringAnswerTranslationTable.fieldId,
                        ),
                    })
                    .from(gatheringAnswerTable)
                    .leftJoin(
                        gatheringAnswerTranslationTable,
                        and(
                            eq(
                                gatheringAnswerTranslationTable.contentId,
                                gatheringAnswerTable.contentId,
                            ),
                            eq(
                                gatheringAnswerTranslationTable.fieldId,
                                gatheringAnswerTable.fieldId,
                            ),
                            eq(
                                gatheringAnswerTranslationTable.displayLanguageCode,
                                targetLanguageCode,
                            ),
                        ),
                    )
                    .where(inArray(gatheringAnswerTable.contentId, contentIds))
                    .groupBy(gatheringAnswerTable.contentId);
                const missing = new Set(
                    coverage
                        .filter(
                            ({ answerCount, translatedCount }) =>
                                translatedCount !== answerCount,
                        )
                        .map(({ contentId }) => contentId),
                );
                const inputs: TranslationWorkInput[] = [];
                for (const { conversationId, contentId } of page) {
                    if (contentId === null || !missing.has(contentId)) continue;
                    inputs.push({
                        sourceKind: "gathering_response",
                        conversationId,
                        gatheringResponseContentId: contentId,
                        targetLanguageCode,
                    });
                }
                yield inputs;
            }
        }
        const last = page.at(-1);
        if (last === undefined || page.length < TRANSLATION_SOURCE_PAGE_SIZE)
            break;
        afterResponseId = last.responseId;
    }
}
