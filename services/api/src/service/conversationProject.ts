import { and, eq, exists, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { notAutoProvisioned } from "./organizationProvisioning.js";
import { activeManagementAccount } from "./authUtil.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    organizationMembershipTable,
    organizationTable,
    projectContactTable,
    projectOrganizationOwnershipTable,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { GetConversationForEditResponse } from "@/shared/types/dto.js";
import type { ConversationProjectTarget } from "@/shared/types/zod.js";
import { legacyPremiumFeatures } from "./legacyFeatureAccess.js";
import {
    getOrCreateDefaultProjectForOrganization,
    getOrCreatePersonalOrganization,
    selectableConversationProject,
} from "./projectAccess.js";
import {
    type AllProjectCapability,
    getConversationCreateEmailUpdateConfiguration,
} from "./projectAccessLogic.js";
import {
    organizationRoleCapabilities,
    organizationRolesWithCapability,
    projectCapabilityValues,
} from "@/shared/organizationAccess.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";

type ProjectOption = Extract<
    GetConversationForEditResponse,
    { success: true }
>["projectOptions"][number];

function createUnprovisionedPersonalOption(
    includeProjectVisibility: boolean,
): ProjectOption {
    return {
        ...(includeProjectVisibility && { directoryVisibility: "unlisted" }),
        target: { kind: "no_project", organizationSlug: undefined },
        premiumFeatures: legacyPremiumFeatures(),
        emailUpdates: {
            canConfigure: false,
            hasParticipantContactEmail: false,
            scopeDefaultEnabled: false,
        },
    };
}

async function getDestinationOrganizations({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}) {
    const rows = await db
        .select({
            id: organizationTable.id,
            slug: organizationTable.slug,
            autoProvisionedForUserId:
                organizationTable.autoProvisionedForUserId,
            role: organizationMembershipTable.role,
        })
        .from(organizationTable)
        .innerJoin(
            organizationMembershipTable,
            eq(
                organizationMembershipTable.organizationId,
                organizationTable.id,
            ),
        )
        .innerJoin(
            userTable,
            and(
                eq(userTable.id, organizationMembershipTable.userId),
                activeManagementAccount(),
            ),
        )
        .where(
            and(
                eq(organizationMembershipTable.userId, userId),
                or(
                    notAutoProvisioned(),
                    eq(organizationTable.autoProvisionedForUserId, userId),
                ),
                isNull(organizationTable.deletedAt),
                isNull(organizationMembershipTable.deletedAt),
            ),
        );
    const organizations = new Map<
        number,
        (typeof rows)[number] & {
            capabilities: Set<AllProjectCapability>;
        }
    >();
    for (const row of rows) {
        const organization = {
            ...row,
            capabilities: new Set<AllProjectCapability>(
                projectCapabilityValues.filter((capability) =>
                    organizationRoleCapabilities[row.role].includes(capability),
                ),
            ),
        };
        organizations.set(row.id, organization);
    }
    return organizations;
}

export async function getConversationProjectOptions({
    db,
    userId,
    includeProjectVisibility = false,
}: {
    db: PostgresJsDatabase;
    userId: string;
    includeProjectVisibility?: boolean;
}): Promise<ProjectOption[]> {
    const organizations = await getDestinationOrganizations({ db, userId });
    const organizationIds = [...organizations.keys()];
    if (organizationIds.length === 0)
        return [createUnprovisionedPersonalOption(includeProjectVisibility)];
    const projects = await db
        .select({
            id: projectTable.id,
            slug: projectTable.slug,
            title: projectTable.title,
            directoryVisibility: projectTable.directoryVisibility,
            participationMode: projectTable.participationMode,
            defaultOrganizationId:
                projectTable.legacyVueDefaultForOrganizationId,
            organizationId: projectOrganizationOwnershipTable.organizationId,
            enabled: projectTable.conversationEmailUpdateDefaultEnabled,
            email: projectContactTable.email,
        })
        .from(projectTable)
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    projectTable.id,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .leftJoin(
            projectContactTable,
            and(
                eq(projectContactTable.projectId, projectTable.id),
                isNull(projectContactTable.deletedAt),
            ),
        )
        .where(
            and(
                inArray(
                    projectOrganizationOwnershipTable.organizationId,
                    organizationIds,
                ),
                or(
                    selectableConversationProject(),
                    isNotNull(projectTable.legacyVueDefaultForOrganizationId),
                ),
                isNull(projectTable.deletedAt),
            ),
        );
    const defaultsByOrganization = new Map<number, (typeof projects)[number]>();
    const projectsById = new Map<
        number,
        {
            project: (typeof projects)[number];
            capabilities: Set<AllProjectCapability>;
            organizationSlugs: Set<string | null>;
        }
    >();
    for (const project of projects) {
        const owner = organizations.get(project.organizationId);
        if (owner === undefined) continue;
        if (project.defaultOrganizationId === owner.id)
            defaultsByOrganization.set(owner.id, project);
        const entry = projectsById.get(project.id) ?? {
            project,
            capabilities: new Set<AllProjectCapability>(),
            organizationSlugs: new Set<string | null>(),
        };
        entry.organizationSlugs.add(
            owner.autoProvisionedForUserId === userId ? null : owner.slug,
        );
        for (const capability of owner.capabilities)
            entry.capabilities.add(capability);
        projectsById.set(project.id, entry);
    }
    const destinations = [...projectsById.values()].filter(
        (entry) =>
            entry.project.defaultOrganizationId === null &&
            entry.capabilities.has("conversation_create") &&
            entry.capabilities.has("conversation_edit"),
    );
    const options: ProjectOption[] = [];
    for (const organization of organizations.values()) {
        if (
            !organization.capabilities.has("conversation_create") ||
            !organization.capabilities.has("conversation_edit")
        )
            continue;
        const scope = defaultsByOrganization.get(organization.id);
        const scopeProject =
            scope === undefined ? undefined : projectsById.get(scope.id);
        options.push({
            ...(includeProjectVisibility && {
                directoryVisibility: scope?.directoryVisibility ?? "unlisted",
            }),
            target: {
                kind: "no_project",
                organizationSlug:
                    organization.autoProvisionedForUserId === null
                        ? organization.slug
                        : undefined,
            },
            premiumFeatures: legacyPremiumFeatures(),
            emailUpdates: getConversationCreateEmailUpdateConfiguration({
                canConfigure: (scopeProject ?? organization).capabilities.has(
                    "conversation_email_update",
                ),
                participantContactEmail: scope?.email,
                scopeDefaultEnabled: scope?.enabled,
            }),
        });
    }
    if (
        ![...organizations.values()].some(
            (organization) => organization.autoProvisionedForUserId === userId,
        )
    ) {
        options.unshift(
            createUnprovisionedPersonalOption(includeProjectVisibility),
        );
    }
    for (const { project, capabilities, organizationSlugs } of destinations) {
        options.push({
            target: { kind: "project", projectSlug: project.slug },
            ...(includeProjectVisibility && {
                directoryVisibility: project.directoryVisibility,
            }),
            title: project.title,
            participationMode: project.participationMode,
            organizationSlugs: [...organizationSlugs],
            premiumFeatures: legacyPremiumFeatures(),
            emailUpdates: getConversationCreateEmailUpdateConfiguration({
                canConfigure: capabilities.has("conversation_email_update"),
                participantContactEmail: project.email,
                scopeDefaultEnabled: project.enabled,
            }),
        });
    }
    return options;
}

export function matchesConversationProjectTarget({
    db,
    target,
    userId,
}: {
    db: PostgresJsDatabase;
    target: ConversationProjectTarget;
    userId: string;
}) {
    const owner = projectOrganizationOwnershipTable;
    const membership = organizationMembershipTable;
    const authorizedOwner = exists(
        db
            .select({ id: owner.id })
            .from(owner)
            .innerJoin(
                organizationTable,
                eq(organizationTable.id, owner.organizationId),
            )
            .innerJoin(
                membership,
                eq(membership.organizationId, owner.organizationId),
            )
            .innerJoin(userTable, eq(userTable.id, membership.userId))
            .where(
                and(
                    eq(owner.projectId, projectTable.id),
                    isNull(owner.deletedAt),
                    isNull(organizationTable.deletedAt),
                    eq(membership.userId, userId),
                    isNull(membership.deletedAt),
                    activeManagementAccount(),
                    inArray(
                        membership.role,
                        organizationRolesWithCapability("conversation_create"),
                    ),
                    inArray(
                        membership.role,
                        organizationRolesWithCapability("conversation_edit"),
                    ),
                    target.kind === "project"
                        ? undefined
                        : and(
                              eq(
                                  owner.organizationId,
                                  projectTable.legacyVueDefaultForOrganizationId,
                              ),
                              target.organizationSlug === undefined
                                  ? eq(
                                        organizationTable.autoProvisionedForUserId,
                                        userId,
                                    )
                                  : eq(
                                        organizationTable.slug,
                                        target.organizationSlug,
                                    ),
                          ),
                ),
            ),
    );
    return target.kind === "project"
        ? and(
              eq(projectTable.slug, target.projectSlug),
              selectableConversationProject(),
              authorizedOwner,
          )
        : authorizedOwner;
}

export async function resolveConversationProjectTarget({
    db,
    userId,
    target,
}: {
    db: PostgresJsDatabase;
    userId: string;
    target: ConversationProjectTarget;
}): Promise<
    { projectId: number; projectSlug: string; projectTitle: string } | undefined
> {
    if (target.kind === "project") {
        return (
            await db
                .select({
                    projectId: projectTable.id,
                    projectSlug: projectTable.slug,
                    projectTitle: projectTable.title,
                })
                .from(projectTable)
                .where(matchesConversationProjectTarget({ db, target, userId }))
        ).at(0);
    }
    if (target.organizationSlug === undefined) {
        return await db.transaction(async (tx) => {
            const user = (
                await tx
                    .select({ id: userTable.id })
                    .from(userTable)
                    .where(
                        and(
                            eq(userTable.id, userId),
                            activeManagementAccount(),
                        ),
                    )
                    .for("no key update")
            ).at(0);
            if (user === undefined) return undefined;
            const existing = (
                await tx
                    .select({
                        projectId: projectTable.id,
                        projectSlug: projectTable.slug,
                        projectTitle: projectTable.title,
                    })
                    .from(projectTable)
                    .innerJoin(
                        organizationTable,
                        eq(
                            organizationTable.id,
                            projectTable.legacyVueDefaultForOrganizationId,
                        ),
                    )
                    .where(
                        and(
                            eq(
                                organizationTable.autoProvisionedForUserId,
                                userId,
                            ),
                            isNull(organizationTable.deletedAt),
                            isNull(projectTable.deletedAt),
                        ),
                    )
            ).at(0);
            if (existing !== undefined) return existing;
            const organization = await getOrCreatePersonalOrganization({
                db: tx,
                userId,
                autoProvisionedDefaultLanguage:
                    getImplicitDefaultDisplayLanguage(),
            });
            return await getOrCreateDefaultProjectForOrganization({
                db: tx,
                organizationId: organization.organizationId,
            });
        });
    }
    const organization = (
        await db
            .select({ id: organizationTable.id })
            .from(organizationTable)
            .where(
                and(
                    eq(organizationTable.slug, target.organizationSlug),
                    isNull(organizationTable.deletedAt),
                ),
            )
    ).at(0);
    if (organization === undefined) return undefined;
    const existing = (
        await db
            .select({
                projectId: projectTable.id,
                projectSlug: projectTable.slug,
                projectTitle: projectTable.title,
            })
            .from(projectTable)
            .where(
                and(
                    eq(
                        projectTable.legacyVueDefaultForOrganizationId,
                        organization.id,
                    ),
                    isNull(projectTable.deletedAt),
                ),
            )
    ).at(0);
    return (
        existing ??
        (await getOrCreateDefaultProjectForOrganization({
            db,
            organizationId: organization.id,
        }))
    );
}
