import { and, eq, exists, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    conversationDraftTable as draftTable,
    conversationTable,
    projectTable,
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
            isPersonalOrganization:
                sql<boolean>`${isNotNull(organizationTable.autoProvisionedForUserId)}`.as(
                    "is_personal_organization",
                ),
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
