import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { managedImageVariants } from "@/shared-backend/managedImageStorage.js";
import { readManagedImageMultipart } from "@/service/managedImageMultipart.js";
import type { createManagedMedia } from "@/service/managedMedia.js";
import type { createOrganizationProfileEditor } from "@/service/organizationProfile.js";
import { readOrganizationHandleRequest } from "@/shared/types/organization-handles.js";
import * as dto from "@/shared/types/organization-profile.js";
import type { RequestAuthentication } from "./request.js";

interface OrganizationProfileOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    editor: ReturnType<typeof createOrganizationProfileEditor>;
    media: ReturnType<typeof createManagedMedia>;
}

export const organizationProfileRoutes: FastifyPluginCallbackZod<
    OrganizationProfileOptions
> = (api, { auth, editor, media }, done) => {
    const uploadActors = new WeakMap<FastifyRequest, string>();
    api.post(
        "/organization/profile/edit/get",
        {
            schema: {
                tags: ["organization"],
                body: readOrganizationHandleRequest,
                response: { 200: dto.organizationProfileEditState },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await editor.get({
                ...request.body,
                userId: await auth.requireAuthenticatedUserId(request),
            });
        },
    );
    api.post(
        "/organization/profile/edit/save",
        {
            schema: {
                tags: ["organization"],
                body: dto.saveOrganizationProfileRequest,
                response: { 200: dto.organizationProfileEditState },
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
    api.post(
        "/organization/profile/edit/upload",
        {
            schema: {
                tags: ["organization"],
                consumes: ["multipart/form-data"],
                body: dto.uploadOrganizationImageRequest,
                response: { 200: dto.uploadOrganizationImageResponse },
            },
            config: {
                rateLimit: {
                    hook: "onRequest",
                    max: 12,
                    timeWindow: "1 minute",
                },
            },
            // Authenticate before buffering multipart input. Parse here so the
            // route's normal Zod validator and OpenAPI share the same DTO.
            preValidation: async (request: FastifyRequest) => {
                const userId = await auth.requireAuthenticatedUserId(request);
                request.body = await readManagedImageMultipart({
                    request,
                    scopeField: "organizationSlugId",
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
    const imageParams = z.object({
        assetSlugId: dto.mediaAssetSlugId,
        variant: z.enum(managedImageVariants).optional(),
    });
    api.get<{ Params: { assetSlugId: string; variant?: string } }>(
        "/media/images/:assetSlugId/:variant?",
        {
            schema: { hide: true },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "no-store");
            const params = imageParams.safeParse(request.params);
            if (!params.success) throw api.httpErrors.notFound();
            const { assetSlugId } = params.data;
            const asset = await media.published(params.data);
            if (!asset) throw api.httpErrors.notFound();
            const { variant } = asset;
            const etag = variant
                ? `"${assetSlugId}.${variant}"`
                : `"${assetSlugId}"`;
            reply.header("Cache-Control", "no-cache").header("ETag", etag);
            if (request.headers["if-none-match"] === etag)
                return reply.code(304).send();
            const image = await asset.load();
            if (image.variant !== variant) {
                reply.removeHeader("ETag");
                reply.header("Cache-Control", "no-store");
            }
            return reply
                .type(asset.contentType)
                .header("X-Content-Type-Options", "nosniff")
                .send(image.buffer);
        },
    );
    done();
};
