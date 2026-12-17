import { and, eq, exists, inArray, isNull, isNotNull, or } from "drizzle-orm";
import { notAutoProvisioned } from "./organizationProvisioning.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    organizationMembershipTable,
    organizationTable,
    projectContactTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectTable,
    projectTranslationTargetLanguageTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { GetConversationForEditResponse } from "@/shared/types/dto.js";
import type { ConversationProjectTarget } from "@/shared/types/zod.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { legacyPremiumFeatures } from "./legacyFeatureAccess.js";
import {
    getOrCreateDefaultProjectForOrganization,
    getOrCreatePersonalOrganization,
} from "./projectAccess.js";
import {
    type AllProjectCapability,
    getConversationCreateEmailUpdateConfiguration,
} from "./projectAccessLogic.js";
import {
    organizationRoleCapabilities,
    projectCapabilityValues,
} from "@/shared/organizationAccess.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";
import { sourceLanguageToDisplayLanguage } from "./translationLanguageSetting.js";

type ProjectOption = Extract<
    GetConversationForEditResponse,
    { success: true }
>["projectOptions"][number];

function createUnprovisionedPersonalOption(): ProjectOption {
    return {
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
                eq(userTable.isDeleted, false),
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
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<ProjectOption[]> {
    const organizations = await getDestinationOrganizations({ db, userId });
    const organizationIds = [...organizations.keys()];
    if (organizationIds.length === 0)
        return [createUnprovisionedPersonalOption()];
    const [defaults, projects] = await Promise.all([
        db
            .select({
                organizationId: projectTable.autoProvisionedForOrganizationId,
                projectId: projectTable.id,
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
                    eq(
                        projectOrganizationOwnershipTable.organizationId,
                        projectTable.autoProvisionedForOrganizationId,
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
                        projectTable.autoProvisionedForOrganizationId,
                        organizationIds,
                    ),
                    isNull(projectTable.deletedAt),
                ),
            ),
        db
            .select({
                id: projectTable.id,
                slug: projectTable.slug,
                title: projectTable.title,
                participationMode: projectTable.participationMode,
                defaultOrganizationId:
                    projectTable.autoProvisionedForOrganizationId,
                organizationId:
                    projectOrganizationOwnershipTable.organizationId,
                sourceLanguageCode: projectContentTable.sourceLanguageCode,
                dynamicTranslationEnabled:
                    projectTable.dynamicTranslationEnabled,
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
                projectContentTable,
                eq(projectContentTable.id, projectTable.currentContentId),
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
                        eq(projectTable.directoryVisibility, "listed"),
                        isNotNull(
                            projectTable.autoProvisionedForOrganizationId,
                        ),
                    ),
                    isNull(projectTable.deletedAt),
                ),
            ),
    ]);
    const defaultsByOrganization = new Map(
        defaults.map((row) => [row.organizationId, row]),
    );
    const projectsById = new Map<
        number,
        {
            project: (typeof projects)[number];
            capabilities: Set<AllProjectCapability>;
            organizationSlugs: Set<string>;
        }
    >();
    for (const project of projects) {
        const owner = organizations.get(project.organizationId);
        if (owner === undefined) continue;
        const entry = projectsById.get(project.id) ?? {
            project,
            capabilities: new Set<AllProjectCapability>(),
            organizationSlugs: new Set<string>(),
        };
        entry.organizationSlugs.add(owner.slug);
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
    const languageRows =
        destinations.length === 0
            ? []
            : await db
                  .select({
                      projectId:
                          projectTranslationTargetLanguageTable.projectId,
                      languageCode:
                          projectTranslationTargetLanguageTable.languageCode,
                  })
                  .from(projectTranslationTargetLanguageTable)
                  .where(
                      and(
                          inArray(
                              projectTranslationTargetLanguageTable.projectId,
                              destinations.map((entry) => entry.project.id),
                          ),
                          isNull(
                              projectTranslationTargetLanguageTable.deletedAt,
                          ),
                      ),
                  );
    const languagesByProject = new Map<
        number,
        SupportedDisplayLanguageCodes[]
    >();
    for (const row of languageRows) {
        const languages = languagesByProject.get(row.projectId) ?? [];
        languages.push(row.languageCode);
        languagesByProject.set(row.projectId, languages);
    }
    const options: ProjectOption[] = [];
    for (const organization of organizations.values()) {
        if (
            !organization.capabilities.has("conversation_create") ||
            !organization.capabilities.has("conversation_edit")
        )
            continue;
        const scope = defaultsByOrganization.get(organization.id);
        const scopeProject =
            scope === undefined ? undefined : projectsById.get(scope.projectId);
        options.push({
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
        options.unshift(createUnprovisionedPersonalOption());
    }
    for (const { project, capabilities, organizationSlugs } of destinations) {
        options.push({
            target: { kind: "project", projectSlug: project.slug },
            title: project.title,
            participationMode: project.participationMode,
            organizationSlugs: [...organizationSlugs],
            premiumFeatures: legacyPremiumFeatures(),
            defaultLanguageCode:
                sourceLanguageToDisplayLanguage({
                    sourceLanguageCode: project.sourceLanguageCode,
                }) ?? getImplicitDefaultDisplayLanguage(),
            languageSettings: {
                dynamicTranslationEnabled: project.dynamicTranslationEnabled,
                targetLanguageCodes: languagesByProject.get(project.id) ?? [],
            },
            emailUpdates: getConversationCreateEmailUpdateConfiguration({
                canConfigure: capabilities.has("conversation_email_update"),
                participantContactEmail: project.email,
                scopeDefaultEnabled: project.enabled,
            }),
        });
    }
    return options;
}

// Recheck the Vue selection after locking the destination: a transfer can
// release the shortcut while the editor is preparing content.
export function matchesConversationProjectTarget({
    db,
    target,
    userId,
}: {
    db: PostgresJsDatabase;
    target: ConversationProjectTarget;
    userId: string;
}) {
    if (target.kind === "project")
        return and(
            eq(projectTable.slug, target.projectSlug),
            isNull(projectTable.autoProvisionedForOrganizationId),
        );
    const owner = projectOrganizationOwnershipTable;
    return exists(
        db
            .select({ id: owner.id })
            .from(owner)
            .innerJoin(
                organizationTable,
                eq(organizationTable.id, owner.organizationId),
            )
            .where(
                and(
                    eq(owner.projectId, projectTable.id),
                    eq(
                        owner.organizationId,
                        projectTable.autoProvisionedForOrganizationId,
                    ),
                    isNull(owner.deletedAt),
                    isNull(organizationTable.deletedAt),
                    target.organizationSlug === undefined
                        ? eq(organizationTable.autoProvisionedForUserId, userId)
                        : eq(organizationTable.slug, target.organizationSlug),
                ),
            ),
    );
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
                .where(
                    and(
                        matchesConversationProjectTarget({
                            db,
                            target,
                            userId,
                        }),
                        isNull(projectTable.deletedAt),
                    ),
                )
        ).at(0);
    }
    if (target.organizationSlug === undefined) {
        return await db.transaction(async (tx) => {
            // Serialize first-time personal-scope provisioning by concurrent edits.
            const user = (
                await tx
                    .select({ id: userTable.id })
                    .from(userTable)
                    .where(
                        and(
                            eq(userTable.id, userId),
                            eq(userTable.isDeleted, false),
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
                            projectTable.autoProvisionedForOrganizationId,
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
    // Existing scopes need no provisioning locks; moves lock projects before owners.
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
                        projectTable.autoProvisionedForOrganizationId,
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
