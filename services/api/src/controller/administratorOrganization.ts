import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { getAdministrableOrganizationIds } from "@/service/administrator/access.js";
import {
    addUserOrganizationMapping,
    createOrganization,
    getAllOrganizations,
    getOrganizationDetails,
    getOrganizationMembers,
    getOrganizationOptions,
    getOrganizationsByUsername,
    removeUserOrganizationMapping,
    updateOrganizationLocalization,
    updateOrganizationSlug,
} from "@/service/administrator/organization.js";
import {
    getAdminNoProjectEmailUpdates,
    updateAdminNoProjectEmailUpdates,
} from "@/service/administrator/organizationEmailUpdates.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { Dto } from "@/shared/types/dto.js";
import { nowZeroMs } from "@/shared/util.js";
import type { createManagementAccess } from "./managementAccess.js";
import type { RequestAuthentication } from "./request.js";

interface AdministratorOrganizationOptions extends Pick<
    ReturnType<typeof createManagementAccess>,
    | "requireOrganizationAccess"
    | "requireSiteOrgAdmin"
    | "refuseUnreviewedDeletion"
> {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    baseImageServiceUrl: string;
}

export const administratorOrganizationRoutes: FastifyPluginCallbackZod<
    AdministratorOrganizationOptions
> = (
    api,
    {
        db,
        auth,
        requireOrganizationAccess,
        requireSiteOrgAdmin,
        refuseUnreviewedDeletion,
        baseImageServiceUrl,
    },
    done,
) => {
    api.post(
        "/add-user-organization-mapping",
        { schema: { body: Dto.addUserOrganizationMappingRequest } },
        async (request) => {
            const { userId } = await requireOrganizationAccess({
                request,
                organizationSlug: request.body.organizationName,
                capability: "organization_manage_members",
            });
            await addUserOrganizationMapping({ db, userId, ...request.body });
        },
    );

    api.post(
        "/remove-user-organization-mapping",
        { schema: { body: Dto.removeUserOrganizationMappingRequest } },
        async (request) => {
            const { userId } = await requireOrganizationAccess({
                request,
                organizationSlug: request.body.organizationName,
                capability: "organization_manage_members",
            });
            await removeUserOrganizationMapping({
                db,
                userId,
                ...request.body,
            });
        },
    );

    api.post(
        "/get-organization-names-by-username",
        {
            schema: {
                body: Dto.getOrganizationsByUsernameRequest,
                response: { 200: Dto.getOrganizationsByUsernameResponse },
            },
        },
        async (request) => {
            await requireSiteOrgAdmin(request);
            return await getOrganizationsByUsername({
                db,
                username: request.body.username,
                baseImageServiceUrl,
            });
        },
    );

    api.post(
        "/get-members",
        {
            schema: {
                body: Dto.getOrganizationMembersRequest,
                response: { 200: Dto.getOrganizationMembersResponse },
            },
        },
        async (request) => {
            const { organizationName } = request.body;
            await requireOrganizationAccess({
                request,
                organizationSlug: organizationName,
                capability: "organization_manage_members",
            });
            return await getOrganizationMembers({ db, organizationName });
        },
    );

    api.post(
        "/get-all-organizations",
        { schema: { response: { 200: Dto.getAllOrganizationsResponse } } },
        async (request) => {
            const organizationIds = await getAdministrableOrganizationIds({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                capability: "organization_manage_profile",
            });
            return await getAllOrganizations({
                db,
                baseImageServiceUrl,
                organizationIds,
            });
        },
    );

    api.post(
        "/get-organization-options",
        { schema: { response: { 200: Dto.getOrganizationOptionsResponse } } },
        async (request) => {
            const organizationIds = await getAdministrableOrganizationIds({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                capability: "organization_manage_profile",
            });
            return await getOrganizationOptions({ db, organizationIds });
        },
    );

    api.post(
        "/get-project-owner-options",
        { schema: { response: { 200: Dto.getOrganizationOptionsResponse } } },
        async (request) => {
            const organizationIds = await getAdministrableOrganizationIds({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                capability: "project_create",
            });
            return await getOrganizationOptions({ db, organizationIds });
        },
    );

    api.post(
        "/get-organization-details",
        {
            schema: {
                body: Dto.getOrganizationDetailsRequest,
                response: { 200: Dto.getOrganizationDetailsResponse },
            },
        },
        async (request) => {
            const { organizationSlug } = request.body;
            const { permissions } = await requireOrganizationAccess({
                request,
                organizationSlug,
                capability: "organization_manage_profile",
            });
            const details = await getOrganizationDetails({
                db,
                baseImageServiceUrl,
                organizationSlug,
            });
            return { ...details, permissions };
        },
    );

    api.post(
        "/no-project-email-updates/get",
        {
            schema: {
                body: Dto.getAdminNoProjectEmailUpdatesRequest,
                response: { 200: Dto.getAdminNoProjectEmailUpdatesResponse },
            },
        },
        async (request) => {
            const { organizationSlug } = request.body;
            await requireOrganizationAccess({
                request,
                organizationSlug,
                capability: "conversation_email_update",
            });
            return await getAdminNoProjectEmailUpdates({
                db: getPrimaryDatabase(db),
                organizationSlug,
            });
        },
    );

    api.post(
        "/no-project-email-updates/update",
        {
            schema: {
                body: Dto.updateAdminNoProjectEmailUpdatesRequest,
                response: { 200: Dto.updateAdminNoProjectEmailUpdatesResponse },
            },
        },
        async (request) => {
            const { userId } = await requireOrganizationAccess({
                request,
                organizationSlug: request.body.organizationSlug,
                capability: "conversation_email_update",
            });
            return await updateAdminNoProjectEmailUpdates({
                db,
                userId,
                request: request.body,
                now: nowZeroMs(),
            });
        },
    );

    api.post(
        "/create-organization",
        { schema: { body: Dto.createOrganizationRequest } },
        async (request) => {
            const adminUserId = await requireSiteOrgAdmin(request);
            await createOrganization({
                db,
                adminUserId,
                ...request.body,
                imagePath: request.body.imagePath,
                websiteUrl: request.body.websiteUrl,
            });
        },
    );

    api.post(
        "/localization/update",
        {
            schema: {
                body: Dto.updateOrganizationLocalizationRequest,
                response: { 200: Dto.updateOrganizationLocalizationResponse },
            },
        },
        async (request) => {
            await requireOrganizationAccess({
                request,
                organizationSlug: request.body.organizationSlug,
                capability: "organization_manage_profile",
            });
            return await updateOrganizationLocalization({
                db,
                data: request.body,
            });
        },
    );

    api.post(
        "/slug/update",
        {
            schema: {
                body: Dto.updateOrganizationSlugRequest,
                response: { 200: Dto.updateOrganizationSlugResponse },
            },
        },
        async (request) => {
            await requireOrganizationAccess({
                request,
                organizationSlug: request.body.currentOrganizationSlug,
                capability: "organization_manage_profile",
            });
            return await updateOrganizationSlug({ db, ...request.body });
        },
    );

    api.post(
        "/delete-organization",
        { schema: { body: Dto.deleteOrganizationRequest } },
        refuseUnreviewedDeletion,
    );
    done();
};
