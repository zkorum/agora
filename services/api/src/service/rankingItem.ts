import {
    rankingItemTable,
    rankingItemContentTable,
    conversationTable,
} from "@/shared-backend/schema.js";
import {
    getPrimaryDatabase,
    getReplicaDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { eq, and, inArray, isNotNull, isNull, asc } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import { generateRandomSlugId } from "@/crypto.js";
import { useCommonPost } from "./common.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { computeItemSnapshot, lockRankingScoringConfig } from "./comparison.js";
import type {
    PrioritizationItem,
    PrioritizationItemsFetchResponse,
} from "@/shared/types/dto.js";
import type { RankingItemLifecycleStatus } from "@/shared/types/zod.js";
import { log } from "@/app.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import {
    contentLanguageMetadataUpdateValues,
    type ContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import type { RankingItemDisplayPreferences } from "./rankingItemDisplay.js";
import {
    currentPrioritizationItemsQuery,
    displayCurrentPrioritizationItems,
    type PrioritizationItemLifecycleFilter,
} from "./currentPrioritizationItems.js";
import type { RankingItemContentSource } from "./contentTranslation.js";
import type { PrioritizationItemDocument } from "@/shared/prioritizationItemContent.js";

type RankingItemBody =
    | { bodyHtml: string; bodyPlainText: string }
    | { bodyHtml: null; bodyPlainText: null };

export type NormalizedRankingItemContent = RankingItemBody & {
    title: string;
    document: PrioritizationItemDocument;
    sourceLanguageMetadata: ContentLanguageMetadata;
};

/** The legacy projection is still used for exact historical snapshot matching. */
export function nativeRankingItemContent(input: {
    document: PrioritizationItemDocument;
    sourceLanguageMetadata: ContentLanguageMetadata;
}): NormalizedRankingItemContent {
    return {
        ...input,
        title: input.document.content,
        bodyHtml: null,
        bodyPlainText: null,
    };
}

export function rankingItemVersionValues(input: NormalizedRankingItemContent) {
    return {
        ...input.document,
        title: input.title,
        body: input.bodyHtml,
        bodyPlainText: input.bodyPlainText,
        ...contentLanguageMetadataUpdateValues(input.sourceLanguageMetadata),
    };
}

export function markRankingScoringDirty({
    valkey,
    conversationId,
    conversationSlugId,
}: {
    valkey: Valkey | undefined;
    conversationId: number;
    conversationSlugId: string;
}): void {
    if (valkey === undefined) return;
    const member = `${String(conversationId)}:${conversationSlugId}`;
    valkey
        .zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, { [member]: 0 })
        .catch((error: unknown) => {
            log.error(
                error,
                `[RankingItem] Failed to ZADD scoring:dirty:solidago for ${member}`,
            );
        });
}

interface CreateRankingItemProps {
    tx: PostgresTransaction;
    conversationId: number;
    conversationSlugId: string;
    conversationContentId: number;
    authorId: string;
    isSeed: boolean;
}

interface NewRankingItem {
    newSourceVersion?: string;
    slugId?: string;
    position?: number;
    normalizedContent: NormalizedRankingItemContent;
    originKind?: "copy" | "adaptation";
}

/** Match RETURNING rows by identity rather than relying on PostgreSQL row order. */
export async function createRankingItems({
    tx,
    conversationSlugId,
    conversationId,
    conversationContentId,
    authorId,
    isSeed,
    items,
}: CreateRankingItemProps & { items: readonly NewRankingItem[] }) {
    const created: {
        slugId: string;
        itemId: number;
        contentSource: RankingItemContentSource;
    }[] = [];
    const now = new Date();
    const batchSize = 128;
    for (let offset = 0; offset < items.length; offset += batchSize) {
        const batch = items.slice(offset, offset + batchSize).map((item) => ({
            ...item,
            slugId: item.slugId ?? generateRandomSlugId(),
        }));
        const roots = await tx
            .insert(rankingItemTable)
            .values(
                batch.map(({ slugId, position }) => ({
                    slugId,
                    position,
                    authorId,
                    conversationId,
                    isSeed,
                    lifecycleStatus: "active" as const,
                    createdAt: now,
                    updatedAt: now,
                })),
            )
            .returning({
                id: rankingItemTable.id,
                slugId: rankingItemTable.slugId,
            });
        const ids = new Map(roots.map((row) => [row.slugId, row.id]));
        const identified = batch.map((item) => {
            const id = ids.get(item.slugId);
            if (id === undefined)
                throw new Error("Missing inserted ranking item");
            return { ...item, id };
        });
        const versions = await tx
            .insert(rankingItemContentTable)
            .values(
                identified.map(
                    ({
                        id,
                        normalizedContent,
                        originKind,
                        newSourceVersion,
                    }) => ({
                        publicId: newSourceVersion,
                        rankingItemId: id,
                        conversationContentId,
                        ...rankingItemVersionValues(normalizedContent),
                        originKind,
                        createdAt: now,
                    }),
                ),
            )
            .returning({
                id: rankingItemContentTable.id,
                publicId: rankingItemContentTable.publicId,
                itemId: rankingItemContentTable.rankingItemId,
            });
        await tx
            .update(rankingItemTable)
            .set({ currentContentId: rankingItemContentTable.id })
            .from(rankingItemContentTable)
            .where(
                and(
                    eq(
                        rankingItemTable.id,
                        rankingItemContentTable.rankingItemId,
                    ),
                    inArray(
                        rankingItemContentTable.id,
                        versions.map((row) => row.id),
                    ),
                ),
            );
        const byItem = new Map(versions.map((row) => [row.itemId, row]));
        for (const { id, slugId, normalizedContent } of identified) {
            const version = byItem.get(id);
            if (!version)
                throw new Error("Missing inserted ranking item version");
            created.push({
                itemId: id,
                slugId,
                contentSource: {
                    conversationId,
                    conversationSlugId,
                    itemSlugId: slugId,
                    contentId: version.id,
                    publicId: version.publicId,
                    content: normalizedContent.document.content,
                    ...normalizedContent.sourceLanguageMetadata,
                },
            });
        }
    }
    return created;
}

export async function createRankingItem({
    newSourceVersion,
    position,
    normalizedContent,
    originKind,
    ...context
}: CreateRankingItemProps & NewRankingItem) {
    const [item] = await createRankingItems({
        ...context,
        items: [{ position, normalizedContent, originKind, newSourceVersion }],
    });
    return item;
}

interface FetchRankingItemsProps {
    db: PostgresDatabase;
    conversationSlugId: string;
    displayPreferences: RankingItemDisplayPreferences;
    lifecycleFilter?: PrioritizationItemLifecycleFilter;
}

export async function fetchRankingItems({
    db: database,
    conversationSlugId,
    displayPreferences,
    lifecycleFilter = "active",
}: FetchRankingItemsProps): Promise<PrioritizationItemsFetchResponse> {
    // The project admission and selected versions must not resurrect removed content.
    const db = getPrimaryDatabase(database);
    const conversations = await db
        .select({
            id: conversationTable.id,
            visibility: conversationTable.communityResultsVisibility,
            isClosed: conversationTable.isClosed,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(db),
            ),
        );
    const conversation = conversations.at(0);
    if (conversation === undefined)
        throw httpErrors.notFound("Conversation slugId not found");
    const conversationId = conversation.id;
    const showRanking =
        getCommunityResultsRestriction(conversation) === undefined;

    const rows = await currentPrioritizationItemsQuery({
        db,
        conversationId,
        lifecycleFilter,
    }).orderBy(asc(rankingItemTable.position), asc(rankingItemTable.id));
    const displayed = await displayCurrentPrioritizationItems({
        // Only translation display for admitted immutable versions may lag.
        // The edit preview supplies an explicit primary even for this read.
        db: getReplicaDatabase(database),
        rows,
        conversationSlugId,
        displayPreferences,
    });
    const items: PrioritizationItem[] = displayed.map((r) => ({
        slugId: r.slugId,
        displayContent: r.displayContent,
        lifecycleStatus: r.lifecycleStatus,
        externalUrl: r.externalUrl,
        snapshotScore: showRanking ? r.snapshotScore : null,
        snapshotRank: showRanking ? r.snapshotRank : null,
        snapshotParticipantCount: r.snapshotParticipantCount,
        createdAt: r.createdAt.toISOString(),
    }));

    return { items };
}

interface UpdateRankingItemLifecycleProps {
    db: PostgresDatabase;
    conversationSlugId: string;
    itemSlugId: string;
    newStatus: RankingItemLifecycleStatus;
    requestingUserId: string;
    valkey?: Valkey;
}

export async function updateRankingItemLifecycle({
    db,
    conversationSlugId,
    itemSlugId,
    newStatus,
    valkey,
}: UpdateRankingItemLifecycleProps): Promise<void> {
    const { id: conversationId } =
        await useCommonPost().getPostMetadataFromSlugId({
            db,
            conversationSlugId,
        });

    const now = new Date();
    const transition = await db.transaction(async (tx) => {
        const activities = await tx
            .select({
                prioritizationType: conversationTable.prioritizationType,
            })
            .from(conversationTable)
            .where(eq(conversationTable.id, conversationId))
            .for("share");
        if (activities.at(0)?.prioritizationType !== "comparisons")
            throw httpErrors.badRequest(
                "Item lifecycle changes require a comparison activity",
            );
        await lockRankingScoringConfig({ db: tx, conversationId });
        const itemRows = await tx
            .select({
                id: rankingItemTable.id,
                lifecycleStatus: rankingItemTable.lifecycleStatus,
            })
            .from(rankingItemTable)
            .where(
                and(
                    eq(rankingItemTable.slugId, itemSlugId),
                    eq(rankingItemTable.conversationId, conversationId),
                    isNotNull(rankingItemTable.currentContentId),
                    isNull(rankingItemTable.deletedAt),
                    isNull(rankingItemTable.accountHiddenAt),
                ),
            )
            .for("update");
        const item = itemRows.at(0);
        if (item === undefined) {
            throw httpErrors.notFound("Ranking item not found");
        }
        if (item.lifecycleStatus === newStatus) {
            return { changed: false };
        }

        const wasActive =
            item.lifecycleStatus === "active" ||
            item.lifecycleStatus === "in_progress";
        const isDeactivating =
            newStatus === "completed" || newStatus === "canceled";
        const snapshot =
            wasActive && isDeactivating
                ? await computeItemSnapshot({
                      db: tx,
                      conversationId,
                      itemSlugId,
                  })
                : undefined;
        const isReactivating =
            newStatus === "active" || newStatus === "in_progress";
        await tx
            .update(rankingItemTable)
            .set({
                lifecycleStatus: newStatus,
                snapshotRankingScoreId:
                    snapshot !== undefined
                        ? snapshot.snapshotRankingScoreId
                        : isReactivating
                          ? null
                          : undefined,
                snapshotScore:
                    snapshot !== undefined
                        ? snapshot.snapshotScore
                        : isReactivating
                          ? null
                          : undefined,
                snapshotRank:
                    snapshot !== undefined
                        ? snapshot.snapshotRank
                        : isReactivating
                          ? null
                          : undefined,
                snapshotParticipantCount:
                    snapshot !== undefined
                        ? snapshot.snapshotParticipantCount
                        : isReactivating
                          ? null
                          : undefined,
                updatedAt: now,
            })
            .where(eq(rankingItemTable.id, item.id));
        return { changed: true, snapshot };
    });
    if (!transition.changed) {
        return;
    }
    if (transition.snapshot !== undefined) {
        log.info(
            `[RankingItem] Item ${itemSlugId} transitioned to ${newStatus} with snapshot: score=${String(transition.snapshot.snapshotScore)}, rank=${String(transition.snapshot.snapshotRank)}`,
        );
    } else {
        log.info(
            `[RankingItem] Item ${itemSlugId} transitioned to ${newStatus}`,
        );
    }

    markRankingScoringDirty({ valkey, conversationId, conversationSlugId });
}
