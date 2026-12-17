import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { readManagedImageMultipart } from "@/service/managedImageMultipart.js";
import type { createProjectAttributionEditor } from "@/service/projectAttributions.js";
import { uploadOrganizationImageResponse } from "@/shared/types/organization-profile.js";
import * as dto from "@/shared/types/project-attributions.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ProjectAttributionOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    editor: ReturnType<typeof createProjectAttributionEditor>;
}

export const projectAttributionRoutes: FastifyPluginCallbackZod<
    ProjectAttributionOptions
> = (api, { auth, editor }, done) => {
    const uploadActors = new WeakMap<FastifyRequest, string>();
    api.post(
        "/upload",
        {
            schema: {
                tags: ["project"],
                consumes: ["multipart/form-data"],
                body: dto.uploadProjectAttributionImageRequest,
                response: { 200: uploadOrganizationImageResponse },
            },
            config: {
                rateLimit: {
                    hook: "onRequest",
                    max: 12,
                    timeWindow: "1 minute",
                },
            },
            async preValidation(request: FastifyRequest) {
                const userId = await auth.requireAuthenticatedUserId(request);
                request.body = await readManagedImageMultipart({
                    request,
                    scopeField: "projectSlugId",
                });
                uploadActors.set(request, userId);
            },
        },
        async (request, reply) => {
            const userId = uploadActors.get(request);
            if (!userId) throw api.httpErrors.unauthorized();
            reply.header("Cache-Control", "private, no-store");
            return await editor.upload({ ...request.body, userId });
        },
    );
    api.post(
        "/read",
        {
            schema: {
                tags: ["project"],
                body: dto.readProjectAttributionsRequest,
                response: { 200: dto.projectAttributionEditState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await editor.read({
                ...request.body,
                userId: await auth.requireAuthenticatedUserId(request),
            });
        },
    );
    api.post(
        "/organizations",
        {
            schema: {
                tags: ["project"],
                body: dto.searchProjectAttributionOrganizationsRequest,
                response: {
                    200: dto.searchProjectAttributionOrganizationsResponse,
                },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await editor.search({
                ...request.body,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            });
        },
    );
    api.post(
        "/save",
        {
            schema: {
                tags: ["project"],
                body: dto.saveProjectAttributionsRequest,
                response: { 200: dto.projectAttributionEditState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await editor.save({
                input: request.body,
                userId: await auth.requireAuthenticatedUserId(request),
            });
        },
    );
    done();
};
