import { type RequestAuthentication } from "@/controller/request.js";
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { type FastifyRequest } from "fastify";
import { isSiteOrgAdminAccount } from "@/service/authUtil.js";
import {
    authorizeOrganizationManagement,
    authorizeProjectManagement,
} from "@/service/organizationAuthorization.js";
import {
    type OrganizationAccessCapability,
    type ProjectCapability,
    type OrganizationManagementPermissions,
    type ProjectManagementPermissions,
} from "@/shared/organizationAccess.js";
import { httpErrors } from "@fastify/sensible";

export function createManagementAccess({
    db,
    auth,
}: {
    db: PostgresDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
}) {
    const { requireAuthenticatedUserId } = auth;
    async function requireSiteOrgAdmin(request: FastifyRequest) {
        const userId = await requireAuthenticatedUserId(request);
        if (!(await isSiteOrgAdminAccount({ db, userId })))
            throw httpErrors.unauthorized("User is not a site org admin");
        return userId;
    }
    // These legacy bodies identify a resource but cannot identify its reviewed state.
    async function refuseUnreviewedDeletion(
        request: FastifyRequest,
    ): Promise<never> {
        await requireAuthenticatedUserId(request);
        throw httpErrors.createError(428, "Deletion requires a current review");
    }

    async function requireOrganizationAccess({
        request,
        organizationSlug,
        capability,
    }: {
        request: FastifyRequest;
        organizationSlug: string;
        capability: OrganizationAccessCapability;
    }): Promise<{
        userId: string;
        permissions: OrganizationManagementPermissions;
    }> {
        const userId = await requireAuthenticatedUserId(request);
        return {
            userId,
            permissions: await authorizeOrganizationManagement({
                db,
                userId,
                organizationSlug,
                capability,
            }),
        };
    }

    async function requireProjectAccess({
        request,
        projectSlug,
        capability,
        ownerOrganizationSlugs,
    }: {
        request: FastifyRequest;
        projectSlug: string;
        capability: ProjectCapability;
        ownerOrganizationSlugs?: readonly string[];
    }): Promise<{ userId: string; permissions: ProjectManagementPermissions }> {
        const userId = await requireAuthenticatedUserId(request);
        return {
            userId,
            permissions: await authorizeProjectManagement({
                db,
                userId,
                projectSlug,
                capability,
                ownerOrganizationSlugs,
            }),
        };
    }

    return {
        requireOrganizationAccess,
        requireProjectAccess,
        requireSiteOrgAdmin,
        refuseUnreviewedDeletion,
    };
}
