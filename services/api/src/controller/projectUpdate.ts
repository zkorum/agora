import type { FastifyRequest } from "fastify";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import {
    Dto,
    type UpdateProjectRequest,
    type UpdateProjectResponse,
} from "@/shared/types/dto.js";

interface ProjectUpdateOptions {
    requireProjectAccess: (params: {
        request: FastifyRequest;
        projectSlug: string;
        capability: "project_update";
        ownerOrganizationSlugs: readonly string[];
    }) => Promise<{ userId: string }>;
    update: (params: {
        userId: string;
        data: UpdateProjectRequest;
    }) => Promise<UpdateProjectResponse>;
}

export const projectUpdateRoutes: FastifyPluginCallbackZod<
    ProjectUpdateOptions
> = (api, { requireProjectAccess, update }, done) => {
    api.route({
        method: "POST",
        url: "/update",
        schema: {
            body: Dto.updateProjectRequest,
            response: {
                200: Dto.updateProjectResponse,
            },
        },
        handler: async (request) => {
            const { userId } = await requireProjectAccess({
                request,
                projectSlug: request.body.currentProjectSlug,
                capability: "project_update",
                ownerOrganizationSlugs: request.body.ownerOrganizationSlugs,
            });
            return await update({ userId, data: request.body });
        },
    });
    done();
};
