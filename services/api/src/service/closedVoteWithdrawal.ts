import { httpErrors } from "@fastify/sensible";
import {
    and,
    eq,
    exists,
    gt,
    inArray,
    isNotNull,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { log } from "@/app.js";
import {
    reconcileOpinionVoteCounters,
    scheduleConversationAnalysisRefresh,
} from "@/shared-backend/conversationCounters.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    comparisonAnswerTable,
    comparisonResponseTable,
    comparisonUserEntityScoreTable,
    conversationAnalysisCloseTable,
    conversationTable,
    deviceTable,
    opinionTable,
    qvCalculationTable,
    userTable,
    voteTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { zodComparisonAnswer } from "@/shared/types/zod.js";
import { restoreComparisonEngine } from "@/shared/utils/comparisonEngine.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { getDeviceStatus } from "./authUtil.js";
import { lockGatheringIdentity } from "./gatheringAccess.js";
import {
    currentAnalysisCloseCondition,
    readableAnalysisConversationCondition,
} from "./closedAnalysisQueries.js";
import { lockRankingScoringConfig } from "./comparison.js";
import { comparisonCatalog } from "./comparisonBallot.js";
import { scheduleRankingStatsRefresh } from "./comparisonQueue.js";
import { transitionQvCalculation } from "./qvLifecycle.js";
import { buildQvOwnerResponseQuery } from "./qvQueries.js";
import { clearClosedQvBallot } from "./qvResponses.js";

type WithdrawalTarget = z.infer<
    typeof Dto.closedVoteWithdrawalOutcomeRequest
>["target"];
type ComparisonTarget = Extract<WithdrawalTarget, { kind: "comparison" }>;

function finalizedVoteWithdrawalCondition({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}) {
    const conversation = conversationTable;
    return and(
        eq(conversation.slugId, conversationSlugId),
        readableAnalysisConversationCondition(db),
        eq(conversation.isClosed, true),
        eq(conversation.voteBufferDrained, true),
        isNotNull(conversation.closedFinalizedAt),
    );
}

function readyQvClose(db: PostgresJsDatabase) {
    const calculation = qvCalculationTable;
    const close = conversationAnalysisCloseTable;
    return db
        .select({ id: close.id })
        .from(close)
        .innerJoin(
            calculation,
            and(
                eq(calculation.conversationId, close.conversationId),
                eq(calculation.generation, close.sourceRevision),
                eq(calculation.status, "ready"),
                isNotNull(calculation.inputSnapshotId),
            ),
        );
}

function comparisonResponseOwner({
    conversationId,
    userId,
}: {
    conversationId: number | typeof conversationTable.id;
    userId: string;
}) {
    return and(
        eq(comparisonResponseTable.conversationId, conversationId),
        eq(comparisonResponseTable.participantId, userId),
    );
}

function activePolisVotes({
    db,
    conversationId,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationId: number | typeof conversationTable.id;
    userId: string;
}) {
    return and(
        eq(voteTable.authorId, userId),
        isNotNull(voteTable.currentContentId),
        inArray(
            voteTable.opinionId,
            db
                .select({ id: opinionTable.id })
                .from(opinionTable)
                .where(eq(opinionTable.conversationId, conversationId)),
        ),
    );
}

export async function getClosedVoteWithdrawalStatus({
    db,
    conversationSlugId,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    userId: string;
}): Promise<z.infer<typeof Dto.closedVoteWithdrawalStatusResponse>> {
    const primary = getPrimaryDatabase(db);
    const owner = { conversationId: conversationTable.id, userId };
    const votes = primary
        .select({ id: voteTable.id })
        .from(voteTable)
        .where(activePolisVotes({ db: primary, ...owner }));
    const answers = primary
        .select({ id: comparisonAnswerTable.id })
        .from(comparisonResponseTable)
        .innerJoin(
            comparisonAnswerTable,
            eq(
                comparisonAnswerTable.comparisonResponseId,
                comparisonResponseTable.id,
            ),
        )
        .where(
            and(
                comparisonResponseOwner(owner),
                isNull(comparisonAnswerTable.deletedAt),
            ),
        );
    const ballot = buildQvOwnerResponseQuery({
        db: primary,
        ...owner,
        savedOnly: true,
    });
    const scopes = await primary
        .select({ closeEpoch: conversationTable.voteBufferEpoch })
        .from(conversationTable)
        .where(
            and(
                finalizedVoteWithdrawalCondition({
                    db: primary,
                    conversationSlugId,
                }),
                or(
                    and(
                        eq(conversationTable.conversationType, "polis"),
                        exists(votes),
                    ),
                    and(
                        eq(conversationTable.prioritizationType, "comparisons"),
                        exists(answers),
                    ),
                    and(
                        eq(conversationTable.prioritizationType, "qv"),
                        exists(ballot),
                        exists(
                            readyQvClose(primary).where(
                                currentAnalysisCloseCondition(),
                            ),
                        ),
                    ),
                ),
            ),
        );
    const scope = scopes.at(0);
    return scope !== undefined
        ? { available: true, closeEpoch: scope.closeEpoch }
        : { available: false };
}

// A position can refer to a different answer after a withdrawal. The receipt
// lives on the retired row, never on the answer that moved into its place.
async function comparisonWithdrawn({
    tx,
    conversationId,
    userId,
    target,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    userId: string;
    target: ComparisonTarget;
}) {
    const receipts = await tx
        .select({ position: comparisonAnswerTable.position })
        .from(comparisonResponseTable)
        .innerJoin(
            comparisonAnswerTable,
            eq(
                comparisonAnswerTable.comparisonResponseId,
                comparisonResponseTable.id,
            ),
        )
        .where(
            and(
                comparisonResponseOwner({ conversationId, userId }),
                eq(
                    comparisonAnswerTable.cancelledByOperationId,
                    target.operationId,
                ),
                isNotNull(comparisonAnswerTable.deletedAt),
            ),
        );
    const receipt = receipts.at(0);
    if (receipt && receipt.position !== target.position)
        throw httpErrors.conflict("Comparison changed");
    return !!receipt;
}

function mappingVote({
    tx,
    conversationId,
    userId,
    opinionSlugId,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    userId: string;
    opinionSlugId: string;
}) {
    return tx
        .select({
            id: voteTable.id,
            currentContentId: voteTable.currentContentId,
            withdrawnAt: voteTable.withdrawnAt,
        })
        .from(voteTable)
        .innerJoin(opinionTable, eq(opinionTable.id, voteTable.opinionId))
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                eq(opinionTable.slugId, opinionSlugId),
                eq(voteTable.authorId, userId),
            ),
        );
}

export async function readClosedVoteWithdrawalOutcome({
    db,
    didWrite,
    request,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    request: z.infer<typeof Dto.closedVoteWithdrawalOutcomeRequest>;
}) {
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const owner = await lockGatheringIdentity({ tx, didWrite });
        if (!owner) throw httpErrors.unauthorized();
        if (owner.userId !== request.expectedViewerId)
            throw httpErrors.conflict("Viewer changed");
        const scopes = await tx
            .select({
                id: conversationTable.id,
                type: conversationTable.conversationType,
                method: conversationTable.prioritizationType,
            })
            .from(conversationTable)
            .where(
                and(
                    finalizedVoteWithdrawalCondition({
                        db: tx,
                        conversationSlugId: request.conversationSlugId,
                    }),
                    eq(conversationTable.voteBufferEpoch, request.closeEpoch),
                ),
            )
            .for("share");
        const scope = scopes.at(0);
        if (!scope) throw httpErrors.conflict("Conversation close changed");
        const ballot = { conversationId: scope.id, userId: owner.userId };
        const { target } = request;
        if (scope.type === "polis" && target.kind === "mapping") {
            const votes = await mappingVote({
                tx,
                ...ballot,
                opinionSlugId: target.opinionSlugId,
            });
            const vote = votes.at(0);
            return {
                withdrawn:
                    vote?.currentContentId === null &&
                    vote.withdrawnAt !== null,
            };
        }
        if (scope.method !== "comparisons" || target.kind !== "comparison")
            throw httpErrors.conflict("Voting method changed");
        return {
            withdrawn: await comparisonWithdrawn({ tx, ...ballot, target }),
        };
    });
}

async function withdrawComparisonAnswer({
    tx,
    conversationId,
    conversationSlugId,
    target,
    userId,
    now,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    conversationSlugId: string;
    target: ComparisonTarget;
    userId: string;
    now: Date;
}): Promise<boolean> {
    const config = await lockRankingScoringConfig({ db: tx, conversationId });
    const responses = await tx
        .select({
            id: comparisonResponseTable.id,
            comparisons: comparisonResponseTable.comparisons,
        })
        .from(comparisonResponseTable)
        .where(comparisonResponseOwner({ conversationId, userId }))
        .for("update");
    const response = responses.at(0);
    if (!config || !response) throw httpErrors.conflict("Ballot unavailable");
    if (await comparisonWithdrawn({ tx, conversationId, userId, target }))
        return false;
    const catalog = await comparisonCatalog({
        tx,
        conversationId,
        conversationSlugId,
        userId,
        responseId: response.id,
        method: config.rankingMode,
    });
    const comparisons = z
        .array(zodComparisonAnswer)
        .parse(response.comparisons);
    const answer = comparisons.at(target.position);
    if (catalog.revision !== target.revision || !answer)
        throw httpErrors.conflict("Comparison ballot changed");

    const active = and(
        eq(comparisonAnswerTable.comparisonResponseId, response.id),
        isNull(comparisonAnswerTable.deletedAt),
    );
    const answers = await tx
        .update(comparisonAnswerTable)
        .set({ deletedAt: now, cancelledByOperationId: target.operationId })
        .where(
            and(
                active,
                eq(comparisonAnswerTable.position, target.position),
                eq(comparisonAnswerTable.bestSlugId, answer.best),
                eq(comparisonAnswerTable.worstSlugId, answer.worst),
            ),
        );
    if (answers.count !== 1) throw httpErrors.conflict("Comparison changed");
    // Move the suffix outside the active range before closing the gap: the
    // partial unique index checks each row immediately, in no guaranteed order.
    const size = comparisons.length;
    if (target.position + 1 < size) {
        const position = comparisonAnswerTable.position;
        await tx
            .update(comparisonAnswerTable)
            .set({ position: sql`${position} + ${size}` })
            .where(and(active, gt(position, target.position)));
        await tx
            .update(comparisonAnswerTable)
            .set({ position: sql`${position} - ${size + 1}` })
            .where(and(active, gt(position, size)));
    }
    comparisons.splice(target.position, 1);
    const engine =
        comparisons.length > 0 && catalog.items.length >= 2
            ? restoreComparisonEngine({ items: catalog.items, comparisons })
            : undefined;
    await tx
        .update(comparisonUserEntityScoreTable)
        .set({ deletedAt: now })
        .where(
            and(
                eq(
                    comparisonUserEntityScoreTable.comparisonResponseId,
                    response.id,
                ),
                isNull(comparisonUserEntityScoreTable.deletedAt),
            ),
        );
    await tx
        .update(comparisonResponseTable)
        .set({
            comparisons,
            ranking: engine?.result ?? null,
            isComplete: engine?.complete ?? false,
            updatedAt: now,
        })
        .where(eq(comparisonResponseTable.id, response.id));
    return true;
}

export async function withdrawClosedVotes({
    db,
    didWrite,
    userId,
    request,
    now,
    valkey,
}: {
    db: PostgresJsDatabase;
    didWrite: string;
    userId: string;
    request: z.infer<typeof Dto.closedVoteWithdrawalRequest>;
    now: Date;
    valkey?: Valkey;
}): Promise<z.infer<typeof Dto.closedVoteWithdrawalResponse>> {
    if (userId !== request.expectedViewerId)
        throw httpErrors.conflict("Viewer changed; confirm withdrawal again");
    const comparisonRefreshId = await getPrimaryDatabase(db).transaction(
        async (tx) => {
            // Recheck the signed owner under account → device → conversation locks.
            await tx
                .select({ id: userTable.id })
                .from(userTable)
                .where(eq(userTable.id, userId))
                .for("share");
            await tx
                .select({ didWrite: deviceTable.didWrite })
                .from(deviceTable)
                .where(eq(deviceTable.didWrite, didWrite))
                .for("share");
            const device = await getDeviceStatus({ db: tx, didWrite, now });
            if (
                !device.isKnown ||
                device.userId !== userId ||
                (device.isRegistered && !device.isLoggedIn)
            )
                throw httpErrors.unauthorized("Voting identity unavailable");

            const scope = (
                await tx
                    .select({
                        id: conversationTable.id,
                        closeEpoch: conversationTable.voteBufferEpoch,
                        conversationType: conversationTable.conversationType,
                        prioritizationType:
                            conversationTable.prioritizationType,
                    })
                    .from(conversationTable)
                    .where(
                        finalizedVoteWithdrawalCondition({
                            db: tx,
                            conversationSlugId: request.conversationSlugId,
                        }),
                    )
                    .for("no key update")
            ).at(0);
            if (scope?.closeEpoch !== request.closeEpoch)
                throw httpErrors.conflict(
                    "Conversation close changed; confirm withdrawal again",
                );
            const owner = { conversationId: scope.id, userId };
            if (scope.conversationType === "polis") {
                if (!("target" in request) || request.target.kind !== "mapping")
                    throw httpErrors.conflict("Select one vote");
                const votes = await mappingVote({
                    tx,
                    ...owner,
                    opinionSlugId: request.target.opinionSlugId,
                }).for("update", { of: voteTable });
                const vote = votes.at(0);
                if (
                    !vote ||
                    (vote.currentContentId === null &&
                        vote.withdrawnAt === null)
                )
                    throw httpErrors.conflict("Vote unavailable");
                if (vote.currentContentId === null) return undefined;
                // The vote buffer is sealed and drained. There is no older write
                // that can revive these pointers, and no sealed input is touched.
                const withdrawn = await tx
                    .update(voteTable)
                    .set({
                        currentContentId: null,
                        withdrawnAt: now,
                        updatedAt: now,
                    })
                    .where(eq(voteTable.id, vote.id))
                    .returning({ opinionId: voteTable.opinionId });
                if (withdrawn.length > 0) {
                    await reconcileOpinionVoteCounters({
                        db: tx,
                        opinionIds: withdrawn.map(({ opinionId }) => opinionId),
                    });
                    await scheduleConversationAnalysisRefresh({
                        db: tx,
                        conversationId: scope.id,
                        log,
                    });
                }
            } else if (scope.prioritizationType === "comparisons") {
                if (
                    !("target" in request) ||
                    request.target.kind !== "comparison"
                )
                    throw httpErrors.conflict("Select one comparison");
                if (
                    await withdrawComparisonAnswer({
                        tx,
                        ...owner,
                        now,
                        conversationSlugId: request.conversationSlugId,
                        target: request.target,
                    })
                )
                    return scope.id;
            } else if (scope.prioritizationType === "qv") {
                if ("target" in request)
                    throw httpErrors.conflict("Voting method changed");
                const bindings = await readyQvClose(tx)
                    .innerJoin(
                        conversationTable,
                        currentAnalysisCloseCondition(),
                    )
                    .where(eq(conversationTable.id, scope.id));
                const bound = bindings.at(0);
                if (bound === undefined)
                    throw httpErrors.conflict("No complete closing result");
                if (await clearClosedQvBallot({ tx, ...owner, request, now })) {
                    await transitionQvCalculation({
                        db: tx,
                        conversationId: scope.id,
                        conversationSlugId: request.conversationSlugId,
                        action: "refresh",
                        closeId: bound.id,
                    });
                }
            } else {
                throw httpErrors.conflict(
                    "Voting method does not support this withdrawal",
                );
            }
            return undefined;
        },
    );
    if (comparisonRefreshId !== undefined)
        await scheduleRankingStatsRefresh({
            valkey,
            conversationId: comparisonRefreshId,
            conversationSlugId: request.conversationSlugId,
        });
    return { success: true };
}
