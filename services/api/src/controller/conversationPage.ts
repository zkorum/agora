import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    fetchBrandedConversationPage,
    fetchConversationPage,
} from "@/service/conversationPage.js";
import { matchConversationProjects } from "@/service/projectLinks.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ConversationPageOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "getOptionalReaderId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const conversationPageRoutes: FastifyPluginCallbackZod<
    ConversationPageOptions
> = (api, { db, auth, baseImageServiceUrl, mediaOrigin }, done) => {
    api.post(
        "/page/branded",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                body: Dto.brandedConversationRequest,
                response: { 200: Dto.brandedConversationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await fetchBrandedConversationPage({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                ...request.body,
                displayLanguage: getRequestDisplayLanguage(request),
                readerId: await auth.getOptionalReaderId(request),
            });
        },
    );
    api.route({
        method: "POST",
        url: "/page/fetch",
        schema: {
            summary: "Read a published standalone activity",
            security: [{ BearerAuth: [] }, {}],
            body: Dto.fetchConversationPageRequest,
            response: { 200: Dto.fetchConversationPageResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            return await fetchConversationPage({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                conversationSlugId: request.body.conversationSlugId,
                displayLanguage: getRequestDisplayLanguage(request),
                readerId: await auth.getOptionalReaderId(request),
            });
        },
    });

    api.route({
        method: "POST",
        url: "/project/match",
        schema: {
            summary: "Match known project invitations to published activities",
            security: [],
            body: Dto.matchConversationProjectsRequest,
            response: { 200: Dto.matchConversationProjectsResponse },
        },
        handler: async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await matchConversationProjects({
                db,
                request: request.body,
            });
        },
    });
    done();
};
