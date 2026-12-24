import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DeviceLoginStatusInternal } from "@/service/authUtil.js";
import type { createReaderTranslationService } from "@/service/readerTranslation.js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";

const headers = z.object({
    "x-turnstile-token": z
        .string()
        .max(2048)
        .optional()
        .describe(
            "Provide a fresh content_translation token only after HTTP 428 (new work required).",
        ),
});

interface TranslationOptions {
    service: ReturnType<typeof createReaderTranslationService>;
    authenticate: (
        request: FastifyRequest,
    ) => Promise<{ didWrite: string; deviceStatus: DeviceLoginStatusInternal }>;
}

export const translationRoutes: FastifyPluginCallbackZod<TranslationOptions> = (
    server,
    { service, authenticate },
    done,
) => {
    async function reader({
        request,
        reply,
    }: {
        request: FastifyRequest & { headers: z.infer<typeof headers> };
        reply: FastifyReply;
    }) {
        return {
            ...(await authenticate(request)),
            displayLanguage: getRequestDisplayLanguage(request),
            token: request.headers["x-turnstile-token"],
            onRateLimited(retryAfterMs: number) {
                reply.header("Retry-After", Math.ceil(retryAfterMs / 1000));
            },
        };
    }
    server.post(
        "/participant/mapping/descriptions/request",
        {
            config: {
                rateLimit: {
                    max: 60,
                    timeWindow: 60_000,
                    groupId: "participant-translation",
                },
            },
            schema: {
                headers,
                body: Dto.mappingDescriptionsRequest,
                response: { 200: Dto.mappingDescriptionsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await service.requestMappingDescriptions({
                reader: await reader({ request, reply }),
                request: request.body,
            });
        },
    );
    server.post(
        "/participant/translation/request",
        {
            config: {
                rateLimit: {
                    max: 60,
                    timeWindow: 60_000,
                    groupId: "participant-translation",
                },
            },
            schema: {
                headers,
                body: Dto.participantTranslationRequest,
                response: { 200: Dto.participantTranslationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await service.requestParticipant({
                reader: await reader({ request, reply }),
                request: request.body,
            });
        },
    );
    server.post(
        "/conversation/content/fetch",
        {
            schema: {
                headers,
                body: Dto.conversationContentFetchRequest,
                response: { 200: Dto.conversationContentFetchResponse },
            },
        },
        async (request, reply) => {
            return await service.readConversation({
                reader: await reader({ request, reply }),
                request: request.body,
            });
        },
    );
    server.post(
        "/project/content/fetch",
        {
            schema: {
                headers,
                body: Dto.projectContentFetchRequest,
                response: { 200: Dto.projectContentFetchResponse },
            },
        },
        async (request, reply) => {
            return await service.readProject({
                reader: await reader({ request, reply }),
                request: request.body,
            });
        },
    );
    server.post(
        "/content-translation/request",
        {
            schema: {
                headers,
                body: Dto.contentTranslationRequest,
                response: { 200: Dto.contentTranslationResponse },
            },
        },
        async (request, reply) => {
            return await service.requestContent({
                reader: await reader({ request, reply }),
                request: request.body,
            });
        },
    );
    done();
};
