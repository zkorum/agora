import { and, eq, inArray } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import {
    contentTranslationWorkTable,
    rankingItemContentTranslationTable,
} from "@/shared-backend/schema.js";
import type { RankingItemDisplayedContent } from "@/shared/types/zod.js";
import type { ContentDisplayPreferences } from "./displayContent.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import {
    buildLocalizedRankingItemContent,
    type RankingItemLocalizedContentSource,
    toMissingContentTranslationStatus,
} from "./contentTranslationContent.js";
import { toRankingItemDisplayContent } from "./conversationContent.js";

export type RankingItemDisplayPreferences = ContentDisplayPreferences;

export interface RankingItemDisplaySource extends RankingItemLocalizedContentSource {
    permitsNewTranslation: boolean;
}

export async function buildRankingItemDisplayContentByContentId({
    db,
    sources,
    preferences,
}: {
    db: ReplicaDatabase;
    sources: RankingItemDisplaySource[];
    preferences: RankingItemDisplayPreferences;
}): Promise<Map<number, RankingItemDisplayedContent>> {
    const displays = new Map<number, RankingItemDisplayedContent>();
    // Bound IN lists for both completed translations and outstanding work.
    const batchSize = 1000;
    for (let offset = 0; offset < sources.length; offset += batchSize) {
        await addDisplayBatch({
            db,
            sources: sources.slice(offset, offset + batchSize),
            preferences,
            displays,
        });
    }
    return displays;
}

async function addDisplayBatch({
    db,
    sources,
    preferences,
    displays,
}: {
    db: ReplicaDatabase;
    sources: RankingItemDisplaySource[];
    preferences: RankingItemDisplayPreferences;
    displays: Map<number, RankingItemDisplayedContent>;
}): Promise<void> {
    const sourcesByContentId = new Map(
        sources.map((source) => [source.contentId, source]),
    );
    const translationRows = preferences.translationAllowed
        ? await db
              .select({
                  rankingItemContentId:
                      rankingItemContentTranslationTable.rankingItemContentId,
                  translatedContent:
                      rankingItemContentTranslationTable.translatedContent,
                  translatedTitle:
                      rankingItemContentTranslationTable.translatedTitle,
                  translatedBodyHtml:
                      rankingItemContentTranslationTable.translatedBodyHtml,
                  sourceLanguageCode:
                      rankingItemContentTranslationTable.sourceLanguageCode,
                  sourceRawLanguageCode:
                      rankingItemContentTranslationTable.sourceRawLanguageCode,
                  sourceLanguageProvider:
                      rankingItemContentTranslationTable.sourceLanguageProvider,
                  sourceLanguageConfidence:
                      rankingItemContentTranslationTable.sourceLanguageConfidence,
              })
              .from(rankingItemContentTranslationTable)
              .where(
                  and(
                      inArray(
                          rankingItemContentTranslationTable.rankingItemContentId,
                          [...sourcesByContentId.keys()],
                      ),
                      eq(
                          rankingItemContentTranslationTable.displayLanguageCode,
                          preferences.targetLanguage,
                      ),
                  ),
              )
        : [];

    const translationsByContentId = new Map<
        number,
        (typeof translationRows)[number]
    >();
    for (const translation of translationRows) {
        const source = sourcesByContentId.get(translation.rankingItemContentId);
        if (
            source !== undefined &&
            translationSourceMatchesCurrentSource({
                translationSourceLanguageCode: translation.sourceLanguageCode,
                currentSourceLanguageCode: source.sourceLanguageCode,
            })
        ) {
            translationsByContentId.set(
                translation.rankingItemContentId,
                translation,
            );
        }
    }

    const pendingContentIds = sources
        .filter(
            (source) =>
                source.permitsNewTranslation &&
                !translationsByContentId.has(source.contentId),
        )
        .map((source) => source.contentId);
    const workRows =
        preferences.translationAllowed && pendingContentIds.length > 0
            ? await db
                  .select({
                      rankingItemContentId:
                          contentTranslationWorkTable.rankingItemContentId,
                      status: contentTranslationWorkTable.status,
                  })
                  .from(contentTranslationWorkTable)
                  .where(
                      and(
                          eq(
                              contentTranslationWorkTable.sourceKind,
                              "ranking_item",
                          ),
                          inArray(
                              contentTranslationWorkTable.rankingItemContentId,
                              pendingContentIds,
                          ),
                          eq(
                              contentTranslationWorkTable.displayLanguageCode,
                              preferences.targetLanguage,
                          ),
                      ),
                  )
            : [];
    const missingTranslationStatusByContentId = new Map(
        workRows.flatMap((row) =>
            row.rankingItemContentId === null
                ? []
                : [
                      [
                          row.rankingItemContentId,
                          toMissingContentTranslationStatus(row.status),
                      ] as const,
                  ],
        ),
    );

    for (const source of sources) {
        const translation = translationsByContentId.get(source.contentId);
        const { permitsNewTranslation } = source;
        const { content } = buildLocalizedRankingItemContent({
            source,
            translation,
            targetLanguageCode: preferences.targetLanguage,
            missingTranslationStatus:
                translation === undefined
                    ? (missingTranslationStatusByContentId.get(
                          source.contentId,
                      ) ?? "not_requested")
                    : "not_requested",
        });
        const displayContent = toRankingItemDisplayContent({
            content,
            translationAllowed:
                preferences.translationAllowed &&
                (permitsNewTranslation || translation !== undefined),
            displayLanguage: preferences.displayLanguage,
            spokenLanguages: preferences.spokenLanguages,
        });
        displays.set(
            source.contentId,
            permitsNewTranslation
                ? displayContent
                : { ...displayContent, translationControl: null },
        );
    }
}
