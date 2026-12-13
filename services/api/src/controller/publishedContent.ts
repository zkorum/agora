import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { createConversationWriteService } from "@/service/conversationWrite.js";
import { Dto } from "@/shared/types/dto.js";
import type { RequestAuthentication } from "./request.js";

type ConversationWrite = ReturnType<typeof createConversationWriteService>;

interface PublishedContentOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    service: Pick<
        ConversationWrite,
        | "saveMappingTitle"
        | "saveQvContent"
        | "saveGatheringContent"
        | "saveComparisonContent"
        | "saveComparisonSetup"
    >;
}

export const publishedContentRoutes: FastifyPluginCallbackZod<
    PublishedContentOptions
> = (api, { auth, service }, done) => {
    api.addHook("onRequest", async (_request, reply) => {
        reply.header("Cache-Control", "private, no-store");
    });
    api.post(
        "/mapping/title/save",
        {
            schema: {
                tags: ["conversation"],
                body: Dto.savePublishedMappingTitle,
                response: { 200: Dto.savePublishedMappingTitleResponse },
            },
        },
        async (request) => {
            return await service.saveMappingTitle({
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    for (const { path, body, save } of [
        {
            path: "/qv/content/save",
            body: Dto.savePublishedQvContent,
            save: service.saveQvContent,
        },
        {
            path: "/comparisons/content/save",
            body: Dto.savePublishedComparisonContent,
            save: service.saveComparisonContent,
        },
        {
            path: "/gathering/content/save",
            body: Dto.savePublishedGatheringContent,
            save: service.saveGatheringContent,
        },
    ]) {
        api.post(
            path,
            {
                schema: {
                    body,
                    response: { 200: Dto.savePublishedMappingTitleResponse },
                },
            },
            async (request) =>
                await save({
                    userId: await auth.requireAuthenticatedUserId(request),
                    ...request.body,
                }),
        );
    }
    api.post(
        "/comparisons/setup/save",
        {
            schema: {
                body: Dto.savePublishedComparisonSetup,
                response: { 200: Dto.savePublishedComparisonSetupResponse },
            },
        },
        async (request) => {
            return await service.saveComparisonSetup({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    done();
};
