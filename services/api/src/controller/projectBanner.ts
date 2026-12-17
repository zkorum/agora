import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { readManagedImageMultipart } from "@/service/managedImageMultipart.js";
import type { createProjectBannerEditor } from "@/service/projectBanner.js";
import { uploadOrganizationImageResponse } from "@/shared/types/organization-profile.js";
import * as dto from "@/shared/types/project-banner.js";
import type { RequestAuthentication } from "./request.js";

interface ProjectBannerOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    editor: ReturnType<typeof createProjectBannerEditor>;
}

export const projectBannerRoutes: FastifyPluginCallbackZod<
    ProjectBannerOptions
> = (api, { auth, editor }, done) => {
    const uploadActors = new WeakMap<FastifyRequest, string>();
    api.post(
        "/read",
        {
            schema: {
                tags: ["project"],
                body: dto.readProjectBannerRequest,
                response: { 200: dto.projectBannerEditState },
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
        "/upload",
        {
            schema: {
                tags: ["project"],
                consumes: ["multipart/form-data"],
                body: dto.uploadProjectBannerRequest,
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
        "/save",
        {
            schema: {
                tags: ["project"],
                body: dto.saveProjectBannerRequest,
                response: { 200: dto.projectBannerEditState },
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
