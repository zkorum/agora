import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    fetchPublicExplorePage,
    fetchPublicExploreShelves,
} from "@/service/exploreProjectPages.js";
import * as dto from "@/shared/types/explore-projects.js";
import { getRequestDisplayLanguage } from "./request.js";

interface ExploreProjectOptions {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const exploreProjectRoutes: FastifyPluginCallbackZod<
    ExploreProjectOptions
> = (api, { db, baseImageServiceUrl, mediaOrigin }, done) => {
    const settings = (request: FastifyRequest) => ({
        baseImageServiceUrl,
        mediaOrigin,
        displayLanguage: getRequestDisplayLanguage(request),
    });
    api.post(
        "/shelves",
        {
            schema: {
                security: [],
                tags: ["explore"],
                body: dto.exploreProjectShelvesRequest,
                response: { 200: dto.exploreProjectShelvesResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchPublicExploreShelves({
                db,
                settings: settings(request),
                ...request.body,
            });
        },
    );
    api.post(
        "/page",
        {
            schema: {
                security: [],
                tags: ["explore"],
                body: dto.exploreProjectPageRequest,
                response: { 200: dto.exploreProjectPageResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await fetchPublicExplorePage({
                db,
                settings: settings(request),
                request: request.body,
            });
        },
    );
    done();
};
