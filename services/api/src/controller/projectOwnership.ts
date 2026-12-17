import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    changeManagedProjectOwnership,
    listManagedIncomingOwnershipInvitations,
    readManagedProjectOwnership,
    readProjectOwnershipCancellation,
    respondToProjectOwnershipInvitation,
    reviewManagedProjectOwnership,
    searchManagedProjectOwnership,
    sendManagedOwnershipEmail,
} from "@/service/projectOwnershipInvitations.js";
import {
    organizationInvitationEmailRejected,
    type OrganizationInvitationEmailCheck,
} from "@/shared/types/organization-roster.js";
import * as dto from "@/shared/types/project-ownership.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ProjectOwnershipOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    checkInvitationDeliverability?: (
        address: string,
    ) => Promise<OrganizationInvitationEmailCheck>;
}

export const projectOwnershipRoutes: FastifyPluginCallbackZod<
    ProjectOwnershipOptions
> = (
    api,
    {
        db,
        auth,
        baseImageServiceUrl,
        mediaOrigin,
        checkInvitationDeliverability,
    },
    done,
) => {
    const tags = ["project"];
    const scope = async (request: FastifyRequest) => ({
        db,
        baseImageServiceUrl,
        mediaOrigin,
        userId: await auth.requireAuthenticatedUserId(request),
        displayLanguage: getRequestDisplayLanguage(request),
    });

    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "private, no-store");
        next();
    });

    api.post(
        "/read",
        {
            schema: {
                tags,
                body: dto.projectOwnershipReadRequest,
                response: { 200: dto.projectOwnershipReadResponse },
            },
        },
        async (request) =>
            await readManagedProjectOwnership({
                ...(await scope(request)),
                ...request.body,
            }),
    );
    api.post(
        "/search",
        {
            schema: {
                tags,
                body: dto.projectOwnershipSearchRequest,
                response: { 200: dto.projectOwnershipSearchResponse },
            },
        },
        async (request) =>
            await searchManagedProjectOwnership({
                ...(await scope(request)),
                ...request.body,
            }),
    );
    api.post(
        "/change",
        {
            schema: {
                tags,
                body: dto.projectOwnershipChangeRequest,
                response: { 200: dto.projectOwnershipChangeResponse },
            },
        },
        async (request) =>
            await changeManagedProjectOwnership({
                ...(await scope(request)),
                ...request.body,
            }),
    );
    api.post(
        "/email",
        {
            config: {
                rateLimit: {
                    max: 30,
                    timeWindow: 60_000,
                    groupId: "organization-invitation-email",
                },
            },
            schema: {
                tags,
                body: dto.projectOwnershipEmailRequest,
                response: {
                    200: dto.projectOwnershipEmailResponse,
                    422: organizationInvitationEmailRejected,
                },
            },
        },
        async (request, reply) => {
            const result = await sendManagedOwnershipEmail({
                ...(await scope(request)),
                ...request.body,
                checkDeliverability: checkInvitationDeliverability,
            });
            return result.status === "pending"
                ? result
                : reply.code(422).send(result);
        },
    );
    api.post(
        "/incoming",
        {
            schema: {
                tags,
                body: dto.projectOwnershipIncomingRequest,
                response: { 200: dto.projectOwnershipIncomingResponse },
            },
        },
        async (request) =>
            await listManagedIncomingOwnershipInvitations(await scope(request)),
    );
    api.post(
        "/review",
        {
            schema: {
                tags,
                body: dto.projectOwnershipReviewRequest,
                response: { 200: dto.projectOwnershipReviewResponse },
            },
        },
        async (request) =>
            await reviewManagedProjectOwnership({
                ...(await scope(request)),
                ...request.body,
            }),
    );
    api.post(
        "/cancellation",
        {
            schema: {
                tags,
                body: dto.projectOwnershipCancellationRequest,
                response: { 200: dto.projectOwnershipCancellationResponse },
            },
        },
        async (request) =>
            await readProjectOwnershipCancellation({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/decide",
        {
            schema: {
                tags,
                body: dto.projectOwnershipDecisionRequest,
                response: { 200: dto.projectOwnershipDecisionResponse },
            },
        },
        async (request) => {
            const { decision, invitationSlugId, targetSlugId } = request.body;
            const result = await respondToProjectOwnershipInvitation({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                invitationId: invitationSlugId,
                decision,
                targetSlugId,
            });
            return { status: result.status };
        },
    );
    done();
};
