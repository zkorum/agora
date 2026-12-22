import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationTable,
    conversationContentTable,
    projectTable,
    projectContentTable,
    projectTranslationTargetLanguageTable as target,
} from "@/shared-backend/schema.js";
import { projectTranslationPolicyFromSource } from "./translationLanguageSetting.js";

export async function readConversationTranslationPolicy({
    tx,
    conversationSlugId,
    conversationId,
    expectedProjectId,
}: {
    tx: PostgresJsDatabase;
    expectedProjectId?: number;
} & (
    | { conversationSlugId: string; conversationId?: never }
    | { conversationId: number; conversationSlugId?: never }
)) {
    const rows = await tx
        .select({
            conversationId: conversationTable.id,
            contentId: conversationContentTable.id,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            targetLanguageCode: target.languageCode,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .leftJoin(
            target,
            and(
                eq(target.projectId, projectTable.id),
                isNull(target.deletedAt),
            ),
        )
        .where(
            and(
                conversationId === undefined
                    ? eq(conversationTable.slugId, conversationSlugId)
                    : eq(conversationTable.id, conversationId),
                expectedProjectId === undefined
                    ? undefined
                    : eq(projectTable.id, expectedProjectId),
                eq(conversationTable.isImporting, false),
                isNull(conversationTable.deletedAt),
                isNull(projectTable.deletedAt),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .orderBy(target.id);
    const source = rows.at(0);
    if (source === undefined) return undefined;
    return {
        conversationId: source.conversationId,
        contentId: source.contentId,
        policy: projectTranslationPolicyFromSource({
            ...source,
            targetLanguageCodes: rows.flatMap((row) =>
                row.targetLanguageCode === null ? [] : [row.targetLanguageCode],
            ),
        }),
    };
}
