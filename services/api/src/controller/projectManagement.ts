import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { FastifyPluginCallbackZod } from "fastify-type-provider-zod";
import { getProjectManagementSettings } from "@/service/administrator/project.js";
import {
    listProjectManagement,
    readProjectManagementSearch,
} from "@/service/projectManagement.js";
import {
    getManagedProjectCreationOptions,
    getManagedProjectOwnerPreference,
    setManagedProjectOwnerPreference,
} from "@/service/projectOwnerPreference.js";
import type { createProjectWriteService } from "@/service/projectWrite.js";
import {
    confirmWorkspaceDeletion,
    readWorkspaceDeletion,
} from "@/service/workspaceDeletion.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getRequestDisplayLanguage,
    type RequestAuthentication,
} from "./request.js";

interface ProjectManagementOptions {
    db: PostgresJsDatabase;
    auth: Pick<RequestAuthentication, "requireAuthenticatedUserId">;
    baseImageServiceUrl: string;
    mediaOrigin: string;
    discard: Parameters<typeof confirmWorkspaceDeletion>[0]["discard"];
    projectWrite: Pick<
        ReturnType<typeof createProjectWriteService>,
        "createManaged" | "saveSettings"
    >;
}

export const projectManagementRoutes: FastifyPluginCallbackZod<
    ProjectManagementOptions
> = (
    api,
    { db, auth, baseImageServiceUrl, mediaOrigin, discard, projectWrite },
    done,
) => {
    api.addHook("preHandler", (_request, reply, next) => {
        reply.header("Cache-Control", "private, no-store");
        next();
    });

    api.post(
        "/list",
        {
            schema: {
                tags: ["project"],
                body: Dto.listProjectManagementRequest,
                response: { 200: Dto.listProjectManagementResponse },
            },
        },
        async (request) =>
            await listProjectManagement({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                baseImageServiceUrl,
                mediaOrigin,
            }),
    );

    api.post(
        "/search",
        {
            schema: {
                tags: ["project"],
                body: Dto.listProjectManagementRequest,
                response: { 200: Dto.projectManagementSearchResponse },
            },
        },
        async (request) =>
            await readProjectManagementSearch({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/create-options",
        {
            schema: {
                tags: ["project"],
                body: Dto.listProjectManagementRequest,
                response: { 200: Dto.projectManagementCreationOptionsResponse },
            },
        },
        async (request) =>
            await getManagedProjectCreationOptions({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                displayLanguage: getRequestDisplayLanguage(request),
                baseImageServiceUrl,
                mediaOrigin,
            }),
    );

    api.post(
        "/owner-preference/get",
        {
            schema: {
                tags: ["project"],
                body: Dto.listProjectManagementRequest,
                response: { 200: Dto.getManagedProjectOwnerPreferenceResponse },
            },
        },
        async (request) =>
            await getManagedProjectOwnerPreference({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
            }),
    );

    api.post(
        "/owner-preference/set",
        {
            schema: {
                tags: ["project"],
                body: Dto.setManagedProjectOwnerPreferenceRequest,
                response: { 200: Dto.setManagedProjectOwnerPreferenceResponse },
            },
        },
        async (request) =>
            await setManagedProjectOwnerPreference({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );

    api.post(
        "/create",
        {
            schema: {
                tags: ["project"],
                body: Dto.createManagedProjectRequest,
                response: { 200: Dto.createManagedProjectResponse },
            },
        },
        async (request) =>
            await projectWrite.createManaged({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );

    api.post(
        "/settings/get",
        {
            schema: {
                tags: ["project"],
                body: Dto.getProjectManagementSettingsRequest,
                response: { 200: Dto.projectManagementSettings },
            },
        },
        async (request) =>
            await getProjectManagementSettings({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
            }),
    );

    api.post(
        "/settings/save",
        {
            schema: {
                tags: ["project"],
                body: Dto.saveProjectManagementSettingsRequest,
                response: { 200: Dto.projectManagementSettings },
            },
        },
        async (request) =>
            await projectWrite.saveSettings({
                userId: await auth.requireAuthenticatedUserId(request),
                request: request.body,
            }),
    );

    api.post(
        "/deletion/read",
        {
            schema: {
                tags: ["project"],
                body: Dto.workspaceDeletionRead,
                response: { 200: Dto.workspaceDeletionReview },
            },
        },
        async (request) =>
            await readWorkspaceDeletion({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
                displayLanguage: getRequestDisplayLanguage(request),
            }),
    );

    api.post(
        "/deletion/confirm",
        {
            schema: {
                tags: ["project"],
                body: Dto.workspaceDeletionConfirm,
                response: { 200: Dto.workspaceDeletionResult },
            },
        },
        async (request) =>
            await confirmWorkspaceDeletion({
                db,
                userId: await auth.requireAuthenticatedUserId(request),
                ...request.body,
                displayLanguage: getRequestDisplayLanguage(request),
                discard,
            }),
    );
    done();
};
