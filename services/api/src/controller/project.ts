import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { getConversationCreateProjectOptions } from "@/service/projectAccess.js";
import {
    fetchProjectConversationPage,
    fetchProjectPage,
    fetchProjectPageActivities,
} from "@/service/projectPage.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ProjectOptions {
    db: PostgresJsDatabase;
    auth: Pick<
        RequestAuthentication,
        "requireAuthenticatedUserId" | "getOptionalReaderId"
    >;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const projectRoutes: FastifyPluginCallbackZod<ProjectOptions> = (
    api,
    { db, auth, baseImageServiceUrl, mediaOrigin },
    done,
) => {
    api.post(
        "/create-options/list",
        {
            schema: {
                body: Dto.getConversationCreateProjectOptionsRequest,
                response: {
                    200: Dto.getConversationCreateProjectOptionsResponse,
                },
            },
        },
        async (request) =>
            await getConversationCreateProjectOptions({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                postAsOrganizationSlug: request.body.postAsOrganization,
                includeProjectVisibility: request.body.includeProjectVisibility,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/page/fetch",
        {
            schema: {
                body: Dto.fetchProjectPageRequest,
                response: { 200: Dto.fetchProjectPageResponse },
            },
        },
        async (request) =>
            await fetchProjectPage({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                request: request.body,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                requesterUserId: await auth.getOptionalReaderId(request),
            }),
    );

    api.post(
        "/page/activities/fetch",
        {
            schema: {
                body: Dto.fetchProjectPageActivitiesRequest,
                response: { 200: Dto.fetchProjectPageActivitiesResponse },
            },
        },
        async (request) =>
            await fetchProjectPageActivities({
                db,
                request: request.body,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/conversation/fetch",
        {
            schema: {
                body: Dto.fetchProjectConversationPageRequest,
                response: { 200: Dto.fetchProjectConversationPageResponse },
            },
        },
        async (request) =>
            await fetchProjectConversationPage({
                db,
                baseImageServiceUrl,
                mediaOrigin,
                request: request.body,
                currentDisplayLanguage: getRequestDisplayLanguage(request),
                requesterUserId: await auth.getOptionalReaderId(request),
            }),
    );
    done();
};
