import { randomUUID } from "node:crypto";
import {
    and,
    asc,
    eq,
    gt,
    inArray,
    isNull,
    isNotNull,
    lt,
    lte,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import {
    isAiLimit,
    releaseAiHold,
    reserveAi,
    type AiDispatch,
} from "../service/aiBudget.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    gatheringToPolisGenerationTable as jobs,
    gatheringToPolisGenerationBatchTable as batches,
} from "@/shared-backend/schema.js";
import {
    clearGenerationEvidence,
    generationLimits,
    previouslyReservedTokens,
    nextGenerationVersion,
    withinGenerationLifetime,
} from "../service/gatheringToPolisGeneration.js";
import {
    GenerationError,
    batchCheckpoint,
    type BatchCheckpoint,
} from "./protocol.js";

const databaseNow = sql`clock_timestamp()`;
const leaseExpiry = sql`clock_timestamp() + interval '120 seconds'`;
// Stable cutoffs can be index scan keys; lease writes use the live database clock.
const scanTime = sql`statement_timestamp()`;
const cleanupBatchSize = 100;
// Compare database timestamps inside the transition so clock skew between workers doesn't affect timings.
const generationTotals = {
    attemptCount: jobs.attempts,
    calls: jobs.calls,
    reservedTokens: jobs.reservedTokens,
    ageMs: sql<number>`greatest(0, extract(epoch from (${databaseNow} - ${jobs.createdAt})) * 1000)`.mapWith(
        Number,
    ),
};

/** Bound retention even if the provider that owns an abandoned job is offline. */
export async function expireGenerationWork(db: PostgresJsDatabase) {
    return await db.transaction(async (tx) => {
        const expired = await tx
            .select({ id: jobs.id, status: jobs.status })
            .from(jobs)
            .where(
                and(
                    isNotNull(jobs.context),
                    isNull(jobs.deletedAt),
                    lt(jobs.createdAt, sql`${scanTime} - interval '24 hours'`),
                    or(
                        inArray(jobs.status, ["failed", "queued"]),
                        and(
                            eq(jobs.status, "running"),
                            lte(jobs.availableAt, scanTime),
                        ),
                    ),
                ),
            )
            .orderBy(jobs.createdAt, jobs.id)
            .limit(cleanupBatchSize)
            .for("update", { skipLocked: true });
        if (!expired.length) return { more: false, abandonedCount: 0 };
        const ids = expired.map((row) => row.id);
        await releaseAiHold({ tx, ids });
        const failed = expired
            .filter((row) => row.status === "failed")
            .map((row) => row.id);
        const abandoned = expired
            .filter((row) => row.status !== "failed")
            .map((row) => row.id);
        if (failed.length)
            await tx
                .update(jobs)
                .set({ context: null })
                .where(inArray(jobs.id, failed));
        if (abandoned.length)
            await tx
                .update(jobs)
                .set({
                    context: null,
                    status: "failed",
                    failure: "budget_exhausted",
                    leaseToken: null,
                    stateVersion: nextGenerationVersion,
                })
                .where(inArray(jobs.id, abandoned));
        await tx
            .update(batches)
            .set({ findings: null, deletedAt: databaseNow })
            .where(
                and(
                    inArray(batches.generationId, ids),
                    isNull(batches.deletedAt),
                ),
            );
        return {
            more: expired.length === cleanupBatchSize,
            abandonedCount: abandoned.length,
        };
    });
}

/** All writes by an attempt, including failures, require its unexpired token. */
export async function claimGeneration({
    db,
    providerKind,
}: {
    db: PostgresJsDatabase;
    providerKind: typeof jobs.$inferSelect.provider;
}) {
    const token = randomUUID();
    const next = db.$with("next_generation").as(
        db
            .select({
                id: jobs.id,
                reclaimed: eq(jobs.status, "running")
                    .mapWith(Boolean)
                    .as("reclaimed"),
                queueWaitMs:
                    sql<number>`extract(epoch from (${scanTime} - ${jobs.availableAt})) * 1000`
                        .mapWith(Number)
                        .as("queue_wait_ms"),
            })
            .from(jobs)
            .where(
                and(
                    eq(jobs.provider, providerKind),
                    isNull(jobs.deletedAt),
                    // Keep fixed states visible to PostgreSQL's generic
                    // prepared plan so it can use the partial claim index.
                    inArray(jobs.status, ["queued", "running"]).inlineParams(),
                    lte(jobs.availableAt, scanTime),
                ),
            )
            .orderBy(asc(jobs.availableAt), asc(jobs.id))
            .limit(1)
            .for("update", { skipLocked: true }),
    );
    const claimed = await db
        .with(next)
        .update(jobs)
        .set({
            status: "running",
            attempts: sql`${jobs.attempts}+1`,
            leaseToken: token,
            availableAt: leaseExpiry,
            stateVersion: nextGenerationVersion,
        })
        .from(next)
        .where(eq(jobs.id, next.id))
        .returning({
            id: jobs.id,
            draftId: jobs.draftId,
            projectId: jobs.projectId,
            sourceId: jobs.sourceId,
            requestedBy: jobs.requestedBy,
            attempts: jobs.attempts,
            calls: jobs.calls,
            reservedTokens: previouslyReservedTokens.mapWith(Number),
            reclaimed: next.reclaimed,
            queueWaitMs: next.queueWaitMs,
        });
    const job = claimed.at(0);
    if (!job) return;
    const owns = and(
        eq(jobs.id, job.id),
        isNull(jobs.deletedAt),
        eq(jobs.leaseToken, token),
        gt(jobs.availableAt, databaseNow),
    );
    // At READ COMMITTED an UPDATE can wait on a row lock without refreshing
    // its view of other tables. Acquire the lock first so the guarded write
    // checks the live lease and any source permissions in a fresh statement.
    async function lockAttempt(tx: PostgresTransaction) {
        await tx
            .select({ id: jobs.id })
            .from(jobs)
            .where(owns)
            .for("no key update");
    }

    return {
        job,
        owns,
        async reserve({
            tokens,
            sourceAvailable,
            dispatch,
        }: {
            tokens: number;
            sourceAvailable: SQL;
            dispatch: AiDispatch;
        }) {
            const hasBudget = and(
                lt(jobs.calls, generationLimits.calls),
                withinGenerationLifetime,
            );
            return await db.transaction(
                async (tx) => {
                    await lockAttempt(tx);
                    const debit = await reserveAi({ tx, dispatch });
                    const rows = await tx
                        .update(jobs)
                        .set({
                            calls: sql`${jobs.calls}+1`,
                            reservedTokens: sql`${previouslyReservedTokens} + ${tokens}`,
                            availableAt: leaseExpiry,
                        })
                        .where(and(owns, hasBudget, sourceAvailable))
                        .returning({ id: jobs.id });
                    if (rows.length) return debit;
                    // Only diagnose rejected reservations. On success authorization,
                    // exact-version eligibility and charging share one statement snapshot.
                    const matching = await tx
                        .select({ hasBudget: sql<boolean>`${hasBudget}` })
                        .from(jobs)
                        .where(owns);
                    const held = matching.at(0);
                    if (!held) throw new GenerationError("lease_lost");
                    throw new GenerationError(
                        held.hasBudget ? "needs_refresh" : "limit",
                    );
                },
                { isolationLevel: "read committed" },
            );
        },
        async loadCheckpoints() {
            const saved = new Map<string, BatchCheckpoint>();
            if (job.attempts === 1) return saved;
            const rows = await db
                .select({ key: batches.batchKey, value: batches.findings })
                .from(batches)
                .innerJoin(jobs, eq(jobs.id, batches.generationId))
                .where(and(owns, isNull(batches.deletedAt)));
            for (const row of rows)
                saved.set(row.key, batchCheckpoint.parse(row.value));
            return saved;
        },
        checkpoint: async (key: string, value: BatchCheckpoint) => {
            await db.transaction(async (tx) => {
                await lockAttempt(tx);
                const held = await tx
                    .update(jobs)
                    .set({ availableAt: leaseExpiry })
                    .where(owns)
                    .returning({ id: jobs.id });
                if (!held.length) throw new GenerationError("lease_lost");
                await tx
                    .insert(batches)
                    .values({
                        generationId: job.id,
                        batchKey: key,
                        findings: value,
                    })
                    .onConflictDoUpdate({
                        target: [batches.generationId, batches.batchKey],
                        set: { findings: value, deletedAt: null },
                    });
            });
        },
        async complete({
            tx,
            omittedCandidates,
            sourceAvailable,
        }: {
            tx: PostgresTransaction;
            omittedCandidates: number;
            sourceAvailable: SQL;
        }) {
            await lockAttempt(tx);
            const rows = await tx
                .update(jobs)
                .set({
                    status: "ready",
                    leaseToken: null,
                    context: null,
                    stateVersion: nextGenerationVersion,
                    omittedCandidates,
                })
                .where(and(owns, sourceAvailable))
                .returning(generationTotals);
            // A replaced or expired lease cannot persist this failure either.
            const totals = rows.at(0);
            if (!totals) throw new GenerationError("needs_refresh");
            await releaseAiHold({ tx, ids: [job.id] });
            await clearGenerationEvidence(tx, job.id);
            return { outcome: "ready" as const, ...totals };
        },
        async fail(error: unknown) {
            const reason = isAiLimit(error)
                ? error.reason
                : error instanceof GenerationError
                  ? error.reason
                  : error instanceof z.ZodError || error instanceof SyntaxError
                    ? "invalid"
                    : "transient";
            if (reason === "lease_lost") return;
            const failure = {
                transient: "provider_unavailable",
                invalid: "invalid_output",
                too_large: "input_too_large",
                limit: "budget_exhausted",
                budget_exhausted: "budget_exhausted",
                platform_limit: "platform_limit",
                allowance_exceeded: "allowance_exceeded",
                configuration: "provider_configuration",
                needs_refresh: "selection_unavailable",
            } as const;
            const retry = reason === "transient" && job.attempts < 3;
            const seconds = 2 ** Math.min(job.attempts, 5) + Math.random();
            const outcome = retry
                ? "retry"
                : reason === "needs_refresh"
                  ? "needs_refresh"
                  : "failed";
            return await db.transaction(async (tx) => {
                await lockAttempt(tx);
                const updated = await tx
                    .update(jobs)
                    .set({
                        status: outcome === "retry" ? "queued" : outcome,
                        leaseToken: null,
                        failure: retry ? null : failure[reason],
                        stateVersion: nextGenerationVersion,
                        availableAt: sql`clock_timestamp() + ${seconds} * interval '1 second'`,
                        context:
                            reason === "needs_refresh" ||
                            reason === "limit" ||
                            reason === "budget_exhausted"
                                ? null
                                : undefined,
                    })
                    .where(owns)
                    .returning(generationTotals);
                const totals = updated.at(0);
                if (!totals) return;
                if (!retry) {
                    await releaseAiHold({ tx, ids: [job.id] });
                    await clearGenerationEvidence(tx, job.id);
                }
                return { outcome, reason: failure[reason], ...totals } as const;
            });
        },
    };
}
export type GenerationLease = NonNullable<
    Awaited<ReturnType<typeof claimGeneration>>
>;
