import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { getAdministrableProjectIds } from "@/service/administrator/access.js";
import {
    getAllProjects,
    getProjectDetails,
    getProjectOptions,
    updateProjectExternalOrganizationLocalization,
    updateProjectSlug,
} from "@/service/administrator/project.js";
import { setProjectDirectoryVisibility } from "@/service/projectDirectoryVisibility.js";
import type { createProjectWriteService } from "@/service/projectWrite.js";
import { Dto } from "@/shared/types/dto.js";
import type { createManagementAccess } from "./managementAccess.js";
import type { RequestAuthentication } from "./request.js";

interface AdministratorProjectOptions extends Pick<
    ReturnType<typeof createManagementAccess>,
    "requireProjectAccess" | "requireSiteOrgAdmin" | "refuseUnreviewedDeletion"
> {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    projectWrite: Pick<
        ReturnType<typeof createProjectWriteService>,
        "create" | "updateLanguageSettings"
    >;
}

export const administratorProjectRoutes: FastifyPluginCallbackZod<
    AdministratorProjectOptions
> = (
    api,
    {
        db,
        auth,
        requireProjectAccess,
        requireSiteOrgAdmin,
        refuseUnreviewedDeletion,
        projectWrite,
    },
    done,
) => {
    async function getProjectIds(request: FastifyRequest) {
        return await getAdministrableProjectIds({
            db,
            userId: await auth.requireAuthenticatedUserId(request),
        });
    }

    api.post(
        "/get-all-projects",
        { schema: { response: { 200: Dto.getAllProjectsResponse } } },
        async (request) =>
            await getAllProjects({
                db,
                projectIds: await getProjectIds(request),
            }),
    );

    api.post(
        "/get-project-options",
        { schema: { response: { 200: Dto.getProjectOptionsResponse } } },
        async (request) =>
            await getProjectOptions({
                db,
                projectIds: await getProjectIds(request),
            }),
    );

    api.post(
        "/get-project-details",
        {
            schema: {
                body: Dto.getProjectDetailsRequest,
                response: { 200: Dto.getProjectDetailsResponse },
            },
        },
        async (request) => {
            const { projectSlug } = request.body;
            const { userId, permissions } = await requireProjectAccess({
                request,
                projectSlug,
                capability: "project_update",
            });
            const details = await getProjectDetails({
                db,
                userId,
                projectSlug,
            });
            return { ...details, permissions };
        },
    );

    api.post(
        "/create",
        {
            schema: {
                body: Dto.createProjectRequest,
                response: { 200: Dto.createProjectResponse },
            },
        },
        async (request) =>
            await projectWrite.create({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );

    api.post(
        "/language-settings/update",
        {
            schema: {
                body: Dto.updateProjectLanguageSettingsRequest,
                response: { 200: Dto.updateProjectLanguageSettingsResponse },
            },
        },
        async (request) => {
            const { userId } = await requireProjectAccess({
                request,
                projectSlug: request.body.projectSlug,
                capability: "project_update",
            });
            return await projectWrite.updateLanguageSettings({
                userId,
                request: request.body,
            });
        },
    );

    api.post(
        "/slug/update",
        {
            schema: {
                body: Dto.updateProjectSlugRequest,
                response: { 200: Dto.updateProjectSlugResponse },
            },
        },
        async (request) =>
            await updateProjectSlug({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                currentProjectSlug: request.body.currentProjectSlug,
                newProjectSlug: request.body.newProjectSlug,
            }),
    );

    api.post(
        "/directory-visibility/set",
        {
            schema: {
                body: Dto.setProjectDirectoryVisibilityRequest,
                response: { 200: Dto.setProjectDirectoryVisibilityResponse },
            },
        },
        async (request) =>
            await setProjectDirectoryVisibility({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );

    api.post(
        "/delete-project",
        { schema: { body: Dto.deleteProjectRequest } },
        refuseUnreviewedDeletion,
    );

    api.post(
        "/external-organization/localization/update",
        {
            schema: {
                body: Dto.updateProjectExternalOrganizationLocalizationRequest,
                response: {
                    200: Dto.updateProjectExternalOrganizationLocalizationResponse,
                },
            },
        },
        async (request) => {
            await requireSiteOrgAdmin(request);
            return await updateProjectExternalOrganizationLocalization({
                db,
                data: request.body,
            });
        },
    );
    done();
};
