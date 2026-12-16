import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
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
    // Browser image elements require GET; this serves only the image bytes.
    api.get<{ Params: { assetSlugId: string } }>(
        "/media/images/:assetSlugId",
        {
            schema: { hide: true },
        },
        async (request, reply) => {
            const id = dto.mediaAssetSlugId.safeParse(
                request.params.assetSlugId,
            );
            const asset = id.success
                ? await media.published(id.data)
                : undefined;
            if (!asset || !id.success) {
                reply.header("Cache-Control", "no-store");
                throw api.httpErrors.notFound();
            }
            const etag = `"${id.data}"`;
            reply.header("Cache-Control", "no-cache").header("ETag", etag);
            if (request.headers["if-none-match"] === etag)
                return reply.code(304).send();
            return reply
                .type(asset.contentType)
                .header("X-Content-Type-Options", "nosniff")
                .send(await asset.load());
        },
    );
    done();
};
