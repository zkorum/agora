import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { isAiLimit, type AiLimit } from "./aiBudget.js";
import type { BaseLogger } from "pino";
import type { z } from "zod";
import { logApiError } from "@/logging/privacy.js";
import { htmlToCountedText } from "@/shared/richText.js";
import {
    Dto,
    MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT,
    MAX_SEED_SUGGESTION_EXISTING_STATEMENTS,
} from "@/shared/types/dto.js";
import type {
    GenerateSeedSuggestionsRequest,
    GenerateSeedSuggestionsResponse,
    RecordSeedSuggestionUseRequest,
} from "@/shared/types/dto.js";
import {
    generateSeedSuggestions,
    logSeedSuggestionEvent,
    type GenerateSeedSuggestionsFailureReason,
} from "./seedSuggestion.js";
import type { SeedSuggestionSource } from "./seedSuggestionModel.js";
import type {
    SeedSuggestionRateLimitResult,
    SeedSuggestionRateLimitOperation,
} from "./seedSuggestionRateLimit.js";
import type { SeedSuggestionUsageTracker } from "./seedSuggestionUsage.js";
import type { createConversationDraftService } from "./conversationDraft.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { readPublishedMappingSetup } from "./managementLinks.js";

export function createPublishedMappingSeedSuggestionService({
    db,
    suggestions,
}: {
    db: PostgresJsDatabase;
    suggestions: ReturnType<typeof createSeedSuggestionService>;
}) {
    async function read({
        userId,
        request,
    }: {
        userId: string;
        request: z.infer<typeof Dto.publishedMappingSuggestionTarget>;
    }) {
        const setup = await readPublishedMappingSetup({
            db,
            userId,
            conversationSlugId: request.conversationSlugId,
        });
        if (!setup) throw httpErrors.notFound();
        if (setup.titleEditing !== "allowed") throw httpErrors.forbidden();
        if (
            setup.isClosed ||
            setup.sourceVersion !== request.expectedSourceVersion
        )
            throw httpErrors.conflict("Mapping changed");
        return setup;
    }
    return {
        async generate({
            userId,
            request,
            signal,
            turnstileToken,
        }: {
            userId: string;
            request: z.infer<
                typeof Dto.generatePublishedMappingSeedSuggestions
            >;
            signal: AbortSignal;
            turnstileToken: string | undefined;
        }) {
            const setup = await read({ userId, request });
            const result = await suggestions.generate({
                userId,
                signal,
                turnstileToken,
                request: {
                    draftId: setup.sourceVersion,
                    conversationType: "polis",
                    conversationTitle: setup.conversationTitle,
                    conversationBody: setup.conversationBody,
                    existingStatements: [
                        ...new Set([
                            ...request.existingStatements,
                            ...setup.seedOpinions.map(({ content }) =>
                                htmlToCountedText(content).slice(
                                    0,
                                    MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT,
                                ),
                            ),
                        ]),
                    ].slice(0, MAX_SEED_SUGGESTION_EXISTING_STATEMENTS),
                },
            });
            if (result.success) {
                const latest = await read({ userId, request });
                if (
                    latest.seedOpinions.length !== setup.seedOpinions.length ||
                    latest.seedOpinions.some(
                        (seed, i) =>
                            seed.sourceVersion !==
                            setup.seedOpinions[i].sourceVersion,
                    )
                )
                    throw httpErrors.conflict("Statements changed");
            }
            return result;
        },
        async recordAcceptance({
            userId,
            request,
        }: {
            userId: string;
            request: z.infer<typeof Dto.usePublishedMappingSeedSuggestion>;
        }) {
            const setup = await read({ userId, request });
            return await suggestions.recordAcceptance({
                userId,
                request: {
                    draftId: setup.sourceVersion,
                    suggestionId: request.suggestionId,
                    generationId: request.generationId,
                },
            });
        },
    };
}

export type SeedSuggestionServiceFailure =
    | {
          success: false;
          reason:
              | GenerateSeedSuggestionsFailureReason
              | AiLimit
              | "disabled"
              | "organization_not_available"
              | "security_challenge_failed";
      }
    | { success: false; reason: "rate_limited"; retryAfterMs: number };

export type GenerateSeedSuggestionsServiceResult =
    | { success: true; response: GenerateSeedSuggestionsResponse }
    | SeedSuggestionServiceFailure;

export function createSeedSuggestionService({
    sourceFor,
    isOrganizationMember,
    consumeRateLimit,
    verifyChallenge,
    usageTracker,
    logger,
}: {
    sourceFor:
        | ((scope: {
              userId: string;
              operationId: string;
          }) => SeedSuggestionSource)
        | undefined;
    isOrganizationMember: (params: {
        userId: string;
        organizationSlug: string;
    }) => Promise<boolean>;
    consumeRateLimit: (params: {
        userId: string;
        operation: SeedSuggestionRateLimitOperation;
    }) => Promise<SeedSuggestionRateLimitResult>;
    verifyChallenge:
        | ((token: string | undefined) => Promise<boolean>)
        | undefined;
    usageTracker: SeedSuggestionUsageTracker;
    logger: Pick<BaseLogger, "info" | "warn" | "error">;
}) {
    const generate = async ({
        userId,
        request,
        turnstileToken,
        signal,
    }: {
        userId: string;
        request: GenerateSeedSuggestionsRequest;
        turnstileToken: string | undefined;
        signal: AbortSignal;
    }): Promise<GenerateSeedSuggestionsServiceResult> => {
        if (!sourceFor) return { success: false, reason: "disabled" };
        if (
            request.postAsOrganization !== undefined &&
            !(await isOrganizationMember({
                userId,
                organizationSlug: request.postAsOrganization,
            }))
        ) {
            return { success: false, reason: "organization_not_available" };
        }
        const rateLimit = await consumeRateLimit({
            userId,
            operation: "generate",
        });
        if (!rateLimit.isAllowed)
            return {
                success: false,
                reason: "rate_limited",
                retryAfterMs: rateLimit.retryAfterMs,
            };
        if (
            verifyChallenge !== undefined &&
            !(await verifyChallenge(turnstileToken))
        ) {
            return { success: false, reason: "security_challenge_failed" };
        }

        const startedAt = performance.now();
        const generationId = randomUUID();
        const source = sourceFor({ userId, operationId: generationId });
        let result;
        try {
            result = await generateSeedSuggestions({
                source,
                request,
                signal,
                generationId,
            });
        } catch (error) {
            if (isAiLimit(error))
                return { success: false, reason: error.reason };
            throw error;
        }
        const requestEvent = {
            userId,
            draftId: request.draftId,
            conversationType: request.conversationType,
            source: source.name,
            durationMs: performance.now() - startedAt,
        };
        if (!result.success) {
            logSeedSuggestionEvent({
                logger,
                event: {
                    event: "failed",
                    ...requestEvent,
                    reason: result.reason,
                },
            });
            return result;
        }
        try {
            await usageTracker.registerIssuedSuggestions({
                userId,
                draftId: request.draftId,
                response: result.response,
            });
        } catch (error) {
            logApiError({
                logger,
                level: "warn",
                event: { event: "application_error", failure: "seedUsage" },
                error,
            });
        }
        logSeedSuggestionEvent({
            logger,
            event: {
                event: "generated",
                ...requestEvent,
                generationId: result.response.generationId,
                confident: result.response.confident,
                suggestionIds: result.response.confident
                    ? result.response.suggestions.map(
                          (suggestion) => suggestion.suggestionId,
                      )
                    : [],
            },
        });
        return result;
    };

    const recordAcceptance = async ({
        userId,
        request,
    }: {
        userId: string;
        request: RecordSeedSuggestionUseRequest;
    }): Promise<{ success: true } | SeedSuggestionServiceFailure> => {
        if (!sourceFor) return { success: false, reason: "disabled" };
        const rateLimit = await consumeRateLimit({
            userId,
            operation: "record_acceptance",
        });
        if (!rateLimit.isAllowed)
            return {
                success: false,
                reason: "rate_limited",
                retryAfterMs: rateLimit.retryAfterMs,
            };
        if (await usageTracker.consumeIssuedSuggestion({ userId, request })) {
            logSeedSuggestionEvent({
                logger,
                event: { event: "added", userId, ...request },
            });
        }
        return { success: true };
    };
    return { generate, recordAcceptance };
}

export function createMappingDraftSeedSuggestionService({
    drafts,
    suggestions,
}: {
    drafts: Pick<
        ReturnType<typeof createConversationDraftService>,
        "readMappingSeedSuggestionDraft"
    >;
    suggestions: ReturnType<typeof createSeedSuggestionService>;
}) {
    return {
        async generate({
            userId,
            request,
            turnstileToken,
            signal,
        }: {
            userId: string;
            request: z.infer<
                typeof Dto.generateMappingDraftSeedSuggestionsRequest
            >;
            turnstileToken: string | undefined;
            signal: AbortSignal;
        }) {
            async function readCurrentDraft() {
                const draft = await drafts.readMappingSeedSuggestionDraft({
                    userId,
                    request,
                });
                if (draft.revision !== request.expectedRevision)
                    throw httpErrors.conflict("Draft revision changed");
                return draft;
            }
            const draft = await readCurrentDraft();
            const existingStatements = [
                ...new Set([
                    ...(draft.content.seedOpinionList ?? []).map((html) =>
                        htmlToCountedText(html).slice(
                            0,
                            MAX_LENGTH_SEED_SUGGESTION_EXISTING_STATEMENT,
                        ),
                    ),
                    ...request.existingStatements,
                ]),
            ].slice(0, MAX_SEED_SUGGESTION_EXISTING_STATEMENTS);
            const input = Dto.generateSeedSuggestionsRequest.safeParse({
                draftId: draft.id,
                conversationType: "polis",
                conversationTitle: draft.content.conversationTitle,
                conversationBody: draft.content.conversationBody,
                existingStatements,
            });
            if (!input.success)
                throw httpErrors.badRequest(
                    "Draft needs a valid title and description",
                );
            const result = await suggestions.generate({
                userId,
                request: input.data,
                turnstileToken,
                signal,
            });
            // Model latency leaves time for an edit, publication or membership
            // change. Reauthorize before returning text derived from the draft.
            if (result.success) await readCurrentDraft();
            return result;
        },
        async recordAcceptance({
            userId,
            request,
        }: {
            userId: string;
            request: z.infer<typeof Dto.useMappingDraftSeedSuggestionRequest>;
        }) {
            const { id } = await drafts.readMappingSeedSuggestionDraft({
                userId,
                request,
            });
            return await suggestions.recordAcceptance({
                userId,
                request: {
                    draftId: id,
                    generationId: request.generationId,
                    suggestionId: request.suggestionId,
                },
            });
        },
    };
}
