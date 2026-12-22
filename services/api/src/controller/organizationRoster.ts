import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    changeOrganizationMemberRole,
    getOrganizationMembershipStatus,
    listOrganizationMemberRoster,
    listRosterOrganizationMemberships,
    removeOrganizationMember,
} from "@/service/organizationMemberRoster.js";
import {
    checkOrganizationInvitationEmail,
    createOrganizationInvitation,
    getOrganizationInvitationReview,
    listPendingOrganizationInvitations,
    listRecipientOrganizationInvitations,
    respondToOrganizationInvitation,
    resolveOrganizationInvitationStatus,
} from "@/service/organizationInvitations.js";
import * as dto from "@/shared/types/organization-roster.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface OrganizationRosterOptions {
    db: PostgresJsDatabase;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    checkInvitationDeliverability?: (
        email: string,
    ) => Promise<dto.OrganizationInvitationEmailCheck>;
}

export const organizationRosterRoutes: FastifyPluginCallbackZod<
    OrganizationRosterOptions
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
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "private, no-store");
        next();
    });

    api.post(
        "/invitations/received",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationReceivedInvitationsRequest,
                response: { 200: dto.organizationReceivedInvitationsResponse },
            },
        },
        async (request) => {
            const pending = await listRecipientOrganizationInvitations({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            });
            return {
                invitations: pending.map(
                    ({
                        invitationSlugId,
                        organizationName,
                        role,
                        createdAt,
                        expiresAt,
                    }) => ({
                        invitationSlugId,
                        organizationName,
                        role,
                        createdAt: createdAt.toISOString(),
                        expiresAt: expiresAt.toISOString(),
                    }),
                ),
            };
        },
    );
    api.post(
        "/invitations/review",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationInvitationReviewRequest,
                response: { 200: dto.organizationInvitationReviewResponse },
            },
        },
        async (request) => {
            const review = await getOrganizationInvitationReview({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                invitationId: request.body.invitationReference,
                displayLanguage: getRequestDisplayLanguage(request),
            });
            if (review.status === "unavailable") return review;
            if (review.status === "accepted")
                return {
                    status: review.status,
                    invitationSlugId: review.invitationSlugId,
                    organizationSlugId: review.organizationSlugId,
                };
            const {
                status,
                invitationSlugId,
                organizationName,
                email,
                role,
                expiresAt,
            } = review;
            return {
                status,
                invitationSlugId,
                organizationName,
                email,
                role,
                expiresAt: expiresAt.toISOString(),
            };
        },
    );
    api.post(
        "/invitations/respond",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationInvitationRespondRequest,
                response: { 200: dto.organizationInvitationRespondResponse },
            },
        },
        async (request, reply) => {
            const { decision, invitationSlugId } = request.body;
            await respondToOrganizationInvitation({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                invitationId: invitationSlugId,
                decision,
            });
            return await reply.send({
                status: decision === "accept" ? "accepted" : "declined",
            });
        },
    );
    api.post(
        "/memberships/list",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationMembershipsRequest,
                response: { 200: dto.organizationMembershipsResponse },
            },
        },
        async (request) =>
            await listRosterOrganizationMemberships({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                baseImageServiceUrl,
                mediaOrigin,
            }),
    );
    api.post(
        "/memberships/status",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationRosterRequest,
                response: { 200: dto.organizationMembershipStatusResponse },
            },
        },
        async (request) =>
            await getOrganizationMembershipStatus({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/members/get",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationRosterRequest,
                response: { 200: dto.organizationRosterResponse },
            },
        },
        async (request) =>
            await listOrganizationMemberRoster({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );
    api.post(
        "/invitations/pending",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationRosterRequest,
                response: { 200: dto.organizationPendingInvitationsResponse },
            },
        },
        async (request) => {
            const pending = await listPendingOrganizationInvitations({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            return {
                invitations: pending.map(
                    ({ invitationSlugId, email, role, expiresAt }) => ({
                        invitationSlugId,
                        email,
                        role,
                        expiresAt: expiresAt.toISOString(),
                    }),
                ),
            };
        },
    );
    api.post(
        "/invitations/check-email",
        {
            config: {
                rateLimit: {
                    max: 30,
                    timeWindow: 60_000,
                    groupId: "organization-invitation-email",
                },
            },
            schema: {
                tags: ["organization"],
                body: dto.organizationInvitationEmailCheckRequest,
                response: { 200: dto.organizationInvitationEmailCheckResponse },
            },
        },
        async (request) =>
            await checkOrganizationInvitationEmail({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
                checkDeliverability: checkInvitationDeliverability,
            }),
    );
    api.post(
        "/invitations/create",
        {
            config: {
                rateLimit: {
                    max: 30,
                    timeWindow: 60_000,
                    groupId: "organization-invitation-email",
                },
            },
            schema: {
                tags: ["organization"],
                body: dto.organizationInvitationCreateRequest,
                response: {
                    200: dto.organizationPendingInvitation,
                    422: dto.organizationInvitationEmailRejected,
                },
            },
        },
        async (request, reply) => {
            const userId = await auth.requireAuthenticatedUserId(request);
            const { status } = await checkOrganizationInvitationEmail({
                db,
                userId,
                ...request.body,
                checkDeliverability: checkInvitationDeliverability,
            });
            if (status !== "allowed")
                return await reply.code(422).send({ status });
            const { invitationSlugId, email, role, expiresAt } =
                await createOrganizationInvitation({
                    db,
                    userId,
                    ...request.body,
                });
            return {
                invitationSlugId,
                email,
                role,
                expiresAt: expiresAt.toISOString(),
            };
        },
    );
    api.post(
        "/members/change-role",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationRoleChangeRequest,
                response: {
                    200: dto.organizationRoleChangeResponse,
                    409: dto.organizationRoleChangeConflict,
                },
            },
        },
        async (request, reply) => {
            const result = await changeOrganizationMemberRole({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if ("reason" in result)
                return await reply.code(409).send({ reason: result.reason });
            return await reply.code(200).send(result);
        },
    );
    api.post(
        "/members/remove",
        {
            schema: {
                tags: ["organization"],
                body: dto.organizationMemberRemovalRequest,
                response: {
                    200: dto.organizationMemberRemovalResponse,
                    409: dto.organizationRoleChangeConflict,
                },
            },
        },
        async (request, reply) => {
            const result = await removeOrganizationMember({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            });
            if ("reason" in result)
                return await reply.code(409).send({ reason: result.reason });
            return await reply.code(200).send(result);
        },
    );
    for (const action of ["revoke", "status"] as const) {
        api.post(
            `/invitations/${action}`,
            {
                schema: {
                    tags: ["organization"],
                    body: dto.organizationInvitationTarget,
                    response: { 200: dto.organizationInvitationStatusResponse },
                },
            },
            async (request) =>
                await resolveOrganizationInvitationStatus({
                    db,
                    userId: await auth.requireAuthenticatedUserId(request),
                    action,
                    ...request.body,
                }),
        );
    }
    done();
};
