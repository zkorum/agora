import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { createContentTranslationAvailabilityService } from "@/service/contentTranslationAvailability.js";
import { readConversation } from "@/service/conversationRead.js";
import { fetchFeedHead, fetchFeedPage } from "@/service/feed.js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface ConversationReadOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthenticator, "getOptionalReaderId" | "optionalDevice">;
    baseImageServiceUrl: string;
    getContentDisplayLanguagePreferences: ReturnType<
        typeof createContentTranslationAvailabilityService
    >["getContentDisplayLanguagePreferences"];
}

export const conversationReadRoutes: FastifyPluginCallbackZod<
    ConversationReadOptions
> = (
    api,
    { db, auth, baseImageServiceUrl, getContentDisplayLanguagePreferences },
    done,
) => {
    api.post(
        "/fetch-recent",
        {
            schema: {
                body: Dto.fetchFeedRequest,
                response: { 200: Dto.fetchFeedResponse },
            },
        },
        async (request) => {
            const viewerId = await auth.getOptionalReaderId(request);
            const { displayLanguage, spokenLanguages } =
                await getContentDisplayLanguagePreferences({
                    personalizationUserId: viewerId,
                    headerDisplayLanguage: getRequestDisplayLanguage(request),
                });
            return await fetchFeedPage({
                db,
                viewerId,
                baseImageServiceUrl,
                request: request.body,
                currentDisplayLanguage: displayLanguage,
                spokenLanguages,
            });
        },
    );

    api.post(
        "/feed/head",
        {
            schema: {
                body: Dto.fetchFeedHeadRequest,
                response: { 200: Dto.fetchFeedHeadResponse },
            },
        },
        async (request) => {
            await auth.optionalDevice(request);
            return await fetchFeedHead({ db, ...request.body });
        },
    );

    api.post(
        "/get",
        {
            schema: {
                body: Dto.getConversationRequest,
                response: { 200: Dto.getConversationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await readConversation({
                db,
                conversationSlugId: request.body.conversationSlugId,
                userId: await auth.getOptionalReaderId(request),
                headerDisplayLanguage: getRequestDisplayLanguage(request),
                baseImageServiceUrl,
            });
        },
    );
    done();
};
