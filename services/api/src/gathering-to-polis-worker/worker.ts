import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { eq, exists, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { encode } from "html-entities";
import { z } from "zod";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationDraftTable as drafts,
    gatheringToPolisGenerationTable as jobs,
} from "@/shared-backend/schema.js";
import { normalizeRichTextInput } from "@/shared/richText.js";
import { getSeedOpinionComparisonKey } from "@/shared/seedOpinions.js";
import { checkDraftDocument } from "../service/conversationDraftContent.js";
import { readLinkedGatheringFields } from "../service/gatheringEligibility.js";
import {
    generationContext,
    generationLimits,
} from "../service/gatheringToPolisGeneration.js";
import {
    claimGeneration,
    expireGenerationWork,
    type GenerationLease,
} from "./lease.js";
import { authorizedGenerationDraft, parseGenerationDraft } from "./source.js";
import { generateSeedSuggestions } from "./generate.js";
import { createGenerationBudget } from "./budget.js";
import { aiPrice, dispatchMicros, amazonErgo } from "../service/aiPricing.js";
import { isAiLimit, settleAi } from "../service/aiBudget.js";
import { measureTurn, type GenerationModelInput } from "./converseInput.js";
import {
    GenerationError,
    InvalidGenerationOutput,
    generationRole,
    generationRegions,
    type GenerationProvider,
    type GenerationRequest,
    type GenerationRegions,
} from "./protocol.js";
import type { GatheringToPolisLogEvent } from "@/shared-backend/logPrivacy.js";

type GenerationEvent = GatheringToPolisLogEvent & { error?: GenerationError };

function generatedSuggestions({
    texts,
    manual,
}: {
    texts: string[];
    manual: string[];
}) {
    const existing = new Set(manual.map(getSeedOpinionComparisonKey));
    return texts.flatMap((text) => {
        const normalized = normalizeRichTextInput({
            html: encode(text),
            mode: "opinion",
        });
        if (!normalized.success) throw new GenerationError("invalid");
        const key = getSeedOpinionComparisonKey(normalized.content.plainText);
        if (existing.has(key)) return [];
        existing.add(key);
        return [
            {
                suggestionId: randomUUID(),
                content: normalized.content.html,
                accepted: true,
            },
        ];
    });
}

export function createGatheringToPolisWorker({
    database,
    provider,
    providerKind,
    regions: configuredRegions = {
        writer: amazonErgo.region,
        checker: amazonErgo.region,
    },
    signal,
    onEvent,
    onApplicationError,
}: {
    database: PostgresJsDatabase;
    provider: GenerationProvider;
    providerKind: typeof jobs.$inferSelect.provider;
    regions?: GenerationRegions;
    signal: AbortSignal;
    onEvent: (event: GenerationEvent) => void;
    onApplicationError: (error: unknown) => void;
}) {
    const db = getPrimaryDatabase(database);

    async function processGeneration({
        lease,
        generate,
    }: {
        lease: GenerationLease;
        generate: GenerationProvider;
    }) {
        const { job } = lease;
        if (job.attempts > generationLimits.attempts)
            throw new GenerationError("limit");
        const initial = parseGenerationDraft(
            (await authorizedGenerationDraft({ db, lease })).at(0),
        );
        const context = generationContext.parse(initial.context);
        // Older rows can have a defaulted routing column. Never send a snapshot
        // prepared for simulation to Bedrock, even if that worker claimed it.
        if (context.provider !== providerKind)
            throw new GenerationError("configuration");
        // Checkpoints contain numerical refs; reconstruct them identically after a reorder and reclaim.
        const versions = initial.pins.map((pin) => pin.sourceVersion).sort();
        const sourceId = initial.sourceId;
        const sourceAvailable = exists(
            authorizedGenerationDraft({ db, lease, versions }),
        );
        async function read(refs: number[]) {
            const selected = refs.map((ref) => {
                const version = versions.at(ref);
                if (ref < 0 || version === undefined)
                    throw new GenerationError("invalid");
                return version;
            });
            const answers = await readLinkedGatheringFields({
                db,
                conversationId: sourceId,
                versions: selected,
                sourceAccess: exists(authorizedGenerationDraft({ db, lease })),
            });
            return selected.map((version, i) => {
                const fields = answers.get(version);
                if (!fields) throw new GenerationError("needs_refresh");
                return { ref: refs[i], fields };
            });
        }
        const userId = job.requestedBy;
        if (!userId) throw new GenerationError("needs_refresh");
        const simulated = providerKind === "simulated";
        const regions = generationRegions({
            context,
            configured: configuredRegions,
        });
        const writerPrice = aiPrice({
            model: context.model,
            region: regions.writer,
            simulated,
        });
        const checkerPrice = aiPrice({
            model: context.checkModel,
            region: regions.checker,
            simulated,
        });
        if (!writerPrice || !checkerPrice)
            throw new GenerationError("configuration");
        const budget = createGenerationBudget({
            context,
            manual: initial.manual,
            calls: job.calls,
            writerPrice,
            checkerPrice,
        });
        const reserve = async ({
            input,
            stage,
        }: {
            input: GenerationModelInput;
            stage: GenerationRequest["stage"];
        }) => {
            signal.throwIfAborted();
            const { tokens, inputBytes } = measureTurn(input);
            const role = generationRole(stage);
            const price = role === "checker" ? checkerPrice : writerPrice;
            const id = await lease.reserve({
                tokens,
                sourceAvailable,
                dispatch: {
                    userId,
                    operationId: job.id,
                    provider: providerKind,
                    stage,
                    region: regions[role],
                    model: input.modelId,
                    futureMicros: budget.dispatch(stage),
                    reserveMicros: dispatchMicros({
                        price,
                        bytes: inputBytes,
                        maxTokens: input.inferenceConfig.maxTokens,
                    }),
                },
            });
            return settleAi({ database: db, id, price });
        };
        const result = await generateSeedSuggestions({
            budget,
            responseCount: versions.length,
            manual: initial.manual,
            read,
            checkpoints: await lease.loadCheckpoints(),
            checkpoint: lease.checkpoint,
            generate: (request) =>
                generate({
                    context,
                    request,
                    attempt: job.attempts,
                    signal,
                    read,
                    reserve: (input) =>
                        reserve({ input, stage: request.stage }),
                }),
        });
        return await db.transaction(
            async (tx) => {
                const latest = parseGenerationDraft(
                    (
                        await authorizedGenerationDraft({
                            db: tx,
                            lease,
                        }).for("update", { of: drafts })
                    ).at(0),
                );
                const document = {
                    ...latest.content,
                    linkedConversation: latest.linkedConversation,
                    mappingSuggestions: generatedSuggestions({
                        texts: result.texts,
                        manual: latest.manual,
                    }),
                };
                try {
                    checkDraftDocument(document);
                } catch (error) {
                    if (
                        error instanceof Error &&
                        "statusCode" in error &&
                        error.statusCode === 400
                    )
                        throw new GenerationError("invalid");
                    throw error;
                }
                const ready = await lease.complete({
                    tx,
                    sourceAvailable,
                    omittedCandidates: result.omittedCandidates,
                });
                await tx
                    .update(drafts)
                    .set({
                        content: document,
                        revision: sql`${drafts.revision}+1`,
                        updatedAt: sql`clock_timestamp()`,
                    })
                    .where(eq(drafts.id, job.draftId));
                return {
                    ...ready,
                    suggestionCount: document.mappingSuggestions.length,
                    omittedCandidates: result.omittedCandidates,
                };
            },
            { isolationLevel: "read committed" },
        );
    }

    async function runOne() {
        signal.throwIfAborted();
        const lease = await claimGeneration({ db, providerKind });
        if (!lease) return false;
        onEvent({
            outcome: lease.job.reclaimed ? "reclaimed" : "claimed",
            attemptCount: lease.job.attempts,
            queueWaitMs: lease.job.queueWaitMs,
        });
        let outcome: GenerationEvent | undefined;
        let stage: GenerationRequest["stage"] | undefined;
        try {
            outcome = await processGeneration({
                lease,
                generate: (turn) => {
                    stage = turn.request.stage;
                    return provider(turn);
                },
            });
        } catch (error) {
            if (signal.aborted) return true;
            if (error instanceof GenerationError || isAiLimit(error)) {
                outcome = await lease.fail(error.reason);
                if (outcome)
                    outcome = {
                        ...outcome,
                        stage,
                        error:
                            error instanceof GenerationError &&
                            error.reason === "invalid"
                                ? error
                                : undefined,
                        invalidOutput:
                            error instanceof InvalidGenerationOutput
                                ? error.detail
                                : undefined,
                    };
            } else if (
                error instanceof z.ZodError ||
                error instanceof SyntaxError
            ) {
                outcome = await lease.fail("invalid");
            } else {
                onApplicationError(error);
                outcome = await lease.fail("application");
            }
        }
        if (outcome) onEvent(outcome);
        return true;
    }
    return {
        runOne,
        async run() {
            let nextCleanup = 0;
            try {
                while (!signal.aborted) {
                    if (performance.now() >= nextCleanup) {
                        const { more, abandonedCount } =
                            await expireGenerationWork(db);
                        if (abandonedCount)
                            onEvent({
                                outcome: "expired",
                                count: abandonedCount,
                            });
                        nextCleanup = more ? 0 : performance.now() + 300_000;
                    }
                    if (!(await runOne()))
                        await sleep(1500, undefined, { signal });
                }
            } catch (error) {
                if (
                    !(
                        signal.aborted &&
                        error instanceof Error &&
                        error.name === "AbortError"
                    )
                )
                    throw error;
            }
        },
    };
}
