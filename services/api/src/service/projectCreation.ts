import { httpErrors } from "@fastify/sensible";
import { eq } from "drizzle-orm";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import {
    projectTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
} from "@/shared-backend/schema.js";

/** Callers establish and lock eligible owners before creating the project. */
export async function insertOwnedProject({
    tx,
    project,
    content,
    ownerOrganizationIds,
}: {
    tx: PostgresTransaction;
    project: typeof projectTable.$inferInsert;
    content: Omit<
        typeof projectContentTable.$inferInsert,
        "projectId" | "title"
    >;
    ownerOrganizationIds: readonly number[];
}) {
    if (!ownerOrganizationIds.length)
        throw httpErrors.internalServerError("Missing project owner");
    const insertedProject = (
        await tx.insert(projectTable).values(project).returning({
            projectId: projectTable.id,
            projectManagementSlugId: projectTable.managementSlugId,
        })
    ).at(0);
    if (!insertedProject)
        throw httpErrors.internalServerError("Failed to create project");
    const { projectId } = insertedProject;
    const insertedContent = (
        await tx
            .insert(projectContentTable)
            .values({ ...content, projectId, title: project.title })
            .returning({
                contentId: projectContentTable.id,
                publicId: projectContentTable.publicId,
            })
    ).at(0);
    if (!insertedContent)
        throw httpErrors.internalServerError(
            "Failed to create project content",
        );
    await tx
        .update(projectTable)
        .set({ currentContentId: insertedContent.contentId })
        .where(eq(projectTable.id, projectId));
    await tx
        .insert(projectOrganizationOwnershipTable)
        .values(
            ownerOrganizationIds.map((organizationId) => ({
                projectId,
                organizationId,
            })),
        );
    return { insertedProject, insertedContent };
}
