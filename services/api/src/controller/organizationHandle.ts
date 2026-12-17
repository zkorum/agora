import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { suggestOrganizationHandle } from "@/service/managedOrganizationCreation.js";
import {
    organizationDirectory,
    organizationProfile,
    manageOrganizationHandle,
} from "@/service/organizationHandles.js";
import { getReplicaDatabase } from "@/shared-backend/db.js";
import * as dto from "@/shared/types/organization-handles.js";
import {
    organizationProfileRequest,
    organizationProfileResponse,
} from "@/shared/types/organization-profile.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface OrganizationHandleOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}

export const organizationHandleRoutes: FastifyPluginCallbackZod<
    OrganizationHandleOptions
> = (api, { db, auth, baseImageServiceUrl, mediaOrigin }, done) => {
    const reader = (request: FastifyRequest) => ({
        displayLanguage: getRequestDisplayLanguage(request),
        baseImageServiceUrl,
        mediaOrigin,
    });
    api.post(
        "/directory",
        {
            schema: {
                security: [],
                tags: ["organization"],
                body: dto.organizationDirectoryRequest,
                response: { 200: dto.organizationDirectoryResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await organizationDirectory({
                reader: { ...reader(request), db: getReplicaDatabase(db) },
                ...request.body,
            });
        },
    );
    api.post(
        "/profile",
        {
            schema: {
                security: [],
                tags: ["organization"],
                body: organizationProfileRequest,
                response: { 200: organizationProfileResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await organizationProfile({
                reader: { ...reader(request), db },
                ...request.body,
            });
        },
    );
    api.post(
        "/handle/suggest",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationHandleState,
                response: { 200: dto.organizationHandleState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            await auth.requireAuthenticatedUserId(request);
            return await suggestOrganizationHandle({ db, ...request.body });
        },
    );
    api.post(
        "/handle/get",
        {
            schema: {
                tags: ["organization"],
                body: dto.readOrganizationHandleRequest,
                response: { 200: dto.organizationHandleState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageOrganizationHandle({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    api.post(
        "/handle/update",
        {
            schema: {
                tags: ["organization"],
                body: dto.changeOrganizationHandleRequest,
                response: { 200: dto.organizationHandleState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await manageOrganizationHandle({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                organizationSlugId: request.body.organizationSlugId,
                change: request.body,
            });
        },
    );
    done();
};
