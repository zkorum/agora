import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import type { createOrganizationDeletion } from "@/service/organizationDeletion.js";
import * as dto from "@/shared/types/organization-deletion.js";
import type { RequestAuthentication } from "./request.js";

interface OrganizationDeletionOptions {
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    deletion: ReturnType<typeof createOrganizationDeletion>;
}

export const organizationDeletionRoutes: FastifyPluginCallbackZod<
    OrganizationDeletionOptions
> = (api, { auth, deletion }, done) => {
    api.post(
        "/review",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationDeletionRequest,
                response: { 200: dto.organizationDeletionReview },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await deletion.review({
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );

    api.post(
        "/confirm",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationDeletionProofRequest,
                response: { 200: dto.organizationDeletionConfirmation },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await deletion.confirm({
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );

    api.post(
        "/outcome",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationDeletionProofRequest,
                response: { 200: dto.organizationDeletionOutcome },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await deletion.outcome({
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
        },
    );
    done();
};
