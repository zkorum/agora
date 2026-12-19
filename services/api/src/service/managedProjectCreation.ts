import { randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import type { z } from "zod";
import type { Dto } from "@/shared/types/dto.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { createProject } from "./administrator/project.js";
import { requireProjectCreation } from "./organizationAuthorization.js";
import type { ProjectOwnershipDatabase } from "./projectOwnership.js";

export async function createManagedProject({
    db,
    userId,
    request,
    googleCloudCredentials,
}: {
    db: ProjectOwnershipDatabase;
    userId: string;
    request: z.infer<typeof Dto.createManagedProjectRequest>;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
}) {
    const owners = await requireProjectCreation({
        db,
        userId,
        ownerOrganizationSlugIds: request.ownerOrganizationSlugIds,
    });
    if (
        request.emailUpdates.enabled &&
        request.participationMode !== "email_verification"
    )
        throw httpErrors.badRequest("Email updates require email verification");

    const result = await createProject({
        db,
        userId,
        googleCloudCredentials,
        data: {
            projectSlug: `project-${randomUUID()}`,
            projectTitle: request.projectTitle,
            body: request.body,
            participationMode: request.participationMode,
            directoryVisibility: "unlisted",
            ownerOrganizationSlugs: owners.map((owner) => owner.slug),
            bannerIsFullPath: false,
            attributions: [],
            languageSettings: request.languageSettings,
            contentLocalizations: [],
            contact: request.emailUpdates.enabled
                ? {
                      email: request.emailUpdates.contactEmail,
                      isFullImagePath: false,
                  }
                : undefined,
        },
        management: {
            organizations: owners,
            projectSlugId: request.projectSlugId,
            enableEmailUpdates: request.emailUpdates.enabled,
        },
    });
    if (!result.success) {
        throw httpErrors.conflict("Project creation could not be completed");
    }
    return result;
}
