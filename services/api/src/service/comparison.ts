import { requireRankingItemDocument } from "@/shared/prioritizationItemContent.js";
import { getComparisonCandidateSetSize } from "@/shared/utils/comparisonPresentation.js";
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
    surveyAggregateSnapshotTable,
    comparisonUserEntityScoreTable,
    userTable,
} from "@/shared-backend/schema.js";
import { rankingItemResultConditions } from "@/shared-backend/opinionEligibility.js";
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
import { scheduleRankingStatsRefresh } from "./comparisonQueue.js";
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
    type PostgresTransaction,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import type { RankingPerformance } from "@/utils/rankingPerformance.js";
import { analysisCheckpointSlugId } from "./analysisCheckpointSlugId.js";
import { saveComparisonHistory } from "./comparisonHistory.js";
import {
    applyComparisonChange,
    comparisonCatalog,
} from "./comparisonBallot.js";
import { computeGlobalUncertainty } from "./comparisonQueries.js";
import { fetchCurrentConversationTypeConfig } from "./conversationTypeConfig.js";
import {
    checkConversationParticipation,
    lockConversationForVoteAdmission,
    type CheckConversationParticipationFailure,
} from "./participationGate.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    currentAnalysisCloseCondition,
    getClosingResultStatus,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import {
    comparisonCounters,
    comparisonSurveyFrame,
    readServedComparisonSnapshot,
} from "./comparisonSnapshots.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { hasConfiguredSurvey } from "./participantProjectSurvey.js";
import { requireConversationCapabilityBySlug } from "./organizationAuthorization.js";

// --- Types ---

export interface RankedItem {
    itemSlugId: string;
    avgRank: number;
    score: number | null;
    participantCount: number;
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

interface SavedComparisonChange {
    answerCount: number;
    success: true;
    conversationId: number;
}

interface SavedComparisonResponse extends SavedComparisonChange {
    revision: string;
    items: string[];
    uncertainty: Map<string, number>;
    comparisonMethod: RankingMode;
}

function prepareComparisonSave({
    request,
    previous,
    catalog,
}: {
    request: SaveComparisonResponseProps["request"];
    previous: ComparisonAnswer[];
    catalog: Awaited<ReturnType<typeof comparisonCatalog>>;
}) {
    if (catalog.revision !== request.revision)
        throw httpErrors.conflict("Comparison ballot changed");
    if ("operationId" in request) {
        return {
            ...applyComparisonChange({
                items: catalog.items,
                request,
                previous,
            }),
            operation: {
                position: request.position,
                operationId: request.operationId,
                cancel: request.answer === null,
            },
            result: catalog,
        };
    }

    // A full history can retain unchanged answers about retired statements.
    const eligible = new Set(catalog.items);
    const maxSize = getComparisonCandidateSetSize(request.comparisonMethod);
    for (const [index, comparison] of request.comparisons.entries()) {
        const old = previous.at(index);
        if (
            old?.best === comparison.best &&
            old.worst === comparison.worst &&
            old.set.length === comparison.set.length &&
            old.set.every((id, position) => comparison.set[position] === id)
        )
            continue;
        if (
            comparison.set.length > maxSize ||
            comparison.set.some((id) => !eligible.has(id))
        )
            throw httpErrors.conflict(
                "Comparison statements changed; refresh before voting",
            );
    }
    return { ...request, result: catalog };
}

export function saveComparisonResponse(
    props: SaveComparisonResponseProps & { request: ComparisonSaveRequest },
): Promise<SavedComparisonResponse | CheckConversationParticipationFailure>;
export function saveComparisonResponse(
    props: SaveComparisonResponseProps & {
        request: z.infer<typeof Dto.comparisonBallotChange>;
    },
): Promise<SavedComparisonChange | CheckConversationParticipationFailure>;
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
    SavedComparisonChange | CheckConversationParticipationFailure
> {
    const { conversationSlugId, comparisonMethod } = request;
    const save = async () =>
        await getPrimaryDatabase(db).transaction(
            async (
                tx,
            ): Promise<
                | SavedComparisonChange
                | SavedComparisonResponse
                | CheckConversationParticipationFailure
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
                        action: (
                            "operationId" in request
                                ? request.answer === null
                                : request.comparisons.length === 0
                        )
                            ? "withdraw"
                            : "vote",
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

                const { result: catalog, answerCount } =
                    await saveComparisonHistory({
                        tx,
                        conversationId,
                        participantId: participation.participantId,
                        now,
                        prepare: async ({ responseId, previous }) => {
                            const catalog = await comparisonCatalog({
                                tx,
                                conversationSlugId,
                                conversationId,
                                userId: participation.participantId,
                                responseId,
                                method: comparisonMethod,
                            });
                            return prepareComparisonSave({
                                request,
                                previous,
                                catalog,
                            });
                        },
                    });

                const saved: SavedComparisonChange = {
                    success: true,
                    conversationId,
                    answerCount,
                };
                if ("operationId" in request) return saved;

                const fetchUncertainty = () =>
                    computeGlobalUncertainty({
                        db: tx,
                        conversationId,
                        items: catalog.items,
                    });
                const uncertainty =
                    performance === undefined
                        ? await fetchUncertainty()
                        : await performance.measure({
                              phase: "uncertainty",
                              run: fetchUncertainty,
                          });
                return {
                    ...saved,
                    items: catalog.items,
                    uncertainty,
                    revision: await catalog.readRevision(),
                    comparisonMethod,
                };
            },
        );
    const result =
        performance === undefined
            ? await save()
            : await performance.measure({ phase: "transaction", run: save });
    if (!result.success) return result;

    await scheduleRankingStatsRefresh({
        valkey,
        conversationId: result.conversationId,
        conversationSlugId,
        weight: result.answerCount,
    });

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
            const { revision, items } = await comparisonCatalog({
                tx,
                conversationId: conversation.id,
                conversationSlugId,
                responseId,
                userId,
                method: typeConfig.comparisonMethod,
            });
            const uncertainty = await computeGlobalUncertainty({
                db: tx,
                conversationId: conversation.id,
                items,
            });
            return {
                ...history,
                revision,
                items,
                uncertainty,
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

export async function readComparisonCheckpointSnapshot({
    db,
    conversationId,
    rankingStatsSnapshotId,
}: {
    db: PostgresDatabase;
    conversationId: number;
    rankingStatsSnapshotId: number;
}) {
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
    const resolved = alias(snapshot, "checkpoint_result");
    const binding = comparisonAnalysisCloseTable;
    const published = await primary
        .select({ snapshot: resolved })
        .from(snapshot)
        .innerJoin(
            conversationTable,
            and(
                eq(conversationTable.id, snapshot.conversationId),
                readableAnalysisConversationCondition(primary),
            ),
        )
        .leftJoin(binding, eq(binding.originalStatsSnapshotId, snapshot.id))
        .innerJoin(
            resolved,
            and(
                eq(
                    resolved.id,
                    sql<number>`coalesce(${binding.closingStatsSnapshotId}, ${snapshot.id})`,
                ),
                eq(resolved.conversationId, conversationId),
                isNull(resolved.deletedAt),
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
    const result = published.at(0)?.snapshot;
    if (!result) throw httpErrors.notFound("Ranking checkpoint not found");
    return result;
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
}) {
    const snapshot = await readComparisonCheckpointSnapshot({
        db,
        conversationId,
        rankingStatsSnapshotId,
    });
    const { rankings } = await readComparisonResultSnapshot({
        db,
        conversationSlugId,
        rankingStatsSnapshotId: snapshot.id,
        displayPreferences,
        contentVisibility: "historical",
    });
    return {
        rankings,
        rankingStatsSnapshotId: snapshot.id,
        counters: comparisonCounters(snapshot),
    };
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
    const visibility = rankingItemResultConditions(contentVisibility);
    const itemRows = await db
        .select({
            itemSlugId: rankingItemTable.slugId,
            hidden: sql<boolean | null>`${visibility.hidden}`,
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
                visibility.readable,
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
                    redactionReason: row.hidden
                        ? "hidden_by_moderation"
                        : undefined,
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

async function readClosingComparisonResult({
    db: tx,
    conversationSlugId,
    displayPreferences,
}: Pick<
    GetComparisonResultsProps,
    "conversationSlugId" | "displayPreferences"
> & {
    db: PostgresTransaction;
}) {
    const close = conversationAnalysisCloseTable;
    const native = comparisonAnalysisCloseTable;
    const snapshot = rankingConversationStatsSnapshotTable;
    const rows = await tx
        .select({
            target: close.minimumClosingResultRevision,
            published: close.servedResultRevision,
            snapshot,
            failedClosingRevision: native.failedClosingRevision,
        })
        .from(conversationTable)
        .innerJoin(close, currentAnalysisCloseCondition())
        .innerJoin(native, eq(native.closeId, close.id))
        .innerJoin(
            snapshot,
            and(
                eq(snapshot.id, native.closingStatsSnapshotId),
                isNull(snapshot.deletedAt),
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                readableAnalysisConversationCondition(tx),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    if (row === undefined) return undefined;
    const result = await readComparisonResultSnapshot({
        db: tx,
        conversationSlugId,
        rankingStatsSnapshotId: row.snapshot.id,
        displayPreferences,
        contentVisibility: "current",
    });
    return {
        ...result,
        rankingStatsSnapshotId: row.snapshot.id,
        closingResultStatus: getClosingResultStatus({
            target: row.target,
            published: row.published,
            failed: row.failedClosingRevision === row.target,
        }),
        counters: { ...comparisonCounters(row.snapshot), isClosed: true },
    };
}

export async function getComparisonResults(
    params: GetComparisonResultsProps,
): Promise<ComparisonResultsResponse> {
    const { db, valkey, ...request } = params;
    const { refresh, ...response } = await getPrimaryDatabase(db).transaction(
        async (tx) =>
            await readComparisonResults({
                ...request,
                db: tx,
                canWakeWorker: valkey !== undefined,
            }),
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    if (refresh) {
        await scheduleRankingStatsRefresh({
            ...refresh,
            conversationSlugId: request.conversationSlugId,
            valkey,
        });
    }
    return response;
}

async function readComparisonResults({
    db: readDb,
    conversationSlugId,
    displayPreferences,
    lifecycleFilter = "active",
    rankingStatsSnapshotId,
    requestedRankingStatsSnapshotId,
    canWakeWorker,
}: Omit<GetComparisonResultsProps, "db" | "valkey"> & {
    db: PostgresTransaction;
    canWakeWorker: boolean;
}): Promise<
    ComparisonResultsResponse & {
        refresh?: { conversationId: number; weight: number };
    }
> {
    const native = comparisonAnalysisCloseTable;
    const scope = (
        await readDb
            .select({
                conversationId: conversationTable.id,
                closeId: native.closeId,
                isClosed: conversationTable.isClosed,
                finalizedAt: conversationTable.closedFinalizedAt,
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
                    readableAnalysisConversationCondition(readDb),
                ),
            )
    ).at(0);
    if (scope === undefined)
        throw httpErrors.notFound("Comparison conversation not found");
    const { conversationId, closeId, isClosed, finalizedAt } = scope;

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
        return await getHistoricalComparisonResults({
            db: readDb,
            conversationId,
            conversationSlugId,
            rankingStatsSnapshotId,
            displayPreferences,
        });
    }

    if (requestedRankingStatsSnapshotId !== undefined) {
        await requireRankingSnapshotReadFloor({
            db: readDb,
            conversationId,
            requestedRankingStatsSnapshotId,
        });
    }

    async function publishedResult(): Promise<
        ComparisonResultsResponse | undefined
    > {
        if (closeId !== null) {
            const result = await readClosingComparisonResult({
                db: readDb,
                conversationSlugId,
                displayPreferences,
            });
            if (result !== undefined) return result;
            throw httpErrors.conflict("The active comparison result changed");
        }
        if (isClosed && finalizedAt === null) return { rankings: [] };
        const snapshot = await readServedComparisonSnapshot({
            db: readDb,
            conversationId,
        });
        if (snapshot) {
            const { rankings } = await readComparisonResultSnapshot({
                db: readDb,
                conversationSlugId,
                displayPreferences,
                rankingStatsSnapshotId: snapshot.id,
                contentVisibility: "current",
            });
            return {
                rankings,
                rankingStatsSnapshotId: snapshot.id,
                counters: comparisonCounters(snapshot),
            };
        }
        if (isClosed) return { rankings: [] };
    }

    const archived =
        lifecycleFilter === "completed" || lifecycleFilter === "canceled";
    const published =
        lifecycleFilter === "active" || (isClosed && !archived)
            ? await publishedResult()
            : undefined;
    if (published && lifecycleFilter === "active") return published;
    if (published && lifecycleFilter === "in_progress") {
        return {
            ...published,
            rankings: published.rankings.filter(
                (item) => item.lifecycleStatus === "in_progress",
            ),
        };
    }

    const rows = await currentPrioritizationItemsQuery({
        db: readDb,
        conversationId,
        lifecycleFilter,
    });
    const publishedSlugs = new Set(
        published?.rankings.map((item) => item.itemSlugId),
    );
    const items = await displayCurrentPrioritizationItems({
        db: readDb,
        rows: published
            ? rows.filter(
                  (item) =>
                      (item.lifecycleStatus === "completed" ||
                          item.lifecycleStatus === "canceled") &&
                      !publishedSlugs.has(item.slugId),
              )
            : rows,
        conversationSlugId,
        displayPreferences,
    });

    if (archived || published) {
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
        return published
            ? { ...published, rankings: [...published.rankings, ...rankings] }
            : { rankings };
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
    let refresh;
    if (scored.length === 0 && items.length >= 2 && canWakeWorker) {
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
        if (participation.count > 0) {
            refresh = { conversationId, weight: participation.count };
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

    return { rankings, refresh };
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

export async function readComparisonCheckpoints({
    db: readDb,
    conversationId,
}: {
    db: ReplicaDatabase;
    conversationId: number;
}): Promise<RankingStatsCheckpointsResponse> {
    const earliestRows = await readDb
        .select({
            snapshot: rankingConversationStatsSnapshotTable,
            surveyId: surveyAggregateSnapshotTable.id,
        })
        .from(rankingConversationStatsSnapshotTable)
        .leftJoin(
            surveyAggregateSnapshotTable,
            eq(
                surveyAggregateSnapshotTable.rankingStatsSnapshotId,
                rankingConversationStatsSnapshotTable.id,
            ),
        )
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
            surveyId: surveyAggregateSnapshotTable.id,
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
        .leftJoin(
            surveyAggregateSnapshotTable,
            eq(
                surveyAggregateSnapshotTable.rankingStatsSnapshotId,
                resolved.id,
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
    const earliest = earliestRows.at(0)?.snapshot;
    if (earliest !== undefined) {
        checkpointsById.set(earliest.id, {
            rankingStatsSnapshotId: earliest.id,
            ...(earliestRows.at(0)?.surveyId != null
                ? { hasSurvey: true }
                : {}),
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
            ...(row.surveyId !== null ? { hasSurvey: true } : {}),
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
            const conversation = (
                await tx
                    .select({
                        id: conversationTable.id,
                        method: config.rankingMode,
                        isClosed: conversationTable.isClosed,
                        finalizedAt: conversationTable.closedFinalizedAt,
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
            const hasSurvey =
                (await hasConfiguredSurvey({
                    db: tx,
                    conversationId: conversation.id,
                })) ||
                (
                    await tx
                        .select({ id: surveyAggregateSnapshotTable.id })
                        .from(surveyAggregateSnapshotTable)
                        .innerJoin(
                            rankingConversationStatsSnapshotTable,
                            eq(
                                rankingConversationStatsSnapshotTable.id,
                                surveyAggregateSnapshotTable.rankingStatsSnapshotId,
                            ),
                        )
                        .where(
                            and(
                                eq(
                                    surveyAggregateSnapshotTable.conversationId,
                                    conversation.id,
                                ),
                                isNull(
                                    rankingConversationStatsSnapshotTable.deletedAt,
                                ),
                            ),
                        )
                        .limit(1)
                ).length > 0 ||
                undefined;
            if (audience.kind === "management") {
                await requireConversationCapabilityBySlug({
                    db: tx,
                    userId: audience.userId,
                    conversationSlugId,
                    capability: "conversation_view_restricted_survey",
                });
            } else {
                const reason = getCommunityResultsRestriction(conversation);
                if (reason !== undefined)
                    return { kind: "restricted", reason, hasSurvey };
            }
            const checkpoints = await readComparisonCheckpoints({
                db: tx,
                conversationId: conversation.id,
            });
            const timeline = checkpoints.map((checkpoint) => ({
                checkpointSlugId: analysisCheckpointSlugId({
                    method: "comparison",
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
                hasSurvey,
                checkpoints: timeline,
            };
            if (checkpointSlugId !== undefined) {
                const index = timeline.findIndex(
                    (row) => row.checkpointSlugId === checkpointSlugId,
                );
                const selected = index < 0 ? undefined : checkpoints.at(index);
                if (!selected)
                    throw httpErrors.notFound("Ranking checkpoint not found");
                const { rankings, rankingStatsSnapshotId, counters } =
                    await getHistoricalComparisonResults({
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
                        surveyFrame: comparisonSurveyFrame({
                            conversationSlugId,
                            snapshotId: rankingStatsSnapshotId,
                        }),
                        ranking: rankings,
                        counts: comparisonReportCounts({
                            ...counters,
                            itemCount: counters.opinionCount,
                        }),
                    },
                };
            }
            // A re-close has no current result until its own publication. The
            // previous close is still available through its checkpoint above.
            if (conversation.isClosed && conversation.finalizedAt === null)
                return report;
            if (conversation.closeId !== null) {
                const selected = await readClosingComparisonResult({
                    db: tx,
                    conversationSlugId,
                    displayPreferences,
                });
                if (!selected) return report;
                return {
                    ...report,
                    closingResultStatus: selected.closingResultStatus,
                    frame: {
                        ranking: selected.rankings,
                        surveyFrame: comparisonSurveyFrame({
                            conversationSlugId,
                            snapshotId: selected.rankingStatsSnapshotId,
                        }),
                        counts: comparisonReportCounts({
                            ...selected.counters,
                            itemCount: selected.counters.opinionCount,
                        }),
                    },
                };
            }
            const latest = await readServedComparisonSnapshot({
                db: tx,
                conversationId: conversation.id,
            });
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
                    surveyFrame: comparisonSurveyFrame({
                        conversationSlugId,
                        snapshotId: latest.id,
                    }),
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
            rankingMode: rankingConversationConfigTable.rankingMode,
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
