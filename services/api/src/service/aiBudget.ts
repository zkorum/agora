import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";
import {
    type BedrockRuntimeClient,
    BedrockRuntimeServiceException,
    type ConverseCommand,
    type ConverseCommandOutput,
    type TokenUsage,
} from "@aws-sdk/client-bedrock-runtime";
import {
    and,
    eq,
    gt,
    gte,
    inArray,
    isNull,
    lte,
    ne,
    or,
    sql,
    type SQL,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    aiBudgetPolicyTable as policies,
    aiUsageTable as usage,
} from "@/shared-backend/schema.js";
import { usageMicros, type AiPrice } from "./aiPricing.js";

type Provider = typeof policies.$inferSelect.provider;
type Stage = Exclude<typeof usage.$inferSelect.stage, "hold">;
export type AiLimit =
    | "allowance_exceeded"
    | "platform_limit"
    | "budget_exhausted";
export function aiLimit(reason: AiLimit) {
    return Object.assign(new Error(reason), { reason });
}
export function isAiLimit(error: unknown): error is ReturnType<typeof aiLimit> {
    return (
        error instanceof Error &&
        "reason" in error &&
        (error.reason === "allowance_exceeded" ||
            error.reason === "platform_limit" ||
            error.reason === "budget_exhausted")
    );
}

// No implicit paid budget. Seed only the isolated simulator's policy.
export const simulatedAiPolicy = {
    provider: "simulated",
    userMicros: 5_000_000,
    operationMicros: 2_000_000,
    platformMicros: 500_000_000,
} satisfies typeof policies.$inferInsert;
const now = sql`clock_timestamp()`;
const rollingStart = sql`statement_timestamp() - interval '720 hours'`;
const monthStart = sql`date_trunc('month', statement_timestamp(), 'UTC')`;
const active = or(
    isNull(usage.expiresAt),
    gt(usage.expiresAt, sql`statement_timestamp()`),
);

export async function readAiUsage({
    database,
    userId,
    provider,
}: {
    database: PostgresJsDatabase;
    userId: string;
    provider: Provider;
}) {
    const db = getPrimaryDatabase(database);
    const policy = (
        await db.select().from(policies).where(eq(policies.provider, provider))
    ).at(0);
    const limit =
        policy?.userMicros ??
        (provider === "simulated" ? simulatedAiPolicy.userMicros : undefined);
    if (!limit) return;
    // Count newest debits first. After an allowance reduction, one or more
    // early debits may expire before any allowance actually returns.
    const debits = db
        .select({
            at: usage.createdAt,
            running:
                sql<number>`sum(${usage.amountMicros}) over (order by ${usage.createdAt} desc)`.as(
                    "running",
                ),
        })
        .from(usage)
        .where(
            and(
                eq(usage.provider, provider),
                eq(usage.userId, userId),
                gte(usage.createdAt, rollingStart),
                ne(usage.stage, "hold"),
                gt(usage.amountMicros, 0),
            ),
        )
        .as("debits");
    const [row] = await db
        .select({
            used: sql<number>`coalesce(max(${debits.running}), 0)`.mapWith(
                Number,
            ),
            next: sql<string | null>`coalesce(
            max(${debits.at}) filter (where ${gte(debits.running, limit)}),
            min(${debits.at})
        ) + interval '720 hours'`,
        })
        .from(debits);
    return {
        usedPercent: Math.min(100, Math.floor((row.used * 100) / limit)),
        nextReleaseAt: row.next ? new Date(row.next).toISOString() : undefined,
    };
}

export async function releaseAiHold({
    tx,
    ids,
}: {
    tx: PostgresTransaction;
    ids: string[];
}) {
    if (!ids.length) return;
    await tx
        .update(usage)
        .set({ amountMicros: 0, settledAt: now })
        .where(
            and(
                inArray(usage.id, ids),
                eq(usage.stage, "hold"),
                isNull(usage.settledAt),
            ),
        );
}

export interface AiDispatch {
    operationId: string;
    userId: string;
    provider: Provider;
    model: string;
    region: string;
    stage: Stage;
    reserveMicros: number;
    futureMicros: number;
}

// Called inside the same primary transaction as the generation lease check.
// No network calls while holding the policy lock. The next READ COMMITTED
// statement sees reservations made by other API instances and workers.
export async function reserveAi({
    tx,
    dispatch,
}: {
    tx: PostgresTransaction;
    dispatch: AiDispatch;
}) {
    const {
        userId,
        provider,
        operationId,
        stage,
        model,
        region,
        reserveMicros,
        futureMicros,
    } = dispatch;
    if (provider === "simulated")
        await tx
            .insert(policies)
            .values(simulatedAiPolicy)
            .onConflictDoNothing();
    const policy = (
        await tx
            .select()
            .from(policies)
            .where(eq(policies.provider, provider))
            .for("update")
    ).at(0);
    if (!policy) throw aiLimit("platform_limit");
    const hold = (
        await tx
            .select({
                userId: usage.userId,
                provider: usage.provider,
                amountMicros: usage.amountMicros,
            })
            .from(usage)
            .where(
                and(
                    eq(usage.id, operationId),
                    eq(usage.stage, "hold"),
                    isNull(usage.settledAt),
                    active,
                ),
            )
            .for("update")
    ).at(0);
    if (hold && (hold.userId !== userId || hold.provider !== provider))
        throw aiLimit("platform_limit");
    // Recheck live limits even when the turn fits in the hold: an operator
    // may have lowered them since admission. Exclude only this operation's
    // hold, which this transaction replaces. FILTER shares one snapshot.
    const operation = eq(usage.operationId, operationId);
    const personal = and(
        eq(usage.userId, userId),
        gte(usage.createdAt, rollingStart),
    );
    // An outstanding commitment survives the UTC month boundary.
    const platform = or(
        gte(usage.createdAt, monthStart),
        eq(usage.stage, "hold"),
    );
    const total = (predicate: SQL | undefined) =>
        sql<number>`coalesce(sum(${usage.amountMicros}) filter (where ${predicate}), 0)`.mapWith(
            Number,
        );
    const [totals] = await tx
        .select({
            operation: total(operation),
            personal: total(personal),
            platform: total(platform),
        })
        .from(usage)
        .where(
            and(
                eq(usage.provider, provider),
                ne(usage.id, operationId),
                gt(usage.amountMicros, 0),
                active,
                or(
                    operation,
                    personal,
                    // Holds live at most 24 hours. Older rows for other
                    // accounts cannot contribute to this month's total.
                    gte(
                        usage.createdAt,
                        sql`${monthStart} - interval '24 hours'`,
                    ),
                ),
            ),
        );
    const needed = reserveMicros + futureMicros;
    const operationRoom = policy.operationMicros - totals.operation;
    const available = policy.userMicros - totals.personal;
    const capacity = policy.platformMicros - totals.platform;
    if (needed > operationRoom) throw aiLimit("budget_exhausted");
    if (needed > available) throw aiLimit("allowance_exceeded");
    if (needed > capacity) throw aiLimit("platform_limit");
    // Keep the admitted estimate for later turns, subject to the live limits.
    const remaining = Math.min(
        operationRoom,
        capacity,
        available,
        Math.max(hold?.amountMicros ?? 0, needed),
    );
    const amountMicros = remaining - reserveMicros;
    if (hold) {
        await tx
            .update(usage)
            .set({ amountMicros })
            .where(eq(usage.id, operationId));
    } else {
        const expiresAt =
            stage === "seed"
                ? sql`${now} + interval '2 minutes'`
                : sql`${now} + interval '24 hours'`;
        const values = {
            userId,
            provider,
            reservedMicros: remaining,
            amountMicros,
            expiresAt,
        };
        await tx
            .insert(usage)
            .values({
                ...values,
                operationId,
                id: operationId,
                stage: "hold",
                createdAt: now,
            })
            .onConflictDoUpdate({
                target: usage.id,
                set: { ...values, settledAt: null, createdAt: now },
            });
    }
    const [debit] = await tx
        .insert(usage)
        .values({
            userId,
            provider,
            operationId,
            stage,
            model,
            region,
            createdAt: now,
            reservedMicros: reserveMicros,
            amountMicros: reserveMicros,
        })
        .returning({ id: usage.id });
    return debit.id;
}

export type SettleAi = (report: TokenUsage) => Promise<void>;

export function settleAi({
    database,
    id,
    price,
}: {
    database: PostgresJsDatabase;
    id: string;
    price: AiPrice;
}): SettleAi {
    return async (report) => {
        const amountMicros = usageMicros({ price, usage: report });
        if (amountMicros === undefined) return;
        await getPrimaryDatabase(database).transaction(async (tx) => {
            const debit = (
                await tx
                    .update(usage)
                    .set({
                        inputTokens: report.inputTokens,
                        outputTokens: report.outputTokens,
                        amountMicros,
                        settledAt: now,
                    })
                    .where(
                        and(
                            eq(usage.id, id),
                            ne(usage.stage, "hold"),
                            isNull(usage.settledAt),
                        ),
                    )
                    .returning({
                        operationId: usage.operationId,
                        reserved: usage.reservedMicros,
                        inCurrentMonth: gte(
                            usage.createdAt,
                            monthStart,
                        ).mapWith(Boolean),
                    })
            ).at(0);
            if (!debit?.inCurrentMonth) return;
            // Put the unused part back in this operation's hold, not into a
            // second job. A late reply must never reopen a closed operation.
            await tx
                .update(usage)
                .set({
                    amountMicros: sql`greatest(0, ${usage.amountMicros} + ${debit.reserved - amountMicros})`,
                })
                .where(
                    and(
                        eq(usage.id, debit.operationId),
                        eq(usage.stage, "hold"),
                        // A manual retry can reopen the same ID for a new
                        // facilitator. Compare at PostgreSQL timestamp precision.
                        lte(
                            usage.createdAt,
                            tx
                                .select({ at: usage.createdAt })
                                .from(usage)
                                .where(eq(usage.id, id)),
                        ),
                        isNull(usage.settledAt),
                        active,
                    ),
                );
        });
    };
}

export const zeroTokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
} satisfies TokenUsage;

function failedBeforeInference(error: unknown) {
    if (error instanceof BedrockRuntimeServiceException)
        return [
            "AccessDeniedException",
            "ValidationException",
            "ResourceNotFoundException",
            "ThrottlingException",
        ].includes(error.name);
    // With SDK retries disabled, failed DNS or TCP setup rules out a
    // delivered request. A socket timeout or reset alone cannot do that.
    return (
        error instanceof Error &&
        "syscall" in error &&
        (error.syscall === "getaddrinfo" || error.syscall === "connect")
    );
}

export async function meteredConverse({
    region,
    purpose,
    client,
    command,
    settle,
    signal,
}: {
    region: string | undefined;
    purpose: "mapping_generation" | "seed_suggestion";
    client: BedrockRuntimeClient;
    command: ConverseCommand;
    settle: SettleAi | undefined;
    signal: AbortSignal;
}) {
    const attempt = { transportStarted: false };
    let output: ConverseCommandOutput;
    try {
        signal.throwIfAborted();
        // send() also resolves credentials, serializes and signs. Smithy's
        // last middleware wraps the HTTP handler, after those local steps.
        command.middlewareStack.add(
            (next) => (args) => {
                signal.throwIfAborted();
                attempt.transportStarted = true;
                return next(args);
            },
            { name: "markAiDispatch", step: "deserialize", priority: "low" },
        );
        output = await dependencyCall({
            dependency: "bedrock-runtime",
            operation: "Converse",
            region,
            purpose,
            run: () => client.send(command, { abortSignal: signal }),
        });
    } catch (error) {
        if (!attempt.transportStarted || failedBeforeInference(error))
            await settle?.(zeroTokenUsage);
        throw error;
    }
    // Account before parsing: a malformed or truncated answer is still billed.
    if (output.usage) await settle?.(output.usage);
    return output;
}
