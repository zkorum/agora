import { and, eq, exists, inArray, isNotNull, isNull } from "drizzle-orm";
import { legacyPublicationOrganization } from "./organizationProvisioning.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import {
    conversationDraftTable as draftTable,
    conversationTable,
    projectTable,
    projectPublicSlugTable,
    projectContentTable,
    organizationTable,
    organizationMembershipTable,
    projectOrganizationOwnershipTable,
    userTable,
} from "@/shared-backend/schema.js";
import {
    organizationRoleHasCapability,
    organizationRolesWithCapability,
    type OrganizationRole,
} from "@/shared/organizationAccess.js";
export async function resolveManagementProject({
    db,
    userId,
    ...reference
}: { db: PostgresJsDatabase; userId: string } & (
    | { projectSlugId: string }
    | { projectId: number }
    | { projectSlug: string }
)) {
    const primary = getPrimaryDatabase(db);
    const rows = await primary
        .select({
            projectId: projectTable.id,
            projectSlugId: projectTable.slugId,
            publicSlug: projectPublicSlugTable.slug,
            directoryVisibility: projectTable.directoryVisibility,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            projectContentId: projectContentTable.id,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            canReadDrafts: exists(
                eligibleOwners({ db: primary, userId }),
            ).mapWith(Boolean),
        })
        .from(projectTable)
        .leftJoin(projectPublicSlugTable, and(
            eq(projectPublicSlugTable.projectId, projectTable.id),
            eq(projectPublicSlugTable.isCurrent, true),
        ))
        .leftJoin(
            projectContentTable,
            and(
                eq(projectContentTable.id, projectTable.currentContentId),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .where(
            and(
                "projectSlugId" in reference
                    ? eq(projectTable.slugId, reference.projectSlugId)
                    : "projectId" in reference
                      ? eq(projectTable.id, reference.projectId)
                      : eq(projectTable.slug, reference.projectSlug),
                isNull(projectTable.deletedAt),
                projectManagementMembership({ db: primary, userId }),
            ),
        );
    return rows.at(0);
}

export const createRoles = organizationRolesWithCapability(
    "conversation_create",
);
export const draftSourceManagementRoles = createRoles.filter((role) =>
    organizationRoleHasCapability({ role, capability: "conversation_edit" }),
);
export const activeDraft = and(
    isNull(draftTable.deletedAt),
    isNull(draftTable.publishedAt),
);
export const publishedSource = and(
    isNotNull(conversationTable.currentContentId),
    isNull(conversationTable.deletedAt),
    eq(conversationTable.isImporting, false),
);

export function managedLinkedSource(
    params: {
        db: PostgresJsDatabase;
        draftId: string;
        userId: string;
    } & ({ sourceId: number } | { sourceConversationSlugId: string }),
) {
    const { db, draftId, userId } = params;
    return and(
        eq(draftTable.id, draftId),
        activeDraft,
        "sourceId" in params
            ? eq(conversationTable.id, params.sourceId)
            : eq(conversationTable.slugId, params.sourceConversationSlugId),
        publishedSource,
        canAccessProject({ db, userId, roles: draftSourceManagementRoles }),
    );
}

export function eligibleOwners({
    db,
    userId,
    roles = createRoles,
    organizationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    roles?: OrganizationRole[];
    organizationId?: number;
}) {
    return db
        .select({
            organizationId: organizationTable.id,
            organizationSlug: organizationTable.slug,
            organizationSlugId: organizationTable.slugId,
            organizationName: organizationTable.displayName,
            postAsOrganization: legacyPublicationOrganization(),
        })
        .from(projectOrganizationOwnershipTable)
        .innerJoin(
            organizationTable,
            eq(
                organizationTable.id,
                projectOrganizationOwnershipTable.organizationId,
            ),
        )
        .innerJoin(
            organizationMembershipTable,
            eq(
                organizationMembershipTable.organizationId,
                organizationTable.id,
            ),
        )
        .innerJoin(
            userTable,
            eq(userTable.id, organizationMembershipTable.userId),
        )
        .where(
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    projectTable.id,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
                isNull(organizationTable.deletedAt),
                organizationId === undefined
                    ? undefined
                    : eq(organizationTable.id, organizationId),
                eq(organizationMembershipTable.userId, userId),
                isNull(organizationMembershipTable.deletedAt),
                inArray(organizationMembershipTable.role, roles),
                eq(userTable.isDeleted, false),
                isNull(userTable.authRestrictedAt),
            ),
        );
}

export function canAccessProject(params: {
    db: PostgresJsDatabase;
    userId: string;
    roles?: OrganizationRole[];
}) {
    return and(isNull(projectTable.deletedAt), exists(eligibleOwners(params)));
}

export function projectManagementMembership(params: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    return exists(
        eligibleOwners({
            ...params,
            roles: organizationRolesWithCapability("project_update"),
        }),
    ).mapWith(Boolean);
}
