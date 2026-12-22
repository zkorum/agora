import { and, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    gatheringToPolisGenerationTable as jobs,
    gatheringToPolisGenerationBatchTable as batches,
} from "@/shared-backend/schema.js";
import { z } from "zod";
import { gatheringToPolisGenerationProviders } from "@/shared/gatheringToPolisGeneration.js";
import { ZodSupportedSpokenLanguageCodes } from "@/shared/languages.js";
import { TURNSTILE_CHALLENGE_REQUIRED } from "@/shared/types/turnstile.js";
import { releaseAiHold } from "./aiBudget.js";
import { rateLimitError } from "./rateLimitError.js";

const generationColumns = {
    id: jobs.id,
    status: jobs.status,
    stateVersion: jobs.stateVersion,
    failure: jobs.failure,
    omittedCandidates: jobs.omittedCandidates,
};
export type GenerationRow = Pick<
    typeof jobs.$inferSelect,
    keyof typeof generationColumns
>;
// A shared draft reports the failure to everyone, but only the requester
// should see a personal allowance reason or be directed to their Settings.
export function generationColumnsFor(userId: string) {
    return {
        ...generationColumns,
        failure: sql<GenerationRow["failure"]>`case
            when ${eq(jobs.failure, "allowance_exceeded")}
                and ${jobs.requestedBy} is distinct from ${userId}
            then null else ${jobs.failure} end`,
    };
}
export const generationSummary = (row: GenerationRow) => ({
    ...row,
    failure: row.failure ?? undefined,
});
export const activeGeneration = (draftId: string) =>
    and(eq(jobs.draftId, draftId), isNull(jobs.deletedAt));
export const nextGenerationVersion = sql<number>`${jobs.stateVersion} + 1`;
export const generationLimits = {
    calls: 256,
    attempts: 8,
} as const;
// Legacy workers capped messages at 96,000 bytes and output at 4,096 tokens.
// Preserve that diagnostic for jobs with no recorded byte counter.
export const previouslyReservedTokens = sql<number>`coalesce(${jobs.reservedTokens}, ${jobs.calls} * 102400)`;
export const withinGenerationLifetime = gte(
    jobs.createdAt,
    sql`clock_timestamp() - interval '24 hours'`,
);
// The linked review offers a retry only while the same conditional update
// could requeue this job. The write still rechecks the draft and source.
export const retryableGeneration =
    and(
        eq(jobs.status, "failed"),
        isNotNull(jobs.context),
        lt(jobs.calls, generationLimits.calls),
        lt(jobs.attempts, generationLimits.attempts),
        withinGenerationLifetime,
    ) ?? sql`false`;
export const generationContext = z.strictObject({
    protocol: z.literal(1),
    provider: z.enum(gatheringToPolisGenerationProviders),
    model: z.string().min(1),
    checkModel: z.string().min(1),
    sourceTitle: z.string(),
    sourceBody: z.string().nullable(),
    mappingTitle: z.string().optional(),
    mappingBody: z.string().optional(),
    language: ZodSupportedSpokenLanguageCodes.optional(),
});
export type GatheringToPolisGenerationConfig = Pick<
    z.infer<typeof generationContext>,
    "provider" | "model" | "checkModel"
>;

export async function clearGenerationEvidence(
    tx: PostgresTransaction,
    id: string,
) {
    await tx
        .update(batches)
        .set({ findings: null, deletedAt: sql`now()` })
        .where(and(eq(batches.generationId, id), isNull(batches.deletedAt)));
}

export async function retireGatheringToPolisGeneration(
    tx: PostgresTransaction,
    draftId: string,
) {
    const retired = (
        await tx
            .update(jobs)
            .set({
                deletedAt: sql`now()`,
                context: null,
                leaseToken: null,
                status: "failed",
                stateVersion: nextGenerationVersion,
            })
            .where(activeGeneration(draftId))
            .returning({ id: jobs.id })
    ).at(0);
    if (retired) {
        await releaseAiHold({ tx, ids: [retired.id] });
        await clearGenerationEvidence(tx, retired.id);
    }
}

function requireGenerationVerification(verified: boolean) {
    if (!verified)
        throw httpErrors.createError(
            TURNSTILE_CHALLENGE_REQUIRED,
            "Mapping generation verification required",
        );
}

export async function enqueueGatheringToPolisGeneration({
    tx,
    generationVerified,
    draftId,
    projectId,
    userId,
    sourceId,
    context,
}: {
    tx: PostgresTransaction;
    generationVerified: boolean;
    draftId: string;
    projectId: number;
    userId: string;
    sourceId: number;
    context: z.infer<typeof generationContext>;
}) {
    const perMinuteLimit = 5;
    const recent = gte(jobs.createdAt, sql`now() - interval '1 minute'`);
    const blocked = (
        await tx
            .select({
                retryAfterSeconds: sql<number>`floor(extract(epoch from
                ${jobs.createdAt} + interval '1 minute' - statement_timestamp())) + 1`.mapWith(
                    Number,
                ),
            })
            .from(jobs)
            .where(and(eq(jobs.requestedBy, userId), recent))
            .orderBy(desc(jobs.createdAt))
            .offset(perMinuteLimit - 1)
            .limit(1)
    ).at(0);
    if (blocked)
        throw rateLimitError({
            retryAfterSeconds: blocked.retryAfterSeconds,
            message: "Mapping generation rate limit exceeded",
        });
    requireGenerationVerification(generationVerified);
    const job = (
        await tx
            .insert(jobs)
            .values({
                draftId,
                projectId,
                requestedBy: userId,
                sourceId,
                context,
                provider: context.provider,
                reservedTokens: 0,
            })
            .returning(generationColumns)
    ).at(0);
    if (!job) throw new Error("Missing queued generation");
    return job;
}

export async function retryFailedGatheringToPolisGeneration({
    tx,
    userId,
    generationVerified,
    draftId,
    generationId,
}: {
    tx: PostgresTransaction;
    generationVerified: boolean;
    draftId: string;
    generationId: string;
    userId: string;
}) {
    const job = (
        await tx
            .update(jobs)
            .set({
                status: "queued",
                requestedBy: userId,
                failure: null,
                availableAt: sql`now()`,
                stateVersion: nextGenerationVersion,
            })
            .where(
                and(
                    activeGeneration(draftId),
                    eq(jobs.id, generationId),
                    retryableGeneration,
                ),
            )
            .returning(generationColumns)
    ).at(0);
    if (job) {
        // A 428 rolls the conditional update back. Joining an existing job
        // below must not consume a challenge or restart the worker.
        requireGenerationVerification(generationVerified);
        return generationSummary(job);
    }
    // A concurrent retry (or one whose reply was lost) may already have queued
    // this generation. The caller holds the draft lock and checked its revision.
    const existing = (
        await tx
            .select(generationColumns)
            .from(jobs)
            .where(and(activeGeneration(draftId), eq(jobs.id, generationId)))
    ).at(0);
    if (existing?.status === "queued" || existing?.status === "running")
        return generationSummary(existing);
    throw httpErrors.conflict("Generation cannot be retried");
}
