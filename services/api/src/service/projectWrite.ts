import type { z } from "zod";
import type { ValkeyRef } from "./valkeyRef.js";
import { wakeTranslationWorker } from "./translationWakeup.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import type {
    CreateProjectRequest,
    CreateProjectResponse,
    Dto,
    UpdateProjectLanguageSettingsRequest,
    UpdateProjectLanguageSettingsResponse,
} from "@/shared/types/dto.js";
import {
    createProject,
    saveManagedProjectDefaults,
    saveProjectManagementSettings,
    updateProjectLanguageSettings,
} from "./administrator/project.js";
import { isSiteOrgAdminAccount } from "./authUtil.js";
import { createManagedProject } from "./managedProjectCreation.js";
import { requireProjectCreation } from "./organizationAuthorization.js";
import type { ProjectOwnershipDatabase } from "./projectOwnership.js";

interface ProjectWrite<T> {
    userId: string;
    request: T;
}

export function createProjectWriteService({
    db,
    queueValkeyRef,
    googleCloudCredentials,
    enqueueTranslationWork,
}: {
    db: ProjectOwnershipDatabase;
    queueValkeyRef?: ValkeyRef;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
}) {
    const scheduleTranslations = (workIds: number[]) =>
        wakeTranslationWorker({ workIds, enqueueTranslationWork });

    async function createManaged(
        input: ProjectWrite<z.infer<typeof Dto.createManagedProjectRequest>>,
    ) {
        const result = await createManagedProject({
            db,
            googleCloudCredentials,
            ...input,
        });
        await scheduleTranslations(result.eagerContentTranslationWorkIds);
        return { projectSlugId: result.projectSlugId };
    }

    async function create({
        userId,
        request,
    }: ProjectWrite<CreateProjectRequest>): Promise<CreateProjectResponse> {
        if (
            !(await isSiteOrgAdminAccount({
                db: getPrimaryDatabase(db),
                userId,
            }))
        )
            await requireProjectCreation({
                db,
                userId,
                ownerOrganizationSlugs: request.ownerOrganizationSlugs,
            });
        const result = await createProject({
            db,
            userId,
            data: request,
            googleCloudCredentials,
        });
        if (!result.success) return result;
        await scheduleTranslations(result.eagerContentTranslationWorkIds);
        return {
            success: true,
            projectId: result.projectId,
            projectSlug: result.projectSlug,
        };
    }

    async function updateLanguageSettings({
        userId,
        request,
    }: ProjectWrite<UpdateProjectLanguageSettingsRequest>): Promise<UpdateProjectLanguageSettingsResponse> {
        const result = await updateProjectLanguageSettings({
            db,
            userId,
            data: request,
            googleCloudCredentials,
        });
        if (!result.success) return result;
        await scheduleTranslations(result.eagerContentTranslationWorkIds);
        return { success: true };
    }

    const settings = { db, googleCloudCredentials, enqueueTranslationWork };
    return {
        create,
        createManaged,
        updateLanguageSettings,
        saveSettings: (
            input: ProjectWrite<
                z.infer<typeof Dto.saveProjectManagementSettingsRequest>
            >,
        ) =>
            saveProjectManagementSettings({
                ...settings,
                ...input,
                valkey: queueValkeyRef?.current,
            }),
        saveDefaults: (
            input: ProjectWrite<
                z.infer<typeof Dto.saveManagedProjectDefaultsRequest>
            >,
        ) => saveManagedProjectDefaults({ ...settings, ...input }),
    };
}
