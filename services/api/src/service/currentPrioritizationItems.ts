import { httpErrors } from "@fastify/sensible";
import { and, eq, inArray } from "drizzle-orm";
import type { ReplicaDatabase } from "@/shared-backend/db.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    rankingItemContentTable,
    rankingItemExternalSourceTable,
    rankingItemTable,
    rankingScoreEntityTable,
    userTable,
} from "@/shared-backend/schema.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import type { RankingItemLifecycleStatus } from "@/shared/types/zod.js";
import {
    buildRankingItemDisplayContentByContentId,
    type RankingItemDisplayPreferences,
    type RankingItemDisplaySource,
} from "./rankingItemDisplay.js";

export type PrioritizationItemLifecycleFilter =
    | RankingItemLifecycleStatus
    | "all";

export function currentPrioritizationItemsQuery({
    db,
    conversationId,
    lifecycleFilter,
}: {
    db: ReplicaDatabase;
    conversationId: number;
    lifecycleFilter: PrioritizationItemLifecycleFilter;
}) {
    const statuses: RankingItemLifecycleStatus[] =
        lifecycleFilter === "all"
            ? ["active", "completed", "in_progress", "canceled"]
            : lifecycleFilter === "active"
              ? ["active", "in_progress"]
              : [lifecycleFilter];

    const item = rankingItemTable;
    const content = rankingItemContentTable;
    const external = rankingItemExternalSourceTable;
    const score = rankingScoreEntityTable;
    return db
        .select({
            slugId: item.slugId,
            isSeed: item.isSeed,
            originKind: content.originKind,
            externalId: external.id,
            source: {
                contentId: content.id,
                publicId: content.publicId,
                content: content.content,
                sourceLanguageCode: content.sourceLanguageCode,
                sourceRawLanguageCode: content.sourceRawLanguageCode,
                sourceLanguageProvider: content.sourceLanguageProvider,
                sourceLanguageConfidence: content.sourceLanguageConfidence,
            },
            lifecycleStatus: item.lifecycleStatus,
            snapshotScore: score.displayScore,
            snapshotRank: item.snapshotRank,
            snapshotParticipantCount: item.snapshotParticipantCount,
            externalUrl: external.externalUrl,
            createdAt: item.createdAt,
        })
        .from(item)
        .leftJoin(userTable, eq(userTable.id, item.authorId))
        .innerJoin(content, eq(content.id, item.currentContentId))
        .leftJoin(external, eq(external.rankingItemId, item.id))
        .leftJoin(
            score,
            and(
                eq(score.rankingScoreId, item.snapshotRankingScoreId),
                eq(score.entitySlugId, item.slugId),
            ),
        )
        .where(
            and(
                eq(item.conversationId, conversationId),
                currentRankingItemSourceCondition(),
                inArray(item.lifecycleStatus, statuses),
            ),
        );
}

export async function displayCurrentPrioritizationItems({
    db,
    rows,
    conversationSlugId,
    displayPreferences,
}: {
    db: ReplicaDatabase;
    rows: Awaited<ReturnType<typeof currentPrioritizationItemsQuery>>;
    conversationSlugId: string;
    displayPreferences: RankingItemDisplayPreferences;
}) {
    const sources = rows.map(
        ({ slugId, source }): RankingItemDisplaySource => ({
            ...source,
            conversationSlugId,
            itemSlugId: slugId,
            content: requireRankingItemDocument(source.content),
            permitsNewTranslation: true,
        }),
    );
    const displays = await buildRankingItemDisplayContentByContentId({
        db,
        sources,
        preferences: displayPreferences,
    });
    return rows.map(({ source, isSeed, externalId, ...item }) => {
        const displayContent = displays.get(source.contentId);
        if (displayContent === undefined) {
            throw httpErrors.internalServerError(
                "Failed to build ranking item display content",
            );
        }
        return {
            ...item,
            displayContent,
            isSeed,
            participantSubmitted: !isSeed && externalId === null,
        };
    });
}
