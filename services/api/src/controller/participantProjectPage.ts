import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    fetchParticipantProject,
    fetchParticipantProjectConversations,
} from "@/service/projectPage.js";
import { fetchParticipantProjectDocuments } from "@/service/projectDocumentReader.js";
import { Dto } from "@/shared/types/dto.js";
import { fetchProjectNavigation } from "@/service/projectNavigation.js";
import type { ValkeyRef } from "@/service/valkeyRef.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ParticipantProjectPageOptions {
    queueValkeyRef?: ValkeyRef;
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "getOptionalReaderId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const participantProjectPageRoutes: FastifyPluginCallbackZod<
    ParticipantProjectPageOptions
> = (
    api,
    { db, auth, baseImageServiceUrl, mediaOrigin, queueValkeyRef },
    done,
) => {
    api.post(
        "/navigation",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                body: Dto.projectNavigationRequest,
                response: { 200: Dto.projectNavigationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchProjectNavigation({
                db,
                readerId: await auth.getOptionalReaderId(request),
                valkey: queueValkeyRef?.current,
                request: request.body,
            });
        },
    );
    api.post(
        "/fetch",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                body: Dto.fetchParticipantProjectRequest,
                response: { 200: Dto.fetchParticipantProjectResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchParticipantProject({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                request: request.body,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                readerId: await auth.getOptionalReaderId(request),
            });
        },
    );

    api.post(
        "/documents/fetch",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                body: Dto.fetchParticipantProjectDocumentsRequest,
                response: { 200: Dto.fetchParticipantProjectDocumentsResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchParticipantProjectDocuments({
                db,
                request: request.body,
                displayLanguageCode: getRequestDisplayLanguage(request),
                requesterUserId: await auth.getOptionalReaderId(request),
            });
        },
    );

    api.post(
        "/conversations/fetch",
        {
            schema: {
                security: [{ BearerAuth: [] }, {}],
                body: Dto.fetchParticipantProjectConversationsRequest,
                response: {
                    200: Dto.fetchParticipantProjectConversationsResponse,
                },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchParticipantProjectConversations({
                db,
                request: request.body,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                readerId: await auth.getOptionalReaderId(request),
            });
        },
    );
    done();
};
