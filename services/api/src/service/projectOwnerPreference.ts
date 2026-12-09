import { httpErrors } from "@fastify/sensible";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { projectOwnerPreferenceTable } from "@/shared-backend/schema.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}

function projectOwners(scope: AccountScope & { organizationSlug?: string }) {
    return organizationsWithCapability({
        ...scope,
        capability: "project_create",
        listedOnly: true,
    }).as("eligible_owner");
}

/** These are personal membership choices, never public credits or an account switch. */
export async function getProjectOwnerPreference(scope: AccountScope) {
    const owner = projectOwners(scope);
    const options = await getPrimaryDatabase(scope.db)
        .select({
            organizationId: owner.id,
            slug: owner.slug,
            name: owner.name,
            preferredOrganizationId: projectOwnerPreferenceTable.organizationId,
        })
        .from(owner)
        .leftJoin(
            projectOwnerPreferenceTable,
            eq(projectOwnerPreferenceTable.userId, owner.userId),
        )
        .orderBy(asc(owner.createdAt), asc(owner.id));
    const preferred = options.find(
        (row) => row.organizationId === row.preferredOrganizationId,
    );
    return {
        organizations: options.map(({ slug, name }) => ({ slug, name })),
        preferredOrganizationSlug: preferred?.slug,
        defaultOrganizationSlug: (preferred ?? options.at(0))?.slug,
    };
}

export async function setProjectOwnerPreference({
    db,
    userId,
    organizationSlug,
}: AccountScope & { organizationSlug?: string }) {
    const primary = getPrimaryDatabase(db);
    if (organizationSlug === undefined) {
        await primary
            .update(projectOwnerPreferenceTable)
            .set({ organizationId: null })
            .where(eq(projectOwnerPreferenceTable.userId, userId));
        return;
    }
    const owner = projectOwners({ db: primary, userId, organizationSlug });
    const excluded = alias(projectOwnerPreferenceTable, "excluded");
    const saved = await primary
        .insert(projectOwnerPreferenceTable)
        .select(
            primary
                .select({ userId: owner.userId, organizationId: owner.id })
                .from(owner),
        )
        .onConflictDoUpdate({
            target: projectOwnerPreferenceTable.userId,
            set: { organizationId: excluded.organizationId },
        });
    if (!saved.count)
        throw httpErrors.forbidden(
            "Organization not available for project creation",
        );
}
