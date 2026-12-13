import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { createManagedOrganization } from "@/service/managedOrganizationCreation.js";
import { getManagementAccess } from "@/service/organizationAuthorization.js";
import { Dto } from "@/shared/types/dto.js";
import {
    createManagedOrganizationRequest,
    createManagedOrganizationResponse,
} from "@/shared/types/organization-creation.js";
import type { RequestAuthentication } from "./request.js";

interface ManagementOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
}

export const managementRoutes: FastifyPluginCallbackZod<ManagementOptions> = (
    api,
    { db, auth },
    done,
) => {
    api.post(
        "/management/access",
        { schema: { response: { 200: Dto.getManagementAccessResponse } } },
        async (request) =>
            await getManagementAccess({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
            }),
    );

    api.post(
        "/organization/management/create",
        {
            schema: {
                tags: ["organization"],
                body: createManagedOrganizationRequest,
                response: { 200: createManagedOrganizationResponse },
            },
        },
        async (request, reply) => {
            reply.header("Cache-Control", "private, no-store");
            return await createManagedOrganization({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            });
        },
    );
    done();
};
