import { httpErrors } from "@fastify/sensible";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type {
    createMappingDraftSeedSuggestionService,
    createPublishedMappingSeedSuggestionService,
    createSeedSuggestionService,
    GenerateSeedSuggestionsServiceResult,
    SeedSuggestionServiceFailure,
} from "@/service/seedSuggestionService.js";
import { Dto } from "@/shared/types/dto.js";
import type { readAiUsage } from "@/service/aiBudget.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface SeedSuggestionOptions {
    usageFor: (userId: string) => ReturnType<typeof readAiUsage>;
    auth: Pick<
        RequestAuthenticator,
        "requireAuthenticatedUserId" | "requireRegisteredDevice"
    >;
    published: ReturnType<typeof createPublishedMappingSeedSuggestionService>;
    draft: ReturnType<typeof createMappingDraftSeedSuggestionService>;
    legacy: ReturnType<typeof createSeedSuggestionService> | undefined;
}

const generationConfig = { rateLimit: { max: 30, timeWindow: 60_000 } };
const acceptanceConfig = { rateLimit: { max: 60, timeWindow: 60_000 } };
const generationHeaders = z.looseObject({
    "x-turnstile-token": z.string().max(2048).optional(),
});
const accepted = z.strictObject({ success: z.literal(true) });

function throwSeedSuggestionFailure({
    reply,
    failure,
}: {
    reply: FastifyReply;
    failure: SeedSuggestionServiceFailure;
}): never {
    switch (failure.reason) {
        case "disabled":
            throw httpErrors.forbidden("AI suggestions are disabled");
        case "organization_not_available":
            throw httpErrors.forbidden(
                "Organization membership is required for AI suggestions",
            );
        case "security_challenge_failed":
            throw httpErrors.badRequest(
                "Security challenge verification failed",
            );
        case "rate_limited":
            reply.header("Retry-After", Math.ceil(failure.retryAfterMs / 1000));
            throw httpErrors.tooManyRequests(
                "AI suggestion rate limit exceeded",
            );
        case "allowance_exceeded":
            throw httpErrors.unprocessableEntity("Insufficient AI allowance");
        case "platform_limit":
            throw httpErrors.serviceUnavailable(
                "AI suggestions temporarily unavailable",
            );
        case "budget_exhausted":
            throw httpErrors.payloadTooLarge(
                "AI request exceeds the generation limit",
            );
        case "description_too_long":
            throw httpErrors.badRequest("Conversation description is too long");
        case "timeout":
            throw httpErrors.gatewayTimeout("AI suggestions took too long");
        case "cancelled":
            throw httpErrors.requestTimeout(
                "AI suggestion request was cancelled",
            );
        case "model_failure":
        case "invalid_answer":
            throw httpErrors.badGateway(
                "AI suggestions could not be generated",
            );
    }
}

async function generateSuggestions({
    reply,
    generate,
}: {
    reply: FastifyReply;
    generate: (
        signal: AbortSignal,
    ) => Promise<GenerateSeedSuggestionsServiceResult>;
}) {
    const controller = new AbortController();
    const onDisconnect = () => {
        if (!reply.raw.writableEnded) controller.abort();
    };
    reply.raw.once("close", onDisconnect);
    try {
        const result = await generate(controller.signal);
        if (!result.success)
            throwSeedSuggestionFailure({ reply, failure: result });
        return result.response;
    } finally {
        reply.raw.off("close", onDisconnect);
    }
}

export const seedSuggestionRoutes: FastifyPluginCallbackZod<
    SeedSuggestionOptions
> = (api, { auth, usageFor, published, draft, legacy }, done) => {
    api.post(
        "/ai/usage",
        {
            schema: {
                description:
                    "Read the signed-in user's rolling AI allowance across projects",
                body: z.strictObject({}),
                response: { 200: Dto.aiUsage },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const usage = await usageFor(
                await auth.requireAuthenticatedUserId(request),
            );
            if (!usage)
                throw httpErrors.serviceUnavailable("AI usage unavailable");
            return usage;
        },
    );
    api.post(
        "/management/mapping/seed-suggestions/generate",
        {
            config: generationConfig,
            schema: {
                headers: generationHeaders,
                body: Dto.generatePublishedMappingSeedSuggestions,
                response: { 200: Dto.generateSeedSuggestionsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await generateSuggestions({
                reply,
                generate: async (signal) =>
                    await published.generate({
                        userId: await auth.requireAuthenticatedUserId(request),
                        request: request.body,
                        signal,
                        turnstileToken: request.headers["x-turnstile-token"],
                    }),
            });
        },
    );

    api.post(
        "/management/mapping/seed-suggestions/use",
        {
            config: acceptanceConfig,
            schema: {
                body: Dto.usePublishedMappingSeedSuggestion,
                response: { 200: accepted },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const result = await published.recordAcceptance({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
            if (!result.success)
                throwSeedSuggestionFailure({ reply, failure: result });
            return result;
        },
    );

    api.post(
        "/draft/mapping/seed-suggestions/generate",
        {
            config: generationConfig,
            schema: {
                headers: generationHeaders,
                body: Dto.generateMappingDraftSeedSuggestionsRequest,
                response: { 200: Dto.generateSeedSuggestionsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await generateSuggestions({
                reply,
                generate: async (signal) =>
                    await draft.generate({
                        userId: await auth.requireAuthenticatedUserId(request),
                        request: request.body,
                        signal,
                        turnstileToken: request.headers["x-turnstile-token"],
                    }),
            });
        },
    );

    api.post(
        "/draft/mapping/seed-suggestions/use",
        {
            config: acceptanceConfig,
            schema: {
                body: Dto.useMappingDraftSeedSuggestionRequest,
                response: { 200: accepted },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const result = await draft.recordAcceptance({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
            if (!result.success)
                throwSeedSuggestionFailure({ reply, failure: result });
            return result;
        },
    );

    async function requireLegacySuggestions(request: FastifyRequest) {
        if (!legacy) throw httpErrors.forbidden("AI suggestions are disabled");
        const { deviceStatus } = await auth.requireRegisteredDevice(request);
        return { suggestions: legacy, userId: deviceStatus.userId };
    }

    api.post(
        "/seed/generate",
        {
            config: generationConfig,
            schema: {
                headers: generationHeaders,
                body: Dto.generateSeedSuggestionsRequest,
                response: { 200: Dto.generateSeedSuggestionsResponse },
            },
        },
        async (request, reply) => {
            const { suggestions, userId } =
                await requireLegacySuggestions(request);
            return await generateSuggestions({
                reply,
                generate: (signal) =>
                    suggestions.generate({
                        userId,
                        request: request.body,
                        turnstileToken: request.headers["x-turnstile-token"],
                        signal,
                    }),
            });
        },
    );

    api.post(
        "/seed/suggestion/use",
        {
            config: acceptanceConfig,
            schema: { body: Dto.recordSeedSuggestionUseRequest },
        },
        async (request, reply) => {
            const { suggestions, userId } =
                await requireLegacySuggestions(request);
            const result = await suggestions.recordAcceptance({
                userId,
                request: request.body,
            });
            if (!result.success)
                throwSeedSuggestionFailure({ reply, failure: result });
            reply.send();
        },
    );
    done();
};
