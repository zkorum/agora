import { httpErrors } from "@fastify/sensible";
import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { organizationRoleHasCapability } from "@/shared/organizationAccess.js";
import { projectOwnerPreferenceTable } from "@/shared-backend/schema.js";
import { organizationsWithCapability } from "./organizationAuthorization.js";
import {
    organizationIdentities,
    type OrganizationDisplay,
} from "./managedOrganizationIdentities.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}

async function readProjectOwnerOptions({
    scope,
    listedOnly,
}: {
    scope: AccountScope;
    listedOnly: boolean;
}) {
    const owner = organizationsWithCapability({
        ...scope,
        capability: "project_create",
        listedOnly,
    }).as("eligible_owner");
    return await getPrimaryDatabase(scope.db)
        .select({
            organizationId: owner.id,
            organizationSlugId: owner.organizationSlugId,
            role: owner.role,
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
}

/** These are personal membership choices, never public credits or an account switch. */
export async function getProjectOwnerPreference(scope: AccountScope) {
    const options = await readProjectOwnerOptions({ scope, listedOnly: true });
    const preferred = options.find(
        (row) => row.organizationId === row.preferredOrganizationId,
    );
    return {
        organizations: options.map(({ slug, name }) => ({ slug, name })),
        preferredOrganizationSlug: preferred?.slug,
        defaultOrganizationSlug: (preferred ?? options.at(0))?.slug,
    };
}

export async function getManagedProjectCreationOptions(
    scope: AccountScope & OrganizationDisplay,
) {
    const options = await readProjectOwnerOptions({ scope, listedOnly: false });
    const identities = await organizationIdentities({
        ...scope,
        db: getPrimaryDatabase(scope.db),
        organizationIds: options.map((row) => row.organizationId),
    });
    const preferred = options.find(
        (row) => row.preferredOrganizationId === row.organizationId,
    );
    return {
        organizations: options.map(
            ({ organizationId, organizationSlugId, name, role }) => ({
                ...(identities.get(organizationId) ?? {
                    organizationSlugId,
                    name,
                }),
                canManageOwners: organizationRoleHasCapability({
                    role,
                    capability: "project_manage_owner_organizations",
                }),
            }),
        ),
        defaultOwnerOrganizationSlugId: (preferred ?? options.at(0))
            ?.organizationSlugId,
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
    await saveEligibleOwner({
        db: primary,
        userId,
        organizationSlug,
        listedOnly: true,
    });
}

export async function getManagedProjectOwnerPreference(scope: AccountScope) {
    const owner = organizationsWithCapability({
        ...scope,
        capability: "project_create",
    }).as("eligible_owner");
    const saved = await getPrimaryDatabase(scope.db)
        .select({ preferredOrganizationSlugId: owner.organizationSlugId })
        .from(owner)
        .innerJoin(
            projectOwnerPreferenceTable,
            and(
                eq(projectOwnerPreferenceTable.userId, owner.userId),
                eq(projectOwnerPreferenceTable.organizationId, owner.id),
            ),
        );
    return {
        preferredOrganizationSlugId: saved.at(0)?.preferredOrganizationSlugId,
    };
}

export async function setManagedProjectOwnerPreference(
    scope: AccountScope & { organizationSlugId: string },
) {
    await saveEligibleOwner(scope);
    return { preferredOrganizationSlugId: scope.organizationSlugId };
}

async function saveEligibleOwner(
    scope: AccountScope &
        (
            | { organizationSlugId: string }
            | { organizationSlug: string; listedOnly: true }
        ),
) {
    const primary = getPrimaryDatabase(scope.db);
    const owner = organizationsWithCapability({
        ...scope,
        capability: "project_create",
    }).as("eligible_owner");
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
