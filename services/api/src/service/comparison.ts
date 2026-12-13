import { createHash } from "node:crypto";
import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import {
    comparisonAnalysisCloseTable,
    conversationAnalysisCloseTable,
    conversationTable,
    comparisonResponseTable,
    comparisonAnswerTable,
    rankingItemTable,
    rankingItemContentTable,
    rankingItemExternalSourceTable,
    rankingConversationConfigTable,
    rankingConversationStatsCheckpointTable,
    rankingConversationStatsItemTable,
    rankingConversationStatsSnapshotTable,
    rankingScoreEntityTable,
    comparisonUserEntityScoreTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    currentRankingItemSourceCondition,
    historicalRankingItemSourceCondition,
} from "@/shared-backend/opinionEligibility.js";
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { alias } from "drizzle-orm/pg-core";
import { httpErrors } from "@fastify/sensible";

import {
    eq,
    and,
    count,
    desc,
    exists,
    gte,
    inArray,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import {
    Dto,
    type ComparisonResultsResponse,
    type ComparisonResultItem,
    type ComparisonSaveRequest,
    type RankingStatsCheckpointsResponse,
} from "@/shared/types/dto.js";
import type { RankingStatsCheckpointReason } from "@/shared/types/dto.js";
import { z } from "zod";
import {
    zodComparisonAnswer,
    type ComparisonAnswer,
    type RankingMode,
} from "@/shared/types/zod.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import { log } from "@/app.js";
import {
    buildRankingItemDisplayContentByContentId,
    type RankingItemDisplaySource,
    type RankingItemDisplayPreferences,
} from "./rankingItemDisplay.js";
import {
    currentPrioritizationItemsQuery,
    displayCurrentPrioritizationItems,
    type PrioritizationItemLifecycleFilter,
} from "./currentPrioritizationItems.js";
import {
    getPrimaryDatabase,
    getReplicaDatabase,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import type { RankingPerformance } from "@/utils/rankingPerformance.js";
import { syncComparisonAnswers } from "./comparisonHistory.js";
import {
    applyComparisonChange,
    comparisonCatalog,
} from "./comparisonBallot.js";
import { buildComparisonAppearanceCountQuery } from "./comparisonQueries.js";
import { logApiError } from "@/logging/privacy.js";
import { fetchCurrentConversationTypeConfig } from "./conversationTypeConfig.js";
import {
    checkConversationParticipation,
    lockConversationForVoteAdmission,
    type CheckConversationParticipationFailure,
} from "./participationGate.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { describeClosedAnalysisSelection } from "./closedAnalysisSelectionState.js";
import { selectedComparisonStatsSnapshot } from "./comparisonCloseSelection.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";

// --- Types ---

export interface RankedItem {
    itemSlugId: string;
    avgRank: number;
    score: number | null;
    participantCount: number;
}

// --- Global Uncertainty (for routing) ---

/**
 * Compute global uncertainty for all active items in a conversation.
 * Uses comparison-count heuristic: uncertainty = 1/sqrt(count + 1).
 * Cheap — no BT MLE, just counts how many comparisons reference each item.
 */
export async function computeGlobalUncertainty({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<{ items: string[]; uncertainty: Map<string, number> }> {
    const items = await fetchComparisonItems({ db, conversationId });
    if (items.length < 2) return { items, uncertainty: new Map() };
    const countRows = await buildComparisonAppearanceCountQuery({
        db,
        conversationId,
    });
    const itemSet = new Set(items);
    const uncertainty = new Map(items.map((item) => [item, 1]));
    for (const row of countRows) {
        if (itemSet.has(row.itemSlugId))
            uncertainty.set(
                row.itemSlugId,
                1 / Math.sqrt(row.appearanceCount + 1),
            );
    }
    return { items, uncertainty };
}

async function fetchComparisonItems({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}): Promise<string[]> {
    const activeItems = await db
        .select({ slugId: rankingItemTable.slugId })
        .from(rankingItemTable)
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .where(
            and(
                eq(rankingItemTable.conversationId, conversationId),
                currentRankingItemSourceCondition(),
                inArray(rankingItemTable.lifecycleStatus, [
                    "active",
                    "in_progress",
                ]),
            ),
        );

    return activeItems.map((row) => row.slugId);
}

// --- Save / Upsert ---

interface SaveComparisonResponseProps {
    db: PostgresDatabase;
    request: ComparisonSaveRequest | z.infer<typeof Dto.comparisonBallotChange>;
    didWrite: string;
    userAgent: string;
    now: Date;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    valkey: Valkey | undefined;
    performance: RankingPerformance | undefined;
}

interface SavedComparisonResponse {
    revision: string;
    answerCount: number;
    success: true;
    conversationId: number;
    items: string[];
    uncertainty: Map<string, number>;
    comparisonMethod: RankingMode;
}

export async function saveComparisonResponse({
    db,
    request,
    didWrite,
    userAgent,
    now,
    currentDisplayLanguage,
    valkey,
    performance,
}: SaveComparisonResponseProps): Promise<
    SavedComparisonResponse | CheckConversationParticipationFailure
> {
    const { conversationSlugId, comparisonMethod } = request;
    // Synchronous DB upsert — user state is immediately consistent.
    // Counter updates are published asynchronously by the scoring worker;
    // the frontend optimistically updates counts for the current user.
    const save = async () =>
        await getPrimaryDatabase(db).transaction(
            async (
                tx,
            ): Promise<
                SavedComparisonResponse | CheckConversationParticipationFailure
            > => {
                const conversation = await lockConversationForVoteAdmission({
                    db: tx,
                    didWrite,
                    conversationSlugId,
                });
                if (conversation?.contentId == null)
                    throw httpErrors.notFound("Conversation not found");
                const typeConfig = await fetchCurrentConversationTypeConfig({
                    db: tx,
                    conversationId: conversation.id,
                });
                if (
                    typeConfig.conversationType !== "prioritizing" ||
                    typeConfig.prioritizationType !== "comparisons" ||
                    typeConfig.comparisonMethod !== comparisonMethod
                )
                    throw httpErrors.conflict(
                        "Conversation voting method changed; refresh before voting",
                    );
                const conversationId = conversation.id;
                // Read admission only after the conversation lock: a concurrent settings
                // edit must not admit a participant against obsolete requirements.
                const checkParticipation = () =>
                    checkConversationParticipation({
                        db: tx,
                        conversationSlugId,
                        didWrite,
                        userAgent,
                        now,
                        currentDisplayLanguage,
                    });
                const participation =
                    performance === undefined
                        ? await checkParticipation()
                        : await performance.measure({
                              phase: "participation",
                              run: checkParticipation,
                          });
                if (!participation.success) return participation;
                if (
                    conversation.userId !== null &&
                    conversation.userId !== participation.participantId
                )
                    throw httpErrors.conflict("Participant changed");

                // Claim/lock the response before reading its history. Validation and the
                // normalized diff must see the same predecessor under concurrent saves.
                const [response] = await tx
                    .insert(comparisonResponseTable)
                    .values({
                        participantId: participation.participantId,
                        conversationId,
                        ranking: null,
                        comparisons: [],
                        isComplete: false,
                        createdAt: now,
                        updatedAt: now,
                    })
                    .onConflictDoUpdate({
                        target: [
                            comparisonResponseTable.participantId,
                            comparisonResponseTable.conversationId,
                        ],
                        set: { updatedAt: now },
                    })
                    .returning({
                        id: comparisonResponseTable.id,
                        comparisons: comparisonResponseTable.comparisons,
                    });
                const previous = z
                    .array(zodComparisonAnswer)
                    .parse(response.comparisons);
                const catalog = await comparisonCatalog({
                    tx,
                    conversationSlugId,
                    conversationId,
                    userId: participation.participantId,
                    responseId: response.id,
                    method: comparisonMethod,
                });
                if (catalog.revision !== request.revision)
                    throw httpErrors.conflict("Comparison ballot changed");
                const { comparisons, ranking, isComplete } =
                    "operationId" in request
                        ? applyComparisonChange({
                              items: catalog.items,
                              request,
                              previous,
                          })
                        : request;
                const eligible = new Set(catalog.items);
                for (const [index, comparison] of comparisons.entries()) {
                    const old = previous.at(index);
                    const unchanged =
                        old?.best === comparison.best &&
                        old.worst === comparison.worst &&
                        old.set.length === comparison.set.length &&
                        old.set.every(
                            (id, position) => comparison.set[position] === id,
                        );
                    if (
                        !unchanged &&
                        (comparison.set.some((id) => !eligible.has(id)) ||
                            (comparisonMethod === "pairwise"
                                ? comparison.set.length !== 2
                                : comparison.set.length > 4))
                    )
                        throw httpErrors.conflict(
                            "Comparison statements changed; refresh before voting",
                        );
                }
                await tx
                    .update(comparisonResponseTable)
                    .set({
                        ranking,
                        comparisons,
                        isComplete,
                        updatedAt: now,
                    })
                    .where(eq(comparisonResponseTable.id, response.id));

                await syncComparisonAnswers({
                    operation:
                        "operationId" in request
                            ? {
                                  position: request.position,
                                  operationId: request.operationId,
                                  cancel: request.answer === null,
                              }
                            : undefined,
                    tx,
                    responseId: response.id,
                    comparisons,
                    now,
                });

                const fetchUncertainty = () =>
                    computeGlobalUncertainty({
                        db: tx,
                        conversationId,
                    });
                const routed =
                    performance === undefined
                        ? await fetchUncertainty()
                        : await performance.measure({
                              phase: "uncertainty",
                              run: fetchUncertainty,
                          });
                return {
                    success: true,
                    ...routed,
                    revision: await catalog.readRevision(),
                    answerCount: comparisons.length,
                    conversationId,
                    comparisonMethod,
                };
            },
        );
    const result =
        performance === undefined
            ? await save()
            : await performance.measure({ phase: "transaction", run: save });
    if (!result.success) return result;

    // Mark conversation as dirty for the scoring worker to pick up.
    // Member = "convId:slugId" (slugId for worker logging without extra DB query).
    // Score = comparison count (proxy for Solidago runtime).
    if (valkey !== undefined) {
        const member = `${String(result.conversationId)}:${conversationSlugId}`;
        try {
            await valkey.zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, {
                [member]: result.answerCount,
            });
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error" },
                error,
            });
        }
    }

    return result;
}

// --- Load ---

interface LoadComparisonResponseProps {
    db: PostgresDatabase;
    conversationId: number;
    userId: string;
}

export async function loadComparisonSession({
    db,
    conversationSlugId,
    userId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    userId: string | undefined;
}) {
    // History and revision must describe the same snapshot, including first votes.
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const conversationRows = await tx
                .select({
                    id: conversationTable.id,
                    contentId: conversationTable.currentContentId,
                })
                .from(conversationTable)
                .where(eq(conversationTable.slugId, conversationSlugId))
                .for("share", { of: conversationTable });
            const conversation = conversationRows.at(0);
            if (conversation?.contentId == null)
                throw httpErrors.notFound("Conversation not found");
            const typeConfig = await fetchCurrentConversationTypeConfig({
                db: tx,
                conversationId: conversation.id,
            });
            if (
                typeConfig.conversationType !== "prioritizing" ||
                typeConfig.prioritizationType !== "comparisons"
            )
                throw httpErrors.conflict(
                    "Conversation voting method changed; refresh before voting",
                );
            const saved =
                userId === undefined
                    ? {
                          responseId: undefined,
                          ranking: null,
                          comparisons: null,
                          isComplete: false,
                          perUserScores: null,
                      }
                    : await loadComparisonResponse({
                          db: tx,
                          conversationId: conversation.id,
                          userId,
                      });
            const { responseId, ...history } = saved;
            const { revision } = await comparisonCatalog({
                tx,
                conversationId: conversation.id,
                conversationSlugId,
                responseId,
                userId,
                method: typeConfig.comparisonMethod,
            });
            const routing = await computeGlobalUncertainty({
                db: tx,
                conversationId: conversation.id,
            });
            return {
                ...history,
                revision,
                ...routing,
                comparisonMethod: typeConfig.comparisonMethod,
            };
        },
        { isolationLevel: "repeatable read" },
    );
}

interface PerUserScore {
    entitySlugId: string;
    score: number;
}

interface LoadComparisonResponseData {
    responseId: number | undefined;
    ranking: string[] | null;
    comparisons: ComparisonAnswer[] | null;
    isComplete: boolean;
    perUserScores: PerUserScore[] | null;
}

export async function loadComparisonResponse({
    db,
    conversationId,
    userId,
}: LoadComparisonResponseProps): Promise<LoadComparisonResponseData> {
    const results = await db
        .select({
            id: comparisonResponseTable.id,
            ranking: comparisonResponseTable.ranking,
            comparisons: comparisonResponseTable.comparisons,
            isComplete: comparisonResponseTable.isComplete,
        })
        .from(comparisonResponseTable)
        .where(
            and(
                eq(comparisonResponseTable.participantId, userId),
                eq(comparisonResponseTable.conversationId, conversationId),
            ),
        );

    if (results.length === 0) {
        return {
            responseId: undefined,
            ranking: null,
            comparisons: null,
            isComplete: false,
            perUserScores: null,
        };
    }

    const row = results[0];
    // Parse JSONB columns through zod for type safety
    const comparisonsResult = z
        .array(zodComparisonAnswer)
        .parse(row.comparisons);
    const ranking =
        row.ranking !== null ? z.array(z.string()).parse(row.ranking) : null;

    // Fetch per-user Solidago scores (written by scoring worker)
    const scoreRows = await db
        .select({
            entitySlugId: comparisonUserEntityScoreTable.entitySlugId,
            score: comparisonUserEntityScoreTable.displayScore,
        })
        .from(comparisonUserEntityScoreTable)
        .where(
            and(
                eq(comparisonUserEntityScoreTable.comparisonResponseId, row.id),
                isNull(comparisonUserEntityScoreTable.deletedAt),
            ),
        )
        .orderBy(desc(comparisonUserEntityScoreTable.score));

    const displayScores = scoreRows.flatMap((score) =>
        score.score === null
            ? []
            : [{ entitySlugId: score.entitySlugId, score: score.score }],
    );
    return {
        responseId: row.id,
        ranking,
        comparisons: comparisonsResult,
        isComplete: row.isComplete,
        perUserScores: displayScores.length > 0 ? displayScores : null,
    };
}

// --- Aggregated Results ---

async function requireRankingSnapshotReadFloor({
    db,
    conversationId,
    requestedRankingStatsSnapshotId,
}: {
    db: ReplicaDatabase;
    conversationId: number;
    requestedRankingStatsSnapshotId: number;
}): Promise<void> {
    // Publication IDs, not wall-clock order, define this lower bound.
    const rows = await db
        .select({ id: rankingConversationStatsSnapshotTable.id })
        .from(rankingConversationStatsSnapshotTable)
        .where(
            and(
                eq(
                    rankingConversationStatsSnapshotTable.conversationId,
                    conversationId,
                ),
                isNull(rankingConversationStatsSnapshotTable.deletedAt),
                gte(
                    rankingConversationStatsSnapshotTable.id,
                    requestedRankingStatsSnapshotId,
                ),
            ),
        )
        .limit(1);
    if (rows.length === 0) {
        throw httpErrors.notFound("Ranking snapshot not found");
    }
}

interface GetComparisonResultsProps {
    db: PostgresDatabase;
    conversationSlugId: string;
    displayPreferences: RankingItemDisplayPreferences;
    lifecycleFilter?: PrioritizationItemLifecycleFilter;
    rankingStatsSnapshotId?: number;
    requestedRankingStatsSnapshotId?: number;
    valkey?: Valkey;
}

async function getHistoricalComparisonResults({
    db,
    conversationId,
    conversationSlugId,
    rankingStatsSnapshotId,
    displayPreferences,
}: {
    db: PostgresDatabase;
    conversationId: number;
    conversationSlugId: string;
    rankingStatsSnapshotId: number;
    displayPreferences: RankingItemDisplayPreferences;
}): Promise<ComparisonResultsResponse> {
    // Historical numbers are frozen, but source redaction must use current rows.
    const primary = getPrimaryDatabase(db);
    const snapshot = rankingConversationStatsSnapshotTable;
    const earliest = primary
        .select({ id: snapshot.id })
        .from(snapshot)
        .where(
            and(
                eq(snapshot.conversationId, conversationId),
                isNull(snapshot.deletedAt),
            ),
        )
        .orderBy(snapshot.createdAt, snapshot.id)
        .limit(1);
    const checkpoint = rankingConversationStatsCheckpointTable;
    const published = await primary
        .select({
            id: snapshot.id,
            closingId: comparisonAnalysisCloseTable.closingStatsSnapshotId,
        })
        .from(snapshot)
        .innerJoin(
            conversationTable,
            and(
                eq(conversationTable.id, snapshot.conversationId),
                readableAnalysisConversationCondition(primary),
            ),
        )
        .leftJoin(
            comparisonAnalysisCloseTable,
            eq(
                comparisonAnalysisCloseTable.originalStatsSnapshotId,
                snapshot.id,
            ),
        )
        .where(
            and(
                eq(snapshot.id, rankingStatsSnapshotId),
                eq(snapshot.conversationId, conversationId),
                isNull(snapshot.deletedAt),
                or(
                    eq(snapshot.id, earliest),
                    exists(
                        primary
                            .select({ id: checkpoint.id })
                            .from(checkpoint)
                            .where(eq(checkpoint.statsSnapshotId, snapshot.id)),
                    ),
                ),
            ),
        )
        .limit(1);
    const anchor = published.at(0);
    if (anchor === undefined) {
        throw httpErrors.notFound("Ranking checkpoint not found");
    }

    return await readComparisonResultSnapshot({
        db: primary,
        conversationSlugId,
        rankingStatsSnapshotId: anchor.closingId ?? anchor.id,
        displayPreferences,
        contentVisibility: "historical",
    });
}

async function readComparisonResultSnapshot({
    db,
    conversationSlugId,
    rankingStatsSnapshotId,
    displayPreferences,
    contentVisibility,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    rankingStatsSnapshotId: number;
    displayPreferences: RankingItemDisplayPreferences;
    contentVisibility: "current" | "historical";
}): Promise<ComparisonResultsResponse> {
    const itemRows = await db
        .select({
            itemSlugId: rankingItemTable.slugId,
            content: {
                id: rankingItemContentTable.id,
                publicId: rankingItemContentTable.publicId,
                content: rankingItemContentTable.content,
                sourceLanguageCode: rankingItemContentTable.sourceLanguageCode,
                sourceRawLanguageCode:
                    rankingItemContentTable.sourceRawLanguageCode,
                sourceLanguageProvider:
                    rankingItemContentTable.sourceLanguageProvider,
                sourceLanguageConfidence:
                    rankingItemContentTable.sourceLanguageConfidence,
            },
            accountHiddenAt: rankingItemTable.accountHiddenAt,
            authorIsDeleted: userTable.isDeleted,
            isSeed: rankingItemTable.isSeed,
            externalId: rankingItemExternalSourceTable.id,
            lifecycleStatus: rankingConversationStatsItemTable.lifecycleStatus,
            score: rankingConversationStatsItemTable.score,
            rank: rankingConversationStatsItemTable.rank,
            participantCount:
                rankingConversationStatsItemTable.participantCount,
            externalUrl: rankingConversationStatsItemTable.externalUrl,
        })
        .from(rankingConversationStatsItemTable)
        .innerJoin(
            rankingItemTable,
            eq(
                rankingItemTable.id,
                rankingConversationStatsItemTable.rankingItemId,
            ),
        )
        .leftJoin(userTable, eq(userTable.id, rankingItemTable.authorId))
        .leftJoin(
            rankingItemExternalSourceTable,
            eq(
                rankingItemExternalSourceTable.rankingItemId,
                rankingItemTable.id,
            ),
        )
        .leftJoin(
            rankingItemContentTable,
            and(
                eq(
                    rankingItemContentTable.id,
                    rankingConversationStatsItemTable.rankingItemContentId,
                ),
                contentVisibility === "historical"
                    ? historicalRankingItemSourceCondition()
                    : currentRankingItemSourceCondition(),
            ),
        )
        .innerJoin(
            rankingConversationStatsSnapshotTable,
            eq(
                rankingConversationStatsSnapshotTable.id,
                rankingConversationStatsItemTable.statsSnapshotId,
            ),
        )
        .where(
            and(
                eq(
                    rankingConversationStatsItemTable.statsSnapshotId,
                    rankingStatsSnapshotId,
                ),
                isNull(rankingConversationStatsItemTable.deletedAt),
                eq(
                    rankingConversationStatsItemTable.excludedByModeration,
                    false,
                ),
                isNull(rankingConversationStatsSnapshotTable.deletedAt),
            ),
        );
    const sources = itemRows.flatMap((row): RankingItemDisplaySource[] =>
        row.content === null
            ? []
            : [
                  {
                      conversationSlugId,
                      itemSlugId: row.itemSlugId,
                      contentId: row.content.id,
                      publicId: row.content.publicId,
                      content: requireRankingItemDocument(row.content.content),
                      sourceLanguageCode: row.content.sourceLanguageCode,
                      sourceRawLanguageCode: row.content.sourceRawLanguageCode,
                      sourceLanguageProvider:
                          row.content.sourceLanguageProvider,
                      sourceLanguageConfidence:
                          row.content.sourceLanguageConfidence,
                      permitsNewTranslation:
                          row.accountHiddenAt === null &&
                          (row.isSeed || row.authorIsDeleted === false),
                  },
              ],
    );
    const displayContentByContentId =
        await buildRankingItemDisplayContentByContentId({
            db,
            sources,
            preferences: displayPreferences,
        });
    const rankings = itemRows
        .map((row): ComparisonResultItem => {
            const metadata = {
                itemSlugId: row.itemSlugId,
                avgRank: row.rank,
                score: row.score,
                participantCount: row.participantCount,
                lifecycleStatus: row.lifecycleStatus,
            };
            if (row.content === null) {
                return {
                    ...metadata,
                    isDeleted: true,
                    displayContent: null,
                    externalUrl: null,
                };
            }
            const displayContent = displayContentByContentId.get(
                row.content.id,
            );
            if (displayContent === undefined) {
                throw httpErrors.internalServerError(
                    "Failed to build historical ranking item display content",
                );
            }
            return {
                ...metadata,
                isDeleted: false,
                displayContent,
                participantSubmitted: !row.isSeed && row.externalId === null,
                externalUrl: row.externalUrl,
            };
        })
        .sort((left, right) => {
            if (left.avgRank === null && right.avgRank === null) {
                return left.itemSlugId.localeCompare(right.itemSlugId);
            }
            if (left.avgRank === null) return 1;
            if (right.avgRank === null) return -1;
            const rankDifference = left.avgRank - right.avgRank;
            return rankDifference !== 0
                ? rankDifference
                : left.itemSlugId.localeCompare(right.itemSlugId);
        });
    return { rankings };
}

async function readSelectedComparisonResult({
    db,
    conversationSlugId,
    displayPreferences,
}: Pick<
    GetComparisonResultsProps,
    "db" | "conversationSlugId" | "displayPreferences"
>) {
    const close = conversationAnalysisCloseTable;
    const native = comparisonAnalysisCloseTable;
    const ranking = rankingConversationConfigTable;
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const snapshot = selectedComparisonStatsSnapshot(tx);
            const rows = await tx
                .select({
                    close,
                    snapshotId: snapshot.id,
                    itemCount: snapshot.itemCount,
                    totalItemCount: snapshot.totalItemCount,
                    voteCount: snapshot.voteCount,
                    totalVoteCount: snapshot.totalVoteCount,
                    participantCount: snapshot.participantCount,
                    totalParticipantCount: snapshot.totalParticipantCount,
                    liveRevision: ranking.scoringInputRevision,
                    failedClosingRevision: native.failedClosingRevision,
                    failedLiveRevision: native.failedLiveRevision,
                })
                .from(conversationTable)
                .innerJoin(close, currentAnalysisCloseCondition())
                .innerJoin(native, eq(native.closeId, close.id))
                .innerJoin(
                    ranking,
                    eq(ranking.id, conversationTable.rankingConfigId),
                )
                .innerJoinLateral(snapshot, sql`true`)
                .where(
                    and(
                        eq(conversationTable.slugId, conversationSlugId),
                        readableAnalysisConversationCondition(tx),
                    ),
                )
                .limit(1);
            const row = rows.at(0);
            if (row === undefined) return undefined;
            const closedAnalysisSelection = describeClosedAnalysisSelection({
                ...row.close,
                closeId: row.close.id,
                isSwitchable: true,
                requestedResultRevision:
                    row.close.selectedInputMode === "live"
                        ? row.liveRevision
                        : row.close.requestedResultRevision,
                failed:
                    row.close.selectedInputMode === "closing"
                        ? row.failedClosingRevision ===
                          row.close.minimumClosingResultRevision
                        : row.failedLiveRevision === row.liveRevision,
            });
            const result = await readComparisonResultSnapshot({
                db: tx,
                conversationSlugId,
                rankingStatsSnapshotId: row.snapshotId,
                displayPreferences,
                contentVisibility: "current",
            });
            return {
                ...result,
                closedAnalysisSelection,
                counters: {
                    opinionCount: row.itemCount,
                    totalOpinionCount: row.totalItemCount,
                    voteCount: row.voteCount,
                    totalVoteCount: row.totalVoteCount,
                    participantCount: row.participantCount,
                    totalParticipantCount: row.totalParticipantCount,
                    moderatedOpinionCount: 0,
                    hiddenOpinionCount: 0,
                    isClosed: true,
                },
            };
        },
        { isolationLevel: "repeatable read" },
    );
}

export async function getComparisonResults({
    db,
    conversationSlugId,
    displayPreferences,
    lifecycleFilter = "active",
    rankingStatsSnapshotId,
    requestedRankingStatsSnapshotId,
    valkey,
}: GetComparisonResultsProps): Promise<ComparisonResultsResponse> {
    // A stale replica can still have the previous close after reopening.
    const primaryDb = getPrimaryDatabase(db);
    const native = comparisonAnalysisCloseTable;
    const scope = (
        await primaryDb
            .select({
                conversationId: conversationTable.id,
                closeId: native.closeId,
            })
            .from(conversationTable)
            .leftJoin(
                conversationAnalysisCloseTable,
                currentAnalysisCloseCondition(),
            )
            .leftJoin(
                native,
                eq(native.closeId, conversationAnalysisCloseTable.id),
            )
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    eq(conversationTable.prioritizationType, "comparisons"),
                    readableAnalysisConversationCondition(primaryDb),
                ),
            )
    ).at(0);
    if (scope === undefined)
        throw httpErrors.notFound("Comparison conversation not found");
    const { conversationId, closeId } = scope;

    if (rankingStatsSnapshotId !== undefined) {
        if (requestedRankingStatsSnapshotId !== undefined) {
            throw httpErrors.badRequest(
                "Historical and live ranking snapshot selectors cannot be combined",
            );
        }
        if (lifecycleFilter !== "active") {
            throw httpErrors.badRequest(
                "Ranking checkpoints cannot be combined with a lifecycle filter",
            );
        }
        return await primaryDb.transaction(
            async (tx) =>
                await getHistoricalComparisonResults({
                    db: tx,
                    conversationId,
                    conversationSlugId,
                    rankingStatsSnapshotId,
                    displayPreferences,
                }),
            { isolationLevel: "repeatable read" },
        );
    }

    if (lifecycleFilter === "active" && closeId !== null) {
        const selected = await readSelectedComparisonResult({
            db: primaryDb,
            conversationSlugId,
            displayPreferences,
        });
        if (selected !== undefined) return selected;
        throw httpErrors.conflict("The active comparison result changed");
    }

    // Current item text and the score pointer must not resurrect redacted items
    // or serve a post-write result from a stale replica.
    const readDb = primaryDb;
    if (requestedRankingStatsSnapshotId !== undefined) {
        await requireRankingSnapshotReadFloor({
            db: readDb,
            conversationId,
            requestedRankingStatsSnapshotId,
        });
    }

    const rows = await currentPrioritizationItemsQuery({
        db: readDb,
        conversationId,
        lifecycleFilter,
    });
    const items = await displayCurrentPrioritizationItems({
        db: readDb,
        rows,
        conversationSlugId,
        displayPreferences,
    });

    // For completed/canceled items, return snapshot scores if available
    if (lifecycleFilter === "completed" || lifecycleFilter === "canceled") {
        const rankings = items
            .map(
                (r): ComparisonResultItem => ({
                    isDeleted: false,
                    itemSlugId: r.slugId,
                    participantSubmitted: r.participantSubmitted,
                    displayContent: r.displayContent,
                    avgRank: r.snapshotRank,
                    score: r.snapshotScore,
                    participantCount: r.snapshotParticipantCount ?? 0,
                    lifecycleStatus: r.lifecycleStatus,
                    externalUrl: r.externalUrl,
                }),
            )
            .sort((a, b) => {
                if (a.avgRank === null)
                    return b.avgRank === null
                        ? a.itemSlugId.localeCompare(b.itemSlugId)
                        : 1;
                if (b.avgRank === null) return -1;
                return (
                    a.avgRank - b.avgRank ||
                    a.itemSlugId.localeCompare(b.itemSlugId)
                );
            });
        return { rankings };
    }

    // For active/all: read pre-computed Solidago scores from ranking_score table.
    // If no cache exists, requeue work for the scoring worker and return empty results.
    const currentScoreId = await (async (): Promise<number | null> => {
        const cachedScoreRows = await readDb
            .select({
                currentRankingScoreId:
                    rankingConversationConfigTable.currentRankingScoreId,
            })
            .from(conversationTable)
            .innerJoin(
                rankingConversationConfigTable,
                eq(
                    rankingConversationConfigTable.id,
                    conversationTable.rankingConfigId,
                ),
            )
            .where(eq(conversationTable.id, conversationId));
        return cachedScoreRows.at(0)?.currentRankingScoreId ?? null;
    })();

    const itemsBySlugId = new Map(items.map((item) => [item.slugId, item]));
    let scored: RankedItem[];

    if (currentScoreId !== null) {
        // Display values are computed once by Solidago in the scoring worker.
        const scoreRows = await readDb
            .select({
                entitySlugId: rankingScoreEntityTable.entitySlugId,
                score: rankingScoreEntityTable.displayScore,
                participantCount: rankingScoreEntityTable.participantCount,
            })
            .from(rankingScoreEntityTable)
            .where(eq(rankingScoreEntityTable.rankingScoreId, currentScoreId))
            .orderBy(desc(rankingScoreEntityTable.score));

        scored = scoreRows
            .filter((s) => itemsBySlugId.has(s.entitySlugId))
            .map((s, idx) => ({
                itemSlugId: s.entitySlugId,
                avgRank: idx + 1,
                score: s.score,
                participantCount: s.participantCount,
            }));
    } else {
        scored = [];
    }

    // No cached scores yet: ensure the conversation is in the dirty set
    // so the scoring worker picks it up. Frontend handles empty results.
    if (scored.length === 0 && items.length >= 2 && valkey !== undefined) {
        const [participation] = await readDb
            .select({ count: count() })
            .from(comparisonResponseTable)
            .where(
                and(
                    eq(comparisonResponseTable.conversationId, conversationId),
                    isNull(comparisonResponseTable.detachedAt),
                    exists(
                        readDb
                            .select({ id: comparisonAnswerTable.id })
                            .from(comparisonAnswerTable)
                            .where(
                                and(
                                    eq(
                                        comparisonAnswerTable.comparisonResponseId,
                                        comparisonResponseTable.id,
                                    ),
                                    isNull(comparisonAnswerTable.deletedAt),
                                ),
                            ),
                    ),
                ),
            );
        const member = `${String(conversationId)}:${conversationSlugId}`;
        try {
            if (participation.count > 0) {
                await valkey.zadd(VALKEY_QUEUE_KEYS.SCORING_DIRTY_SOLIDAGO, {
                    [member]: participation.count,
                });
            }
        } catch (error) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "application_error" },
                error,
            });
        }
    }

    const scoredSlugIds = new Set(scored.map((s) => s.itemSlugId));

    const rankings: ComparisonResultItem[] = scored.map((s) => {
        const content = itemsBySlugId.get(s.itemSlugId);
        if (content === undefined) {
            throw httpErrors.internalServerError(
                "Failed to locate ranking item display content",
            );
        }
        return {
            isDeleted: false,
            itemSlugId: s.itemSlugId,
            participantSubmitted: content.participantSubmitted,
            displayContent: content.displayContent,
            avgRank: s.avgRank,
            score: s.score,
            participantCount: s.participantCount,
            lifecycleStatus: content.lifecycleStatus,
            externalUrl: content.externalUrl,
        };
    });

    // Append unscored active items at the end (never appeared in comparisons)
    for (const item of items) {
        if (scoredSlugIds.has(item.slugId)) continue;
        rankings.push({
            isDeleted: false,
            itemSlugId: item.slugId,
            participantSubmitted: item.participantSubmitted,
            displayContent: item.displayContent,
            avgRank: null,
            score: null,
            participantCount: 0,
            lifecycleStatus: item.lifecycleStatus,
            externalUrl: item.externalUrl,
        });
    }

    return { rankings };
}

export async function fetchRankingStatsCheckpoints({
    db,
    conversationSlugId,
    requestedRankingStatsSnapshotId,
}: {
    db: PostgresDatabase;
    conversationSlugId: string;
    requestedRankingStatsSnapshotId: number | undefined;
}): Promise<RankingStatsCheckpointsResponse> {
    // Admission uses the writer even for ordinary browsing: a replica might
    // still expose a deleted project. Only the admitted numerical timeline may lag.
    const primary = getPrimaryDatabase(db);
    const readDb =
        requestedRankingStatsSnapshotId === undefined
            ? getReplicaDatabase(db)
            : primary;
    const conversations = await primary
        .select({
            id: conversationTable.id,
            method: conversationTable.prioritizationType,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(primary),
            ),
        );
    const metadata = conversations.at(0);
    if (metadata === undefined)
        throw httpErrors.notFound("Conversation not found");
    if (metadata.method !== "comparisons")
        throw httpErrors.badRequest(
            "Comparison checkpoints require a comparison conversation",
        );
    if (requestedRankingStatsSnapshotId !== undefined) {
        await requireRankingSnapshotReadFloor({
            db: readDb,
            conversationId: metadata.id,
            requestedRankingStatsSnapshotId,
        });
    }
    return await readComparisonCheckpoints({
        db: readDb,
        conversationId: metadata.id,
    });
}

async function readComparisonCheckpoints({
    db: readDb,
    conversationId,
}: {
    db: ReplicaDatabase;
    conversationId: number;
}): Promise<RankingStatsCheckpointsResponse> {
    const earliestRows = await readDb
        .select()
        .from(rankingConversationStatsSnapshotTable)
        .where(
            and(
                eq(
                    rankingConversationStatsSnapshotTable.conversationId,
                    conversationId,
                ),
                isNull(rankingConversationStatsSnapshotTable.deletedAt),
            ),
        )
        .orderBy(
            rankingConversationStatsSnapshotTable.createdAt,
            rankingConversationStatsSnapshotTable.id,
        )
        .limit(1);
    const anchor = rankingConversationStatsSnapshotTable;
    const resolved = alias(anchor, "checkpoint_result");
    const binding = comparisonAnalysisCloseTable;
    const checkpointRows = await readDb
        .select({
            anchorId: anchor.id,
            anchorCreatedAt: anchor.createdAt,
            anchorParticipantCount: anchor.participantCount,
            anchorVoteCount: anchor.voteCount,
            snapshot: resolved,
            reason: rankingConversationStatsCheckpointTable.reason,
            participantMilestone:
                rankingConversationStatsCheckpointTable.participantMilestone,
            voteMilestone:
                rankingConversationStatsCheckpointTable.voteMilestone,
        })
        .from(rankingConversationStatsCheckpointTable)
        .innerJoin(
            rankingConversationStatsSnapshotTable,
            eq(
                rankingConversationStatsSnapshotTable.id,
                rankingConversationStatsCheckpointTable.statsSnapshotId,
            ),
        )
        .leftJoin(binding, eq(binding.originalStatsSnapshotId, anchor.id))
        .innerJoin(
            resolved,
            eq(
                resolved.id,
                sql<number>`coalesce(${binding.closingStatsSnapshotId}, ${anchor.id})`,
            ),
        )
        .where(
            and(
                eq(
                    rankingConversationStatsSnapshotTable.conversationId,
                    conversationId,
                ),
                isNull(rankingConversationStatsSnapshotTable.deletedAt),
                isNull(resolved.deletedAt),
            ),
        )
        .orderBy(
            rankingConversationStatsSnapshotTable.createdAt,
            rankingConversationStatsSnapshotTable.id,
            rankingConversationStatsCheckpointTable.id,
        );

    const checkpointsById = new Map<
        number,
        RankingStatsCheckpointsResponse[number]
    >();
    const earliest = earliestRows.at(0);
    if (earliest !== undefined) {
        checkpointsById.set(earliest.id, {
            rankingStatsSnapshotId: earliest.id,
            createdAt: earliest.createdAt,
            itemCount: earliest.itemCount,
            voteCount: earliest.voteCount,
            participantCount: earliest.participantCount,
            totalItemCount: earliest.totalItemCount,
            totalVoteCount: earliest.totalVoteCount,
            totalParticipantCount: earliest.totalParticipantCount,
            isClosed: earliest.isClosed,
            reasons: [],
        });
    }
    for (const row of checkpointRows) {
        const checkpoint = {
            rankingStatsSnapshotId: row.anchorId,
            createdAt: row.anchorCreatedAt,
            itemCount: row.snapshot.itemCount,
            voteCount: row.snapshot.voteCount,
            participantCount: row.snapshot.participantCount,
            totalItemCount: row.snapshot.totalItemCount,
            totalVoteCount: row.snapshot.totalVoteCount,
            totalParticipantCount: row.snapshot.totalParticipantCount,
            isClosed: row.snapshot.isClosed,
            reasons: checkpointsById.get(row.anchorId)?.reasons ?? [],
        };
        let reason: RankingStatsCheckpointReason;
        switch (row.reason) {
            case "major_participation_milestone":
                reason = Dto.rankingStatsCheckpointReason.parse({
                    reason: row.reason,
                    participantCount: row.anchorParticipantCount,
                    participantMilestone: row.participantMilestone,
                });
                break;
            case "major_vote_milestone":
                reason = Dto.rankingStatsCheckpointReason.parse({
                    reason: row.reason,
                    voteCount: row.anchorVoteCount,
                    voteMilestone: row.voteMilestone,
                });
                break;
            case "conversation_closed":
                reason = { reason: row.reason };
                break;
        }
        checkpoint.reasons.push(reason);
        checkpointsById.set(row.anchorId, checkpoint);
    }
    const checkpoints = Dto.rankingStatsCheckpointsResponse.parse(
        Array.from(checkpointsById.values()).sort(
            (a, b) =>
                new Date(a.createdAt).getTime() -
                    new Date(b.createdAt).getTime() ||
                a.rankingStatsSnapshotId - b.rankingStatsSnapshotId,
        ),
    );
    return checkpoints;
}

function comparisonCheckpointSlugId({
    conversationSlugId,
    snapshotId,
}: {
    conversationSlugId: string;
    snapshotId: number;
}) {
    // The existing retained checkpoint anchor stays stable when its closing
    // result changes. Resolve only against checkpoints already in this report.
    return createHash("sha256")
        .update(
            `comparison-checkpoint:${conversationSlugId}:${String(snapshotId)}`,
        )
        .digest()
        .subarray(0, 16)
        .toString("base64url");
}

type ComparisonReport = z.infer<typeof Dto.comparisonReportResponse>;
type ComparisonReportFrame = NonNullable<
    Extract<ComparisonReport, { kind: "report" }>["frame"]
>;

function comparisonReportCounts(source: {
    itemCount: number;
    participantCount: number;
    totalParticipantCount: number;
    voteCount: number;
    totalVoteCount: number;
}): ComparisonReportFrame["counts"] {
    return {
        itemCount: source.itemCount,
        participantCount: source.participantCount,
        totalParticipantCount: source.totalParticipantCount,
        comparisonCount: source.voteCount,
        totalComparisonCount: source.totalVoteCount,
    };
}

export async function readComparisonReport({
    db,
    conversationSlugId,
    checkpointSlugId,
    displayPreferences,
    audience,
}: Pick<GetComparisonResultsProps, "db" | "displayPreferences"> &
    z.infer<typeof Dto.comparisonReportRequest> & {
        audience:
            | { kind: "participant" }
            | { kind: "management"; userId: string };
    }): Promise<ComparisonReport> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const config = rankingConversationConfigTable;
            const snapshot = rankingConversationStatsSnapshotTable;
            const conversation = (
                await tx
                    .select({
                        id: conversationTable.id,
                        method: config.rankingMode,
                        isClosed: conversationTable.isClosed,
                        finalizedAt: conversationTable.closedFinalizedAt,
                        closingRevision:
                            conversationTable.closingTargetRevision,
                        closeId: conversationAnalysisCloseTable.id,
                        visibility:
                            conversationTable.communityResultsVisibility,
                    })
                    .from(conversationTable)
                    .innerJoin(
                        config,
                        eq(config.id, conversationTable.rankingConfigId),
                    )
                    .leftJoin(
                        conversationAnalysisCloseTable,
                        currentAnalysisCloseCondition(),
                    )
                    .where(
                        and(
                            eq(conversationTable.slugId, conversationSlugId),
                            readableAnalysisConversationCondition(tx),
                        ),
                    )
            ).at(0);
            if (!conversation)
                throw httpErrors.notFound("Comparison conversation not found");
            if (audience.kind === "management") {
                await requireConversationCapabilityBySlug({
                    db: tx,
                    userId: audience.userId,
                    conversationSlugId,
                    capability: "conversation_view_restricted_survey",
                });
            } else {
                const reason = getCommunityResultsRestriction(conversation);
                if (reason !== undefined) return { kind: "restricted", reason };
            }
            const checkpoints = await readComparisonCheckpoints({
                db: tx,
                conversationId: conversation.id,
            });
            const timeline = checkpoints.map((checkpoint) => ({
                checkpointSlugId: comparisonCheckpointSlugId({
                    conversationSlugId,
                    snapshotId: checkpoint.rankingStatsSnapshotId,
                }),
                createdAt: checkpoint.createdAt,
                reasons: checkpoint.reasons,
            }));
            const report = {
                kind: "report" as const,
                method: conversation.method,
                isClosed: conversation.isClosed,
                checkpoints: timeline,
            };
            if (checkpointSlugId !== undefined) {
                const index = timeline.findIndex(
                    (row) => row.checkpointSlugId === checkpointSlugId,
                );
                const selected = index < 0 ? undefined : checkpoints.at(index);
                if (!selected)
                    throw httpErrors.notFound("Ranking checkpoint not found");
                const { rankings } = await getHistoricalComparisonResults({
                    db: tx,
                    conversationId: conversation.id,
                    conversationSlugId,
                    displayPreferences,
                    rankingStatsSnapshotId: selected.rankingStatsSnapshotId,
                });
                return {
                    ...report,
                    frame: {
                        checkpointSlugId,
                        ranking: rankings,
                        counts: comparisonReportCounts(selected),
                        servedInputMode: selected.reasons.some(
                            ({ reason }) => reason === "conversation_closed",
                        )
                            ? "closing"
                            : undefined,
                    },
                };
            }
            // A re-close has no current result until its own publication. The
            // previous close is still available through its checkpoint above.
            if (conversation.isClosed && conversation.finalizedAt === null)
                return report;
            if (conversation.closeId !== null) {
                const selected = await readSelectedComparisonResult({
                    db: tx,
                    conversationSlugId,
                    displayPreferences,
                });
                if (!selected) return report;
                return {
                    ...report,
                    frame: {
                        ranking: selected.rankings,
                        servedInputMode:
                            selected.closedAnalysisSelection.servedInputMode,
                        counts: comparisonReportCounts({
                            ...selected.counters,
                            itemCount: selected.counters.opinionCount,
                        }),
                    },
                };
            }
            // Legacy finalized closes predate selection bindings. Their
            // backfilled target revision identifies the frozen publication.
            const latest = (
                await tx
                    .select()
                    .from(snapshot)
                    .where(
                        and(
                            eq(snapshot.conversationId, conversation.id),
                            isNull(snapshot.deletedAt),
                            isNull(snapshot.derivedFromCloseId),
                            conversation.closingRevision === null
                                ? undefined
                                : eq(
                                      snapshot.scoringInputRevision,
                                      conversation.closingRevision,
                                  ),
                        ),
                    )
                    .orderBy(desc(snapshot.createdAt), desc(snapshot.id))
                    .limit(1)
            ).at(0);
            if (!latest) return report;
            const { rankings } = await readComparisonResultSnapshot({
                db: tx,
                conversationSlugId,
                rankingStatsSnapshotId: latest.id,
                displayPreferences,
                contentVisibility: "current",
            });
            return {
                ...report,
                frame: {
                    ranking: rankings,
                    counts: comparisonReportCounts(latest),
                },
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

// --- Snapshot scores for lifecycle transitions ---

interface ComputeSnapshotProps {
    db: PostgresDatabase;
    conversationId: number;
    itemSlugId: string;
}

export async function lockRankingScoringConfig({
    db,
    conversationId,
}: {
    db: PostgresDatabase;
    conversationId: number;
}) {
    // Lifecycle snapshots are read-for-write and must serialize with worker publication.
    const rows = await db
        .select({
            id: rankingConversationConfigTable.id,
            scoringInputRevision:
                rankingConversationConfigTable.scoringInputRevision,
        })
        .from(conversationTable)
        .innerJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        )
        .where(eq(conversationTable.id, conversationId))
        .for("update", { of: rankingConversationConfigTable });
    return rows.at(0);
}

/**
 * Read the current score and rank for a specific item from the
 * pre-computed ranking_score table. Returns snapshot values to freeze
 * on the item row during lifecycle transitions.
 */
export async function computeItemSnapshot({
    db,
    conversationId,
    itemSlugId,
}: ComputeSnapshotProps): Promise<{
    snapshotScore: number | null;
    snapshotRankingScoreId: number | null;
    snapshotRank: number | null;
    snapshotParticipantCount: number | null;
}> {
    // Read latest scores from ranking_score table
    const convRows = await db
        .select({
            currentRankingScoreId:
                rankingConversationConfigTable.currentRankingScoreId,
        })
        .from(conversationTable)
        .innerJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
            ),
        )
        .where(eq(conversationTable.id, conversationId));

    const currentScoreId =
        convRows.length > 0 ? convRows[0].currentRankingScoreId : null;

    if (currentScoreId === null) {
        return {
            snapshotScore: null,
            snapshotRankingScoreId: null,
            snapshotRank: null,
            snapshotParticipantCount: null,
        };
    }

    const scoreRows = await db
        .select({
            entitySlugId: rankingScoreEntityTable.entitySlugId,
            rawScore: rankingScoreEntityTable.score,
            displayScore: rankingScoreEntityTable.displayScore,
            participantCount: rankingScoreEntityTable.participantCount,
        })
        .from(rankingScoreEntityTable)
        .where(eq(rankingScoreEntityTable.rankingScoreId, currentScoreId));

    const itemScore = scoreRows.find((s) => s.entitySlugId === itemSlugId);
    if (itemScore === undefined) {
        return {
            snapshotScore: null,
            snapshotRankingScoreId: null,
            snapshotRank: null,
            snapshotParticipantCount: null,
        };
    }

    // Rank = position in sorted scores (1-based)
    const rank = scoreRows.filter(
        (s) => s.rawScore >= itemScore.rawScore,
    ).length;

    return {
        snapshotScore: itemScore.displayScore,
        snapshotRankingScoreId: currentScoreId,
        snapshotRank: rank,
        snapshotParticipantCount: itemScore.participantCount,
    };
}
