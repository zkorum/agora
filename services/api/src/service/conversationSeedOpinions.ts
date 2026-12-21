import { and, asc, eq, exists, isNotNull, isNull, sql } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    opinionContentTable,
    opinionTable,
    opinionModerationTable,
    rankingItemContentTable,
    rankingItemTable,
    userTable,
    conversationTable,
    rankingConversationConfigTable,
} from "@/shared-backend/schema.js";
import type { GetConversationForEditResponse } from "@/shared/types/dto.js";
import type {
    ConversationType,
    DisplayedOpinionItem,
} from "@/shared/types/zod.js";
import {
    normalizeUserRichTextInput,
    type NormalizedUserRichText,
} from "./richText.js";
import type { UpdateConversationResponse } from "@/shared/types/dto.js";
import {
    type ContentLanguageMetadata,
    type ContentLanguageMetadataResolver,
} from "./contentLanguageMetadata.js";
import { postNewOpinion } from "./comment.js";
import { getOpinionEditingAvailability } from "./opinionPermissions.js";
import { getOpinionIdsWithBlockingVotes } from "./opinionVoteEligibility.js";
import { createRankingItems, nativeRankingItemContent } from "./rankingItem.js";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { lockRankingScoringConfig } from "./comparison.js";
import type { RankingItemContentSource } from "./contentTranslation.js";
import {
    mappingSeedSourceCondition,
    rankingSeedHasVotes,
    type MappingSeedScope,
} from "./seedOpinionEditability.js";
import { currentRankingItemSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { queueComparisonItemsUpdatedEvent } from "./realtimeEventOutbox.js";
const LANGUAGE_DETECTION_BATCH_SIZE = 5;

export function normalizeSeedOpinionList({
    opinions,
    conversationType,
}: {
    opinions: readonly string[];
    conversationType: ConversationType;
}):
    | { success: true; opinions: NormalizedUserRichText[] }
    | Extract<UpdateConversationResponse, { reason: "invalid_seed_opinion" }> {
    const normalized: NormalizedUserRichText[] = [];
    for (const [index, html] of opinions.entries()) {
        const result = normalizeUserRichTextInput({
            html,
            validationMode:
                conversationType === "prioritizing"
                    ? "ranking_item"
                    : "opinion",
        });
        if (!result.success)
            return {
                success: false,
                reason: "invalid_seed_opinion",
                seedOpinionFailure: {
                    index,
                    reason: result.reason,
                    count: result.count,
                    limit: result.limit,
                },
            };
        normalized.push(result.content);
    }
    return { success: true, opinions: normalized };
}

export async function appendConversationSeedOpinions({
    db,
    opinions,
    conversation,
    userId,
    resolveLanguageMetadata,
    useGoogleLanguageDetection,
    now,
}: {
    db: PostgresTransaction;
    opinions: readonly (NormalizedUserRichText & { itemSlugId?: string })[];
    conversation: {
        id: number;
        slugId: string;
        contentId: number;
        conversationType: ConversationType;
    };
    userId: string;
    resolveLanguageMetadata: ContentLanguageMetadataResolver;
    useGoogleLanguageDetection: boolean;
    now: Date;
}): Promise<{
    addedSeedOpinions: ConversationSeedOpinion[];
    addedOpinions: DisplayedOpinionItem[];
    rankingItemSources: RankingItemContentSource[];
}> {
    const addedSeedOpinions: ConversationSeedOpinion[] = [];
    const addedOpinions: DisplayedOpinionItem[] = [];
    const rankingItemSources: RankingItemContentSource[] = [];
    if (opinions.length === 0)
        return { addedSeedOpinions, addedOpinions, rankingItemSources };
    if (conversation.conversationType === "gathering")
        throw httpErrors.badRequest("Gathering does not support seed statements");

    // Bound provider concurrency and resolve languages before the sequential persistence loop.
    // Prepared content is reused by both persisters instead of sanitizing/detecting it again.
    const prepared: (NormalizedUserRichText & {
        itemSlugId?: string;
        sourceLanguageMetadata: ContentLanguageMetadata;
    })[] = [];
    for (
        let offset = 0;
        offset < opinions.length;
        offset += LANGUAGE_DETECTION_BATCH_SIZE
    ) {
        const batch = await Promise.all(
            opinions
                .slice(offset, offset + LANGUAGE_DETECTION_BATCH_SIZE)
                .map(async (content) => ({
                    ...content,
                    sourceLanguageMetadata: await resolveLanguageMetadata({
                        text: content.plainText,
                        useGoogleLanguageDetection,
                    }),
                })),
        );
        prepared.push(...batch);
    }
    if (conversation.conversationType === "prioritizing") {
        await lockRankingScoringConfig({ db, conversationId: conversation.id });
        const items = await createRankingItems({
            tx: db,
            conversationId: conversation.id,
            conversationSlugId: conversation.slugId,
            conversationContentId: conversation.contentId,
            authorId: userId,
            isSeed: true,
            items: prepared.map((content) => ({
                slugId: content.itemSlugId,
                normalizedContent: nativeRankingItemContent({
                    document: {
                        content: content.html,
                        contentPlainText: content.plainText,
                    },
                    sourceLanguageMetadata: content.sourceLanguageMetadata,
                }),
            })),
        });
        for (const item of items) {
            addedSeedOpinions.push({
                slugId: item.slugId,
                content: item.contentSource.content,
            });
            rankingItemSources.push(item.contentSource);
        }
        await db
            .update(rankingConversationConfigTable)
            .set({
                itemCount: sql`${rankingConversationConfigTable.itemCount} + ${addedSeedOpinions.length}`,
                totalItemCount: sql`${rankingConversationConfigTable.totalItemCount} + ${addedSeedOpinions.length}`,
                updatedAt: now,
            })
            .from(conversationTable)
            .where(
                and(
                    eq(conversationTable.id, conversation.id),
                    eq(
                        rankingConversationConfigTable.id,
                        conversationTable.rankingConfigId,
                    ),
                ),
            );
        await queueComparisonItemsUpdatedEvent({
            db,
            conversationSlugId: conversation.slugId,
        });
    } else {
        for (const content of prepared) {
            const opinion = await postNewOpinion({
                db,
                tx: db,
                normalizedContent: content,
                conversationSlugId: conversation.slugId,
                now,
                isSeed: true,
                useGoogleLanguageDetection,
                conversationMetadata: {
                    conversationId: conversation.id,
                    conversationContentId: conversation.contentId,
                    conversationAuthorId: userId,
                },
            });
            addedSeedOpinions.push({
                slugId: opinion.opinionSlugId,
                content: opinion.opinionItem.opinion,
            });
            addedOpinions.push(opinion.displayedOpinionItem);
        }
    }
    return { addedSeedOpinions, addedOpinions, rankingItemSources };
}

type ConversationSeedOpinion = NonNullable<
    Extract<UpdateConversationResponse, { success: true }>["addedSeedOpinions"]
>[number];
type EditableSeedOpinion = Extract<
    GetConversationForEditResponse,
    { success: true }
>["seedOpinions"][number];

export async function fetchConversationSeedOpinions({
    db,
    conversationId,
    conversationType,
    externalSourceManaged = false,
    isClosed = false,
    mappingSeedScope = "legacy_edit",
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    conversationType: ConversationType;
    externalSourceManaged?: boolean;
    isClosed?: boolean;
    mappingSeedScope?: MappingSeedScope;
}): Promise<EditableSeedOpinion[]> {
    if (conversationType === "gathering") return [];
    if (conversationType === "prioritizing") {
        const hasVotes = await rankingSeedHasVotes({
            db,
            conversationId,
            slugId: rankingItemTable.slugId,
        });
        const opinions = await db
            .select({
                slugId: rankingItemTable.slugId,
                content: rankingItemContentTable.content,
                sourceVersion: rankingItemContentTable.publicId,
                hasVotes,
            })
            .from(rankingItemTable)
            .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
            .innerJoin(
                rankingItemContentTable,
                eq(
                    rankingItemContentTable.id,
                    rankingItemTable.currentContentId,
                ),
            )
            .where(
                and(
                    eq(rankingItemTable.conversationId, conversationId),
                    externalSourceManaged
                        ? undefined
                        : eq(rankingItemTable.isSeed, true),
                    currentRankingItemSourceCondition(),
                ),
            )
            .orderBy(asc(rankingItemTable.id));
        return opinions.map(({ hasVotes, ...opinion }) => ({
            ...opinion,
            content: requireRankingItemDocument(opinion.content),
            editing: getOpinionEditingAvailability({
                canManage: !externalSourceManaged && !isClosed,
                isImporting: false,
                isLocked: false,
                isHidden: false,
                hasVotes,
            }),
        }));
    }
    const opinions = await db
        .select({
            id: opinionTable.id,
            slugId: opinionTable.slugId,
            content: opinionContentTable.content,
            sourceVersion: opinionContentTable.publicId,
            isHidden: exists(
                db
                    .select({ id: opinionModerationTable.id })
                    .from(opinionModerationTable)
                    .where(
                        and(
                            eq(
                                opinionModerationTable.opinionId,
                                opinionTable.id,
                            ),
                            eq(opinionModerationTable.moderationAction, "hide"),
                            isNull(opinionModerationTable.deletedAt),
                        ),
                    ),
            ).mapWith(Boolean),
        })
        .from(opinionTable)
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, opinionTable.currentContentId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                eq(opinionTable.isSeed, true),
                isNotNull(opinionTable.currentContentId),
                mappingSeedSourceCondition(mappingSeedScope),
            ),
        )
        .orderBy(asc(opinionTable.id));
    const blockedIds = await getOpinionIdsWithBlockingVotes({
        db,
        conversationId,
        opinionIds: opinions.map((opinion) => opinion.id),
    });
    return opinions.map(({ id, isHidden, ...opinion }) => ({
        ...opinion,
        editing: getOpinionEditingAvailability({
            canManage: !isClosed,
            isImporting: false,
            isLocked: false,
            isHidden,
            hasVotes: blockedIds.has(id),
        }),
    }));
}
