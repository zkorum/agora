/**
 * Acceptance means the action reached Valkey, not durable PostgreSQL storage.
 * Batch persistence fences source/lifecycle changes and older concurrent flushes.
 * All cache I/O remains outside the batch's database transaction.
 */

import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { eq, and, or, sql, inArray, isNull, type SQL } from "drizzle-orm";
import {
    voteTable,
    voteContentTable,
    opinionTable,
    conversationTable,
    opinionModerationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { getEligibleParticipantIdsForAnalysis } from "@/shared-backend/surveyAnalysis.js";
import type { VotingOption } from "@/shared/types/zod.js";
import { z } from "zod";
import { config, log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { LogContext } from "@/shared-backend/logPrivacy.js";
import { nowZeroMs } from "@/shared/util.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import { VALKEY_QUEUE_KEYS } from "@/shared-backend/valkeyQueues.js";
import {
    enqueueConversationForMathWork,
    scheduleAnalysisUpdate,
    type AnalysisSchedule,
} from "@/shared-backend/analysisScheduler.js";
import { Script } from "@valkey/valkey-glide";
import type { ValkeyRef } from "./valkeyRef.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import {
    createStatementVoteMilestoneNotifications,
    type StatementVoteMilestone,
    type VoteNotificationDelivery,
} from "./notification.js";
import { queueOpinionVoteCountsUpdatedEvent } from "./realtimeEventOutbox.js";
import { createVoteBufferProgress } from "./voteBufferProgress.js";
import { partitionVoteBatches } from "./voteBatches.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { httpErrors } from "@fastify/sensible";
import {
    getBufferedVoteKey,
    voteBufferScope,
    parseBufferedVote,
    type BufferedVote,
    type VoteBufferInput,
} from "./voteBufferTypes.js";
import { finalizeCurrentPolisConversation } from "./conversationFinalization.js";
import { sealVoteBuffer } from "./voteBufferLifecycle.js";
import {
    buildClosingVoteDrainQuery,
    closingVoteDrainLimit,
} from "./voteQueries.js";

// ============================================================================
// Lua Scripts (inline for bundling - no separate files needed)
// ============================================================================

/**
 * Atomic acceptance/coalescing, with a cache sequence fencing concurrent flushes.
 * Client sequences suppress delayed retries even after queue cleanup. Ordering
 * guards share Valkey's accepted-loss contract and expire after one idle day.
 *
 * KEYS[1] = sorted set key (index)
 * KEYS[2] = hash key (data)
 * ARGV[1] = member (userId:epoch:opinionId)
 * ARGV[2] = score (timestamp in ms)
 * ARGV[3] = data (JSON vote)
 *
 * KEYS[3..7] = opinion, conversation, lifecycle gate, client order, sequence prefixes
 * ARGV[4] = last persisted sequence (repairs a missing cache counter)
 * Returns: 1 accepted, 0 closed, 2 already superseded by this client's action.
 */
export const ADD_VOTE_SCRIPT = `
local indexKey = KEYS[1]
local dataKey = KEYS[2]
local member = ARGV[1]
local score = tonumber(ARGV[2])
local vote = cjson.decode(ARGV[3])
local orderKey = nil
local gate = redis.call('GET', KEYS[5] .. vote.voteBufferEpoch)
if gate == 'closed' then
    return 0
end
if vote.clientAction then
    orderKey = KEYS[6] .. member .. ':' .. vote.clientAction.sessionId
    local previous = tonumber(redis.call('GET', orderKey) or '0')
    if previous >= vote.clientAction.sequence then return 2 end
end
local sequenceKey = KEYS[7] .. vote.voteBufferEpoch
local sequence = tonumber(redis.call('GET', sequenceKey) or '0')
local baseline = tonumber(ARGV[4] or '0')
if sequence < baseline then redis.call('SET', sequenceKey, baseline) end
vote.bufferSequence = redis.call('INCR', sequenceKey)
redis.call('EXPIRE', sequenceKey, 86400)
local data = cjson.encode(vote)
redis.call('ZADD', indexKey, score, member)
redis.call('HSET', dataKey, member, data)
local opinionId = string.match(member, ':([^:]+)$')
redis.call('HSET', KEYS[3] .. opinionId, member, data)
redis.call('HSET', KEYS[4] .. vote.conversationId, member, '1')
if orderKey then redis.call('SET', orderKey, vote.clientAction.sequence, 'EX', 86400) end
return 1
`;

export const READ_VOTES_SCRIPT = `
local start = 0
if ARGV[2] then
    if redis.call('HGET', KEYS[2], ARGV[2]) ~= ARGV[3] then return {} end
    local rank = redis.call('ZRANK', KEYS[1], ARGV[2])
    if not rank or rank + 1 ~= tonumber(ARGV[4]) then return {} end
    start = rank + 1
end
local members = redis.call('ZRANGE', KEYS[1], start, start + tonumber(ARGV[1]) - 1)
local votes = {}
for _, member in ipairs(members) do
    local data = redis.call('HGET', KEYS[2], member)
    if data then
        table.insert(votes, {member, data})
    else
        redis.call('ZREM', KEYS[1], member)
    end
end
return votes
`;

/**
 * Atomic cleanup votes script:
 * - Only delete the exact payload that was persisted, including for equal timestamps
 * - Removes from both sorted set and hash atomically
 *
 * KEYS[1] = sorted set key (index)
 * KEYS[2] = hash key (data)
 * KEYS[3] = opinion lookup prefix
 * KEYS[4] = conversation lookup prefix
 * ARGV = pairs of [member, expectedData, member, expectedData, ...]
 *
 * Returns: number of entries deleted
 */
export const CLEANUP_VOTES_SCRIPT = `
local indexKey = KEYS[1]
local dataKey = KEYS[2]
local deleted = 0

for i = 1, #ARGV, 2 do
    local member = ARGV[i]
    local expectedData = ARGV[i + 1]
    local currentData = redis.call('HGET', dataKey, member)

    if currentData and currentData == expectedData then
        redis.call('ZREM', indexKey, member)
        redis.call('HDEL', dataKey, member)
        local opinionId = string.match(member, ':([^:]+)$')
        redis.call('HDEL', KEYS[3] .. opinionId, member)
        local ok, vote = pcall(cjson.decode, currentData)
        if ok and type(vote) == 'table' and vote.conversationId then
            redis.call('HDEL', KEYS[4] .. vote.conversationId, member)
        end
        deleted = deleted + 1
    end
end
return deleted
`;

// ============================================================================
// Types and Schemas
// ============================================================================

type VoteOptionCounts = Pick<
    typeof opinionTable.$inferSelect,
    "numAgrees" | "numDisagrees" | "numPasses"
>;

interface StatementVoteDelta extends VoteOptionCounts {
    eligibleVoterDelta: number;
    addedSeedVoterIds: Set<string>;
}

function getVoteNotificationProgress({
    source,
    eligibleVoterDelta,
}: {
    source: VoteOptionCounts & {
        isSeed: boolean;
        authorVoteContentId: number | null;
        highWaterMark: number;
    };
    eligibleVoterDelta: number;
}) {
    const selfVote =
        !source.isSeed && source.authorVoteContentId !== null ? 1 : 0;
    const before =
        source.numAgrees + source.numDisagrees + source.numPasses - selfVote;
    const after = before + eligibleVoterDelta;
    // Imported statements can already have votes before the first buffered vote.
    const previousPeak = Math.max(source.highWaterMark, before);
    return {
        highWaterMark: Math.max(previousPeak, after),
        milestone:
            after > previousPeak
                ? config.VOTE_NOTIF_MILESTONES.find(
                      (threshold) =>
                          threshold > previousPeak && threshold <= after,
                  )
                : undefined,
    };
}

const enqueueResultSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

export interface VoteBuffer {
    add: (params: {
        vote: VoteBufferInput;
    }) => Promise<undefined | "conversation_closed">;
    hasBlockingVotes: (params: {
        db: PostgresJsDatabase;
        opinionId: number;
        authorId: string | null;
        isSeed: boolean;
    }) => Promise<boolean>;
    flush: (sourceConversationId?: number) => Promise<void>;
    shutdown: () => Promise<void>;
}

export async function readVoteBufferScope({
    db,
    vote,
}: {
    db: PostgresJsDatabase;
    vote: Pick<VoteBufferInput, "userId" | "conversationId" | "opinionId">;
}) {
    const rows = await getPrimaryDatabase(db)
        .select({
            epoch: conversationTable.voteBufferEpoch,
            isClosed: conversationTable.isClosed,
            sequence: voteTable.bufferSequence,
            previousEpoch: voteTable.bufferEpoch,
        })
        .from(conversationTable)
        .leftJoin(
            voteTable,
            and(
                eq(voteTable.opinionId, vote.opinionId),
                eq(voteTable.authorId, vote.userId),
            ),
        )
        .where(eq(conversationTable.id, vote.conversationId));
    const current = rows.at(0);
    return current && !current.isClosed ? voteBufferScope(current) : undefined;
}

interface CreateVoteBufferParams {
    db: PostgresJsDatabase;
    valkeyRef: ValkeyRef;
    flushIntervalMs: number;
    valkeyBatchLimit: number;
    stallWarningMs?: number;
    realtimeSSEManager?: Pick<RealtimeSSEManager, "broadcastToUser">;
}

// ============================================================================
// Vote Buffer Implementation
// ============================================================================

/**
 * Create vote buffer with encapsulated state
 *
 * Batching reduces opinion UPDATE frequency from 100x/sec to 1x/sec
 * during heavy voting periods, eliminating hot row contention.
 *
 * Pattern: Closure-based immutable API (Zustand-style)
 * - State encapsulated in closure
 * - Exposed functions never mutate external parameters
 * - Pure functional interface
 */
export function createVoteBuffer({
    db,
    valkeyRef,
    flushIntervalMs,
    valkeyBatchLimit,
    stallWarningMs = 30_000,
    realtimeSSEManager,
}: CreateVoteBufferParams): VoteBuffer {
    // Encapsulated mutable state (private to closure)
    const opinionBufferPrefix = `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:opinion:`;
    const conversationBufferPrefix = `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:conversation:`;
    const gatePrefix = `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:gate:`;
    let isShuttingDown = false;
    let flushInProgress: Promise<void> | undefined;

    // Lua script objects (created once, reused for all calls)
    // IMPORTANT: Must call release() on shutdown to prevent memory leaks
    let addVoteScript: Script | undefined = new Script(ADD_VOTE_SCRIPT);
    let cleanupVotesScript: Script | undefined = new Script(
        CLEANUP_VOTES_SCRIPT,
    );
    const readVotesScript = new Script(READ_VOTES_SCRIPT);

    const getValkey = (): Valkey | undefined => valkeyRef.current;

    let closingAfterId: number | undefined;
    const completeClosingDrains = async (
        failed: ReadonlyMap<number, unknown>,
    ): Promise<void> => {
        const writer = getPrimaryDatabase(db);
        const closing = await buildClosingVoteDrainQuery({
            db: writer,
            afterId: closingAfterId,
        });
        closingAfterId =
            closing.length === closingVoteDrainLimit
                ? closing.at(-1)?.id
                : undefined;
        for (const conversation of closing) {
            if (failed.has(conversation.id)) continue;
            const valkey = getValkey();
            if (valkey !== undefined) {
                try {
                    await sealVoteBuffer({
                        valkey,
                        epoch: conversation.epoch,
                    });
                    if (
                        (await valkey.hlen(
                            `${conversationBufferPrefix}${String(conversation.id)}`,
                        )) > 0
                    )
                        continue;
                } catch (error) {
                    // Cache loss is accepted. The durable lifecycle fence still
                    // prevents late batches from changing finalized mathematics.
                    logApiError({
                        logger: log,
                        level: "error",
                        event: {
                            event: "vote_buffer",
                            voteBufferOperation: "fetch",
                        },
                        error,
                    });
                }
            }
            await writer.transaction(async (tx) => {
                const updated = await tx
                    .update(conversationTable)
                    .set({ voteBufferDrained: true })
                    .where(
                        and(
                            eq(conversationTable.id, conversation.id),
                            eq(
                                conversationTable.voteBufferEpoch,
                                conversation.epoch,
                            ),
                            eq(conversationTable.isClosed, true),
                            eq(conversationTable.voteBufferDrained, false),
                        ),
                    )
                    .returning({ id: conversationTable.id });
                if (updated.length === 0) return;
                if (
                    !(await finalizeCurrentPolisConversation({
                        db: tx,
                        conversationId: conversation.id,
                    }))
                ) {
                    await scheduleAnalysisUpdate({
                        db: tx,
                        conversationId: conversation.id,
                        log,
                        change: "drain",
                    });
                }
            });
        }
    };

    // Helper functions
    const getVoteKey = ({
        userId,
        opinionId,
    }: Pick<BufferedVote, "userId" | "opinionId">): string =>
        `${userId}:${String(opinionId)}`;

    const calculateCounterDelta = ({
        existingVote,
        newVote,
    }: {
        existingVote: VotingOption | null;
        newVote: VotingOption | "cancel";
    }): VoteOptionCounts => {
        const delta: VoteOptionCounts = {
            numAgrees: 0,
            numDisagrees: 0,
            numPasses: 0,
        };

        // Remove existing vote
        if (existingVote === "agree") {
            delta.numAgrees = -1;
        } else if (existingVote === "disagree") {
            delta.numDisagrees = -1;
        } else if (existingVote === "pass") {
            delta.numPasses = -1;
        }

        // Add new vote
        if (newVote === "agree") {
            delta.numAgrees += 1;
        } else if (newVote === "disagree") {
            delta.numDisagrees += 1;
        } else if (newVote === "pass") {
            delta.numPasses += 1;
        }
        // cancel: no addition

        return delta;
    };

    /**
     * Add vote to buffer (or update existing buffered vote)
     * Never acknowledge a failed enqueue or silently fall back to local memory.
     */
    const add = async ({
        vote,
    }: {
        vote: VoteBufferInput;
    }): Promise<undefined | "conversation_closed"> => {
        if (isShuttingDown) {
            throw new Error("[VoteBuffer] Cannot add votes during shutdown");
        }

        const valkey = getValkey();
        const {
            scope: { epoch: voteBufferEpoch, minimumSequence },
            ...action
        } = vote;
        if (valkey !== undefined && addVoteScript !== undefined) {
            const score = vote.timestamp.getTime();
            const data = JSON.stringify({ ...action, voteBufferEpoch });

            try {
                const accepted = enqueueResultSchema.parse(
                    await valkey.invokeScript(addVoteScript, {
                        keys: [
                            VALKEY_QUEUE_KEYS.VOTE_BUFFER_INDEX,
                            VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                            opinionBufferPrefix,
                            conversationBufferPrefix,
                            gatePrefix,
                            `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:order:`,
                            `${VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA}:sequence:`,
                        ],
                        args: [
                            getBufferedVoteKey({ ...vote, voteBufferEpoch }),
                            String(score),
                            data,
                            String(minimumSequence),
                        ],
                    }),
                );
                return accepted === 0 ? "conversation_closed" : undefined;
            } catch (error: unknown) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: {
                        event: "vote_buffer",
                        voteBufferOperation: "enqueue",
                    },
                    error,
                });
                throw httpErrors.serviceUnavailable(
                    "Vote buffer is unavailable",
                );
            }
        }
        throw httpErrors.serviceUnavailable("Vote buffer is unavailable");
    };

    const hasBlockingVotes = async ({
        db: authoritativeDb,
        opinionId,
        authorId,
        isSeed,
    }: Parameters<VoteBuffer["hasBlockingVotes"]>[0]): Promise<boolean> => {
        const valkey = getValkey();
        if (valkey === undefined)
            throw httpErrors.serviceUnavailable("Vote buffer is unavailable");
        const payloads = await valkey.hvals(
            `${opinionBufferPrefix}${String(opinionId)}`,
        );
        const pending = payloads.flatMap((value) => {
            const vote = parseBufferedVote(String(value));
            return vote?.opinionId === opinionId &&
                vote.vote !== "cancel" &&
                (isSeed || vote.userId !== authorId)
                ? [vote]
                : [];
        });
        if (pending.length === 0) return false;
        const voters = await authoritativeDb
            .select({
                id: userTable.id,
                contributionRevision: userTable.contributionRevision,
            })
            .from(userTable)
            .where(
                and(
                    inArray(userTable.id, [
                        ...new Set(pending.map((vote) => vote.userId)),
                    ]),
                    eq(userTable.isDeleted, false),
                ),
            );
        const activeVoterIds = new Map(
            voters.map((voter) => [voter.id, voter.contributionRevision]),
        );
        const opinions = await authoritativeDb
            .select({
                conversationId: opinionTable.conversationId,
                contentId: opinionTable.currentContentId,
                epoch: conversationTable.voteBufferEpoch,
            })
            .from(opinionTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, opinionTable.conversationId),
            )
            .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .leftJoin(
                opinionModerationTable,
                and(
                    eq(opinionModerationTable.opinionId, opinionTable.id),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .where(
                and(
                    eq(opinionTable.id, opinionId),
                    currentOpinionSourceCondition(),
                    isNull(opinionModerationTable.id),
                ),
            );
        const opinion = opinions.at(0);
        if (opinion === undefined) return false;
        const candidates = pending.filter(
            (vote) =>
                activeVoterIds.get(vote.userId) === vote.contributionRevision &&
                vote.opinionContentId === opinion.contentId &&
                vote.voteBufferEpoch === opinion.epoch,
        );
        if (candidates.length === 0) return false;
        const eligibleParticipantIds =
            await getEligibleParticipantIdsForAnalysis({
                db: authoritativeDb,
                conversationId: opinion.conversationId,
                candidateParticipantIds: candidates.map((vote) => vote.userId),
            });
        return candidates.some(
            (vote) =>
                eligibleParticipantIds === undefined ||
                eligibleParticipantIds.has(vote.userId),
        );
    };

    let blockedWindow:
        | {
              after: [string, string];
              conversationIds: Set<number>;
              offset: number;
              size: number;
          }
        | undefined;

    const flushBatch = async ({
        progress,
        members,
    }: {
        progress: ReturnType<typeof createVoteBufferProgress>;
        members?: string[];
    }): Promise<Map<number, unknown>> => {
        const failures = new Map<number, unknown>();
        const capturedPayloads = new Map<string, string>();
        const batch: BufferedVote[] = [];
        let previous = members ? undefined : blockedWindow;
        let lastEntry: [string, string] | undefined;

        const valkey = getValkey();
        if (valkey !== undefined) {
            progress.enterStage("fetch_votes");
            try {
                let entries: [string, string][];
                if (members) {
                    const payloads = await valkey.hmget(
                        VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                        members,
                    );
                    entries = [];
                    for (const [index, member] of members.entries()) {
                        const payload = payloads[index];
                        if (payload != null)
                            entries.push([member, String(payload)]);
                    }
                } else {
                    blockedWindow = undefined;
                    const read = async (after: string[]) =>
                        z.array(z.tuple([z.string(), z.string()])).parse(
                            await valkey.invokeScript(readVotesScript, {
                                keys: [
                                    VALKEY_QUEUE_KEYS.VOTE_BUFFER_INDEX,
                                    VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                                ],
                                args: [String(valkeyBatchLimit), ...after],
                            }),
                        );
                    entries = await read(
                        previous
                            ? [...previous.after, String(previous.offset)]
                            : [],
                    );
                    if (previous && !entries.length) {
                        previous = undefined;
                        entries = await read([]);
                    }
                    lastEntry = entries.at(-1);
                }
                progress.completeStage();

                if (entries.length > 0) {
                    for (const [member, voteJson] of entries) {
                        capturedPayloads.set(member, voteJson);
                        const parsed = parseBufferedVote(voteJson);
                        if (
                            parsed !== undefined &&
                            member === getBufferedVoteKey(parsed)
                        )
                            batch.push(parsed);
                    }

                    log.info(
                        {
                            event: "vote_buffer",
                            voteCount: entries.length,
                        } satisfies LogContext,
                        "[VoteBuffer] Fetched votes from Valkey",
                    );
                }
            } catch (error: unknown) {
                logApiError({
                    logger: log,
                    level: "error",
                    event: {
                        event: "vote_buffer",
                        voteBufferOperation: "fetch",
                        ...progress.context(),
                    },
                    error,
                });
                if (members) throw error;
            } finally {
                progress.stop();
            }
        }

        if (batch.length === 0) {
            const cleanupValkey = getValkey();
            if (
                cleanupValkey !== undefined &&
                cleanupVotesScript !== undefined &&
                capturedPayloads.size > 0
            ) {
                await cleanupValkey.invokeScript(cleanupVotesScript, {
                    keys: [
                        VALKEY_QUEUE_KEYS.VOTE_BUFFER_INDEX,
                        VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                        opinionBufferPrefix,
                        conversationBufferPrefix,
                    ],
                    args: [...capturedPayloads].flat(),
                });
            }
            return failures;
        }

        const flushStartedAt = performance.now();
        log.info(
            {
                event: "vote_buffer",
                voteCount: batch.length,
            } satisfies LogContext,
            "[VoteBuffer] Flushing votes",
        );

        const batches = partitionVoteBatches(batch);

        log.info(
            {
                event: "vote_buffer",
                voteCount: batch.length,
                transactionCount: batches.length,
            } satisfies LogContext,
            "[VoteBuffer] Processing vote transactions",
        );

        const analysisSchedules: AnalysisSchedule[] = [];

        try {
            for (const [
                batchIndex,
                { conversationId, votes: voteBatch },
            ] of batches.entries()) {
                if (
                    failures.has(conversationId) ||
                    previous?.conversationIds.has(conversationId)
                ) {
                    for (const vote of voteBatch)
                        capturedPayloads.delete(getBufferedVoteKey(vote));
                    continue;
                }
                const transactionStartedAt = performance.now();
                log.info(
                    {
                        event: "vote_buffer",
                        transactionIndex: batchIndex + 1,
                        transactionCount: batches.length,
                        voteCount: voteBatch.length,
                    } satisfies LogContext,
                    "[VoteBuffer] Processing transaction",
                );

                progress.enterStage("begin_transaction");
                // Recheck coalesced payloads before taking any PostgreSQL locks.
                const currentPayloads =
                    valkey === undefined
                        ? []
                        : await valkey.hmget(
                              VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                              voteBatch.map(getBufferedVoteKey),
                          );
                const currentVotes = voteBatch.filter((vote, index) => {
                    const payload = currentPayloads[index];
                    return (
                        payload != null &&
                        String(payload) ===
                            capturedPayloads.get(getBufferedVoteKey(vote))
                    );
                });
                if (currentVotes.length === 0) continue;
                const persistVoteBatch = async (
                    tx: PostgresTransaction,
                ): Promise<
                    | {
                          deliveries: VoteNotificationDelivery[];
                          analysisSchedule: AnalysisSchedule;
                      }
                    | undefined
                > => {
                    // Match account deletion/merge lock order and fence stale actions.
                    const voters = await tx
                        .select({
                            id: userTable.id,
                            contributionRevision:
                                userTable.contributionRevision,
                        })
                        .from(userTable)
                        .where(
                            and(
                                inArray(userTable.id, [
                                    ...new Set(
                                        currentVotes.map((vote) => vote.userId),
                                    ),
                                ]),
                                eq(userTable.isDeleted, false),
                            ),
                        )
                        .orderBy(userTable.id)
                        .for("no key update");
                    const activeVoterIds = new Map(
                        voters.map((voter) => [
                            voter.id,
                            voter.contributionRevision,
                        ]),
                    );
                    progress.enterStage("lock_conversations");
                    const scopes = await tx
                        .select({
                            epoch: conversationTable.voteBufferEpoch,
                            slugId: conversationTable.slugId,
                            drained: conversationTable.voteBufferDrained,
                            isClosed: conversationTable.isClosed,
                            finalized: conversationTable.closedFinalizedAt,
                            contentId: conversationTable.currentContentId,
                        })
                        .from(conversationTable)
                        .where(eq(conversationTable.id, conversationId))
                        .for("no key update");
                    progress.enterStage("recheck_votes");
                    const scope = scopes.at(0);
                    if (
                        scope?.contentId == null ||
                        scope.finalized !== null ||
                        (scope.isClosed && scope.drained)
                    )
                        return undefined;
                    const sources = await tx
                        .select({
                            id: opinionTable.id,
                            contentId: opinionTable.currentContentId,
                            slugId: opinionTable.slugId,
                            // Withdrawals can still target hidden statements; new votes require a current source.
                            acceptsVotes: sql<boolean>`(${and(currentOpinionSourceCondition(), isNull(opinionModerationTable.id))}) IS TRUE`,
                            authorId: opinionTable.authorId,
                            isSeed: opinionTable.isSeed,
                            numAgrees: opinionTable.numAgrees,
                            numDisagrees: opinionTable.numDisagrees,
                            numPasses: opinionTable.numPasses,
                            authorVoteContentId: voteTable.currentContentId,
                            highWaterMark:
                                opinionTable.voteNotificationVoterHighWaterMark,
                        })
                        .from(opinionTable)
                        .leftJoin(
                            voteTable,
                            and(
                                eq(opinionTable.isSeed, false),
                                eq(voteTable.opinionId, opinionTable.id),
                                eq(voteTable.authorId, opinionTable.authorId),
                            ),
                        )
                        .leftJoin(
                            userTable,
                            eq(userTable.id, opinionTable.authorId),
                        )
                        .leftJoin(
                            opinionModerationTable,
                            and(
                                eq(
                                    opinionModerationTable.opinionId,
                                    opinionTable.id,
                                ),
                                isNull(opinionModerationTable.deletedAt),
                            ),
                        )
                        .where(
                            and(
                                inArray(
                                    opinionTable.id,
                                    currentVotes.map((vote) => vote.opinionId),
                                ),
                                eq(opinionTable.conversationId, conversationId),
                            ),
                        )
                        .orderBy(opinionTable.id)
                        .for("no key update", { of: opinionTable });
                    const sourcesById = new Map(
                        sources.map((source) => [source.id, source]),
                    );
                    const candidates = currentVotes.flatMap((vote) => {
                        const source = sourcesById.get(vote.opinionId);
                        if (
                            source !== undefined &&
                            activeVoterIds.get(vote.userId) ===
                                vote.contributionRevision &&
                            vote.voteBufferEpoch === scope.epoch &&
                            (vote.vote === "cancel" ||
                                (source.acceptsVotes &&
                                    source.contentId === vote.opinionContentId))
                        ) {
                            return [{ ...vote, source }];
                        }
                        return [];
                    });
                    if (candidates.length === 0) {
                        progress.enterStage("commit_transaction");
                        return undefined;
                    }
                    type Candidate = (typeof candidates)[number];
                    const counterDeltas = new Map<
                        Candidate["source"],
                        StatementVoteDelta
                    >();

                    progress.enterStage("read_existing_votes");
                    const conditions = candidates.map((vote) =>
                        and(
                            eq(voteTable.authorId, vote.userId),
                            eq(voteTable.opinionId, vote.opinionId),
                        ),
                    );
                    const rows = await tx
                        .select({
                            userId: voteTable.authorId,
                            opinionId: voteTable.opinionId,
                            voteTableId: voteTable.id,
                            existingVote: voteContentTable.vote,
                            bufferEpoch: voteTable.bufferEpoch,
                            bufferSequence: voteTable.bufferSequence,
                        })
                        .from(voteTable)
                        .leftJoin(
                            voteContentTable,
                            eq(voteContentTable.id, voteTable.currentContentId),
                        )
                        .where(or(...conditions));
                    const previousVotes = new Map(
                        rows.map((row) => [getVoteKey(row), row]),
                    );
                    log.info(
                        {
                            event: "vote_buffer",
                            count: previousVotes.size,
                            voteCount: voteBatch.length,
                        } satisfies LogContext,
                        "[VoteBuffer] Checked existing votes",
                    );
                    const newVotes = new Map<string, Candidate>();
                    const voteProcessingData: {
                        vote: Candidate;
                        voteTableId: number;
                        existingVote: VotingOption | null;
                    }[] = [];
                    for (const vote of candidates) {
                        const key = getVoteKey(vote);
                        const previous = previousVotes.get(key);
                        if (!previous) {
                            newVotes.set(key, vote);
                        } else if (
                            previous.bufferEpoch !== scope.epoch ||
                            previous.bufferSequence < vote.bufferSequence
                        ) {
                            voteProcessingData.push({
                                vote,
                                voteTableId: previous.voteTableId,
                                existingVote: previous.existingVote,
                            });
                        }
                    }
                    if (!newVotes.size && !voteProcessingData.length)
                        return undefined;
                    progress.enterStage("persist_votes");
                    log.info(
                        {
                            event: "vote_buffer",
                            newVoteCount: newVotes.size,
                            updatedVoteCount: voteProcessingData.length,
                        } satisfies LogContext,
                        "[VoteBuffer] Vote breakdown",
                    );

                    if (newVotes.size > 0) {
                        const inserted = await tx
                            .insert(voteTable)
                            .values(
                                Array.from(newVotes.values(), (vote) => ({
                                    authorId: vote.userId,
                                    opinionId: vote.opinionId,
                                    currentContentId: null,
                                })),
                            )
                            .returning({
                                voteTableId: voteTable.id,
                                userId: voteTable.authorId,
                                opinionId: voteTable.opinionId,
                            });
                        for (const row of inserted) {
                            const vote = newVotes.get(getVoteKey(row));
                            if (!vote) throw new Error("Missing buffered vote");
                            voteProcessingData.push({
                                vote,
                                voteTableId: row.voteTableId,
                                existingVote: null,
                            });
                        }
                    }

                    const voteContentValues: {
                        voteId: number;
                        opinionContentId: number;
                        vote: VotingOption;
                    }[] = [];
                    for (const data of voteProcessingData) {
                        const delta = calculateCounterDelta({
                            existingVote: data.existingVote,
                            newVote: data.vote.vote,
                        });

                        const { source } = data.vote;
                        const currentDelta = counterDeltas.get(source) ?? {
                            numAgrees: 0,
                            numDisagrees: 0,
                            numPasses: 0,
                            eligibleVoterDelta: 0,
                            addedSeedVoterIds: new Set<string>(),
                        };
                        const voterDelta =
                            delta.numAgrees +
                            delta.numDisagrees +
                            delta.numPasses;
                        if (
                            source.isSeed ||
                            source.authorId !== data.vote.userId
                        ) {
                            currentDelta.eligibleVoterDelta += voterDelta;
                            if (source.isSeed && voterDelta > 0) {
                                currentDelta.addedSeedVoterIds.add(
                                    data.vote.userId,
                                );
                            }
                        }
                        currentDelta.numAgrees += delta.numAgrees;
                        currentDelta.numDisagrees += delta.numDisagrees;
                        currentDelta.numPasses += delta.numPasses;
                        counterDeltas.set(source, currentDelta);
                        if (data.vote.vote !== "cancel") {
                            voteContentValues.push({
                                voteId: data.voteTableId,
                                opinionContentId: data.vote.opinionContentId,
                                vote: data.vote.vote,
                            });
                        }
                    }

                    const contentByVoteId = new Map<number, number>();
                    if (voteContentValues.length > 0) {
                        const contents = await tx
                            .insert(voteContentTable)
                            .values(voteContentValues)
                            .returning({
                                id: voteContentTable.id,
                                voteId: voteContentTable.voteId,
                            });
                        for (const { id, voteId } of contents)
                            contentByVoteId.set(voteId, id);
                        if (contentByVoteId.size !== voteContentValues.length)
                            throw new Error(
                                "Expected one content row per vote",
                            );
                    }

                    const caseStatements: SQL[] = [];
                    const sequenceStatements: SQL[] = [];
                    const voteIds: number[] = [];
                    const cancelledIds: number[] = [];
                    for (const { vote, voteTableId } of voteProcessingData) {
                        voteIds.push(voteTableId);
                        sequenceStatements.push(
                            sql`WHEN ${voteTableId} THEN ${vote.bufferSequence}::bigint`,
                        );
                        if (vote.vote === "cancel") {
                            cancelledIds.push(voteTableId);
                            continue;
                        }
                        const contentId = contentByVoteId.get(voteTableId);
                        if (contentId === undefined)
                            throw new Error("Missing vote content");
                        caseStatements.push(
                            sql`WHEN ${voteTableId} THEN ${contentId}::int`,
                        );
                    }

                    await tx
                        .update(voteTable)
                        .set({
                            currentContentId:
                                caseStatements.length === 0
                                    ? null
                                    : sql`CASE ${voteTable.id} ${sql.join(caseStatements, sql` `)} END`,
                            withdrawnAt:
                                cancelledIds.length === 0
                                    ? null
                                    : sql`CASE WHEN ${inArray(voteTable.id, cancelledIds)} THEN coalesce(${voteTable.withdrawnAt}, clock_timestamp()) END`,
                            bufferEpoch: scope.epoch,
                            bufferSequence: sql`CASE ${voteTable.id} ${sql.join(sequenceStatements, sql` `)} END`,
                        })
                        .where(inArray(voteTable.id, voteIds));

                    const counterUpdates = new Map<
                        string,
                        {
                            ids: number[];
                            delta: VoteOptionCounts;
                            highWaterMark: number;
                        }
                    >();
                    let opinionsUpdated = 0;
                    const milestones: StatementVoteMilestone[] = [];
                    for (const [source, delta] of counterDeltas) {
                        if (
                            delta.numAgrees === 0 &&
                            delta.numDisagrees === 0 &&
                            delta.numPasses === 0 &&
                            delta.eligibleVoterDelta === 0
                        ) {
                            continue; // No change
                        }

                        const { highWaterMark, milestone } =
                            getVoteNotificationProgress({
                                source,
                                eligibleVoterDelta: delta.eligibleVoterDelta,
                            });
                        if (
                            milestone !== undefined &&
                            source.contentId !== null
                        ) {
                            const target = {
                                opinionId: source.id,
                                opinionSlugId: source.slugId,
                                contentId: source.contentId,
                                numVotes: milestone,
                            };
                            if (source.isSeed) {
                                milestones.push({
                                    ...target,
                                    isSeed: true,
                                    addedVoterIds: delta.addedSeedVoterIds,
                                });
                            } else if (source.authorId !== null) {
                                milestones.push({
                                    ...target,
                                    isSeed: false,
                                    authorId: source.authorId,
                                });
                            }
                        }
                        const key = [
                            delta.numAgrees,
                            delta.numDisagrees,
                            delta.numPasses,
                            highWaterMark,
                        ].join(":");
                        const group = counterUpdates.get(key);
                        if (group) group.ids.push(source.id);
                        else
                            counterUpdates.set(key, {
                                ids: [source.id],
                                delta,
                                highWaterMark,
                            });
                    }

                    for (const {
                        ids,
                        delta,
                        highWaterMark,
                    } of counterUpdates.values()) {
                        const updated = await tx
                            .update(opinionTable)
                            .set({
                                numAgrees: sql`${opinionTable.numAgrees} + ${delta.numAgrees}`,
                                numDisagrees: sql`${opinionTable.numDisagrees} + ${delta.numDisagrees}`,
                                numPasses: sql`${opinionTable.numPasses} + ${delta.numPasses}`,
                                voteNotificationVoterHighWaterMark:
                                    highWaterMark,
                            })
                            .where(inArray(opinionTable.id, ids));
                        if (updated.count !== ids.length)
                            throw new Error(
                                "Incomplete statement counter update",
                            );
                        opinionsUpdated += updated.count;
                    }

                    log.info(
                        {
                            event: "vote_buffer",
                            opinionCount: opinionsUpdated,
                            count: counterDeltas.size,
                        } satisfies LogContext,
                        "[VoteBuffer] Updated opinion counters",
                    );

                    await tx
                        .update(conversationTable)
                        .set({ lastReactedAt: nowZeroMs() })
                        .where(eq(conversationTable.id, conversationId));

                    log.info(
                        {
                            event: "vote_buffer",
                            conversationId,
                        } satisfies LogContext,
                        "[VoteBuffer] Updated conversation activity",
                    );

                    log.info(
                        {
                            event: "vote_buffer",
                            conversationId,
                        } satisfies LogContext,
                        "[VoteBuffer] Scheduling analysis",
                    );
                    const analysisSchedule = await scheduleAnalysisUpdate({
                        db: tx,
                        conversationId,
                        log,
                        change:
                            voteProcessingData.length === newVotes.size &&
                            cancelledIds.length === 0
                                ? "append"
                                : "invalidate",
                    });
                    log.info(
                        {
                            event: "vote_buffer",
                            conversationId,
                            conversationSlugId:
                                analysisSchedule.conversationSlugId,
                            dataGeneration: analysisSchedule.dataGeneration,
                            specCount: analysisSchedule.scheduledSpecCount,
                        } satisfies LogContext,
                        "[VoteBuffer] Scheduled analysis",
                    );
                    await queueOpinionVoteCountsUpdatedEvent({
                        db: tx,
                        conversationSlugId: analysisSchedule.conversationSlugId,
                        opinionIds: Array.from(
                            counterDeltas.keys(),
                            (source) => source.id,
                        ),
                    });
                    if (milestones.length > 0) progress.enterStage("notify");
                    const deliveries =
                        await createStatementVoteMilestoneNotifications({
                            db: tx,
                            conversationId,
                            conversationSlugId: scope.slugId,
                            milestones,
                        });
                    progress.enterStage("commit_transaction");
                    return { deliveries, analysisSchedule };
                };
                let committed;
                try {
                    committed = await getPrimaryDatabase(db).transaction(
                        async (tx) => {
                            try {
                                return await persistVoteBatch(tx);
                            } catch (error) {
                                // Capture the failed operation before the driver starts
                                // rollback, which is a separate asynchronous wait.
                                logApiError({
                                    logger: log,
                                    level: "error",
                                    event: {
                                        event: "vote_buffer",
                                        voteBufferOperation: "flush",
                                        ...progress.context(),
                                    },
                                    error,
                                });
                                progress.stop();
                                progress.enterStage("rollback_transaction");
                                throw error;
                            }
                        },
                    );
                } catch (error) {
                    for (const vote of voteBatch)
                        capturedPayloads.delete(getBufferedVoteKey(vote));
                    progress.stop();
                    failures.set(conversationId, error);
                    continue;
                }
                progress.completeStage();
                if (!committed) continue;
                analysisSchedules.push(committed.analysisSchedule);
                for (const { userId, notification } of committed.deliveries) {
                    try {
                        realtimeSSEManager?.broadcastToUser(
                            userId,
                            notification,
                        );
                    } catch (error) {
                        // The inbox row is committed; a live connection failure must not stop the drain.
                        logApiError({
                            logger: log,
                            level: "error",
                            event: {
                                event: "vote_buffer",
                                voteBufferOperation: "notify",
                            },
                            error,
                        });
                    }
                }

                log.info(
                    {
                        event: "vote_buffer",
                        transactionIndex: batchIndex + 1,
                        transactionCount: batches.length,
                        durationMs: performance.now() - transactionStartedAt,
                    } satisfies LogContext,
                    "[VoteBuffer] Transaction completed",
                );
            }

            if (
                valkey &&
                lastEntry &&
                batch.length === valkeyBatchLimit &&
                capturedPayloads.size === 0
            ) {
                const size =
                    previous?.size ??
                    (await valkey.zcard(VALKEY_QUEUE_KEYS.VOTE_BUFFER_INDEX));
                const offset = (previous?.offset ?? 0) + batch.length;
                if (offset < size) {
                    const conversationIds =
                        previous?.conversationIds ?? new Set<number>();
                    for (const id of failures.keys()) conversationIds.add(id);
                    blockedWindow = {
                        after: lastEntry,
                        conversationIds,
                        offset,
                        size,
                    };
                }
            }
            if (failures.size === 0 && capturedPayloads.size > 0)
                log.info(
                    {
                        event: "vote_buffer",
                        voteCount: batch.length,
                        transactionCount: batches.length,
                        durationMs: performance.now() - flushStartedAt,
                    } satisfies LogContext,
                    "[VoteBuffer] Successfully flushed votes",
                );

            for (const schedule of analysisSchedules) {
                const valkey = getValkey();
                log.info(
                    {
                        event: "math_queue",
                        conversationId: schedule.conversationId,
                        conversationSlugId: schedule.conversationSlugId,
                        valkeyAvailable: valkey !== undefined,
                    } satisfies LogContext,
                    "[VoteBuffer] Queueing scheduled math work",
                );
                enqueueConversationForMathWork({
                    valkey,
                    schedule,
                    log,
                });
            }

            const cleanupValkey = getValkey();
            if (
                cleanupValkey !== undefined &&
                cleanupVotesScript !== undefined &&
                capturedPayloads.size > 0
            ) {
                progress.enterStage("cleanup");
                try {
                    const deletedCount = z.number().parse(
                        await cleanupValkey.invokeScript(cleanupVotesScript, {
                            keys: [
                                VALKEY_QUEUE_KEYS.VOTE_BUFFER_INDEX,
                                VALKEY_QUEUE_KEYS.VOTE_BUFFER_DATA,
                                opinionBufferPrefix,
                                conversationBufferPrefix,
                            ],
                            args: [...capturedPayloads].flat(),
                        }),
                    );
                    progress.completeStage();

                    log.info(
                        {
                            event: "vote_buffer",
                            count: deletedCount,
                            voteCount: capturedPayloads.size,
                        } satisfies LogContext,
                        "[VoteBuffer] Cleaned up Valkey entries",
                    );
                } catch (error: unknown) {
                    logApiError({
                        logger: log,
                        level: "error",
                        event: {
                            event: "vote_buffer",
                            voteBufferOperation: "cleanup",
                            ...progress.context(),
                        },
                        error,
                    });
                } finally {
                    progress.stop();
                }
            }
            return failures;
        } catch (error: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: {
                    event: "vote_buffer",
                    voteBufferOperation: "flush",
                    ...progress.context(),
                },
                error,
            });
            // Shared entries remain available for retry; persistence is replay-safe
            // even if an instance loses the commit response or cache cleanup fails.
            throw error;
        }
    };

    const scanSource = async ({
        valkey,
        key,
    }: {
        valkey: Valkey;
        key: string;
    }) => {
        const progress = createVoteBufferProgress({ log, stallWarningMs });
        try {
            let cursor = "0";
            do {
                const [next, fields] = await valkey.hscan(key, cursor, {
                    count: valkeyBatchLimit,
                });
                cursor = next;
                const keys = fields.filter((_, i) => i % 2 === 0).map(String);
                for (let i = 0; i < keys.length; i += valkeyBatchLimit) {
                    const failures = await flushBatch({
                        progress,
                        members: keys.slice(i, i + valkeyBatchLimit),
                    });
                    if (failures.size > 0)
                        throw new AggregateError(
                            failures.values(),
                            "Vote persistence failed",
                        );
                }
            } while (cursor !== "0");
        } finally {
            progress.stop();
        }
    };

    const flushSource = async (conversationId: number): Promise<void> => {
        const valkey = getValkey();
        if (!valkey) return;
        const key = `${conversationBufferPrefix}${String(conversationId)}`;
        try {
            await scanSource({ valkey, key });
            if ((await valkey.hlen(key)) === 0) return;
        } catch (error) {
            logApiError({
                logger: log,
                level: "warn",
                event: { event: "vote_buffer", voteBufferOperation: "flush" },
                error,
            });
        }
        await scanSource({ valkey, key });
    };

    const flush = (sourceConversationId?: number): Promise<void> => {
        if (sourceConversationId !== undefined)
            return flushSource(sourceConversationId);
        if (flushInProgress !== undefined) return flushInProgress;
        const run = async (): Promise<void> => {
            const progress = createVoteBufferProgress({
                log,
                stallWarningMs,
            });
            try {
                const failures = await flushBatch({ progress });
                await completeClosingDrains(failures);
                if (failures.size > 0)
                    throw new AggregateError(
                        failures.values(),
                        "Vote persistence failed",
                    );
            } finally {
                progress.stop();
                flushInProgress = undefined;
            }
        };
        flushInProgress = run();
        return flushInProgress;
    };

    /**
     * Graceful shutdown: flush pending votes before exiting
     */
    const shutdown = async (): Promise<void> => {
        isShuttingDown = true;

        log.info("[VoteBuffer] Shutting down, flushing pending votes...");

        clearInterval(flushInterval);

        try {
            if (flushInProgress !== undefined) await flushInProgress;
            await flush();
        } finally {
            addVoteScript?.release();
            addVoteScript = undefined;
            cleanupVotesScript?.release();
            cleanupVotesScript = undefined;
            readVotesScript.release();
        }

        log.info("[VoteBuffer] Shutdown complete");
    };

    // Start automatic flush interval
    const scheduledFlush = async (): Promise<void> => {
        // Joining a stuck promise on every tick would accumulate waiters forever.
        if (flushInProgress !== undefined) return;
        try {
            await flush();
        } catch (error: unknown) {
            logApiError({
                logger: log,
                level: "error",
                event: { event: "vote_buffer", voteBufferOperation: "flush" },
                error,
            });
        }
    };
    const flushInterval: NodeJS.Timeout = setInterval(() => {
        void scheduledFlush();
    }, flushIntervalMs);

    // Prevent interval from keeping process alive (Node.js specific)
    flushInterval.unref();

    // Return immutable API (Zustand-style closure pattern)
    return {
        add,
        hasBlockingVotes,
        flush,
        shutdown,
    };
}
