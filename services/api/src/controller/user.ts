import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { z } from "zod";
import {
    getLanguagePreferences,
    updateLanguagePreferences,
} from "@/service/language.js";
import {
    getFilteredUserComments,
    getUserPosts,
    getUserProfile,
} from "@/service/user.js";
import { getUserVotesForPostSlugIds } from "@/service/voting.js";
import { Dto } from "@/shared/types/dto.js";
import { getRequestDisplayLanguage } from "./request.js";
import type { RequestAuthenticator } from "./requestAuthentication.js";

interface UserOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthenticator, "requireGuestOrLoggedIn">;
    baseImageServiceUrl: string;
}

export const userRoutes: FastifyPluginCallbackZod<UserOptions> = (
    api,
    { db, auth, baseImageServiceUrl },
    done,
) => {
    api.post(
        "/profile/get",
        { schema: { response: { 200: Dto.getUserProfileResponse } } },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getUserProfile({
                db,
                userId: deviceStatus.userId,
                baseImageServiceUrl,
            });
        },
    );

    api.post(
        "/conversation/fetch",
        {
            schema: {
                body: Dto.fetchUserConversationsRequest,
                response: { 200: Dto.fetchUserConversationsResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            const conversations = await getUserPosts({
                db,
                userId: deviceStatus.userId,
                lastPostSlugId: request.body.lastConversationSlugId,
                polisAndBwsOnly: request.body.polisAndBwsOnly,
                baseImageServiceUrl,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                limit: 10,
            });
            return Array.from(conversations.values());
        },
    );

    api.post(
        "/opinion/fetch",
        {
            schema: {
                body: Dto.fetchUserOpinionsRequest,
                response: { 200: Dto.fetchUserOpinionsResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getFilteredUserComments({
                db,
                userId: deviceStatus.userId,
                lastCommentSlugId: request.body.lastOpinionSlugId,
                baseImageServiceUrl,
                limit: 10,
            });
        },
    );

    api.post(
        "/vote/get-by-conversations",
        {
            schema: {
                body: Dto.getUserVotesByConversationsRequest,
                response: { 200: Dto.getUserVotesByConversationsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getUserVotesForPostSlugIds({
                db,
                postSlugIdList: request.body.conversationSlugIdList,
                userId: deviceStatus.userId,
            });
        },
    );

    api.post(
        "/language-preferences/get",
        {
            schema: {
                body: Dto.getLanguagePreferencesRequest,
                response: { 200: Dto.getLanguagePreferencesResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            return await getLanguagePreferences({
                db,
                userId: deviceStatus.userId,
                request: request.body,
            });
        },
    );

    api.post(
        "/language-preferences/update",
        {
            schema: {
                body: Dto.updateLanguagePreferencesRequest,
                response: { 200: Dto.updateLanguagePreferencesResponse },
            },
        },
        async (request) => {
            const { deviceStatus } = await auth.requireGuestOrLoggedIn(request);
            await updateLanguagePreferences({
                db,
                userId: deviceStatus.userId,
                preferences: request.body,
            });
            return { success: true } satisfies z.infer<
                typeof Dto.updateLanguagePreferencesResponse
            >;
        },
    );
    done();
};
