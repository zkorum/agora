import { httpErrors } from "@fastify/sensible";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    organizationRoleHasCapability,
    organizationRolesWithCapability,
} from "@/shared/organizationAccess.js";
import { toUnionUndefined } from "@/shared/shared.js";
import { readSpokenLanguages } from "./language.js";
import { readProjectReadingSummaries } from "./projectReadingSummaries.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationContentTable as content,
    conversationContentTranslationTable as translation,
    conversationDraftTable,
    conversationTable,
    mediaAssetTable,
    organizationMembershipTable,
    projectContentTable,
    projectConversationOrderTable as order,
    projectOrganizationOwnershipTable,
    projectTable,
    projectPublicSlugTable,
    userTable,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseSubmissionTable,
} from "@/shared-backend/schema.js";
import {
    managedMediaUrl,
    resolvePublicImageUrl,
} from "@/utils/organizationLogic.js";
import {
    activeDraft,
    canAccessProject,
    projectManagementMembership,
    publishedSource,
    resolveManagementProject,
} from "./draftManagementAccess.js";
import { localizedOrganizations } from "./explore/organizations.js";
import {
    activityReference,
    readOrderedDrafts,
} from "./projectConversationOrderState.js";
import { readManagedProjectPresentation } from "./projectPage.js";
import { resolveProjectBannerGradient } from "./projectBannerGradient.js";
import { getProjectCapabilitiesById } from "./projectAccess.js";
import { configuredProjectLanguage } from "./projectTranslationTarget.js";

function projectNavigationAccess(scope: {
    db: PostgresTransaction;
    userId: string;
}) {
    return canAccessProject({
        ...scope,
        roles: [
            ...new Set([
                ...organizationRolesWithCapability("project_update"),
                ...organizationRolesWithCapability("conversation_moderate"),
            ]),
        ],
    });
}

async function pendingByActivity({
    tx,
    projectId,
    userId,
    slugs,
}: {
    tx: PostgresTransaction;
    projectId: number;
    userId: string;
    slugs: string[];
}) {
    if (!slugs.length) return;
    const capabilities = await getProjectCapabilitiesById({
        db: tx,
        projectIds: [projectId],
        userId,
        requestedCapabilities: ["conversation_moderate"],
    });
    if (!capabilities.get(projectId)?.has("conversation_moderate")) return;
    const totals = new Map<string, number>();
    // One grouped query per source family, independent of the page length.
    for (const table of [
        opinionSubmissionTable,
        prioritizationItemSubmissionTable,
        gatheringResponseSubmissionTable,
    ]) {
        const rows = await tx
            .select({ slug: conversationTable.slugId, total: count() })
            .from(table)
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, table.conversationId),
            )
            .innerJoin(userTable, eq(userTable.id, table.authorId))
            .where(
                and(
                    eq(conversationTable.projectId, projectId),
                    inArray(conversationTable.slugId, slugs),
                    eq(table.status, "pending"),
                    eq(userTable.isDeleted, false),
                    isNull(userTable.authRestrictedAt),
                ),
            )
            .groupBy(conversationTable.slugId);
        for (const row of rows) totals.set(row.slug, row.total);
    }
    return totals;
}

export async function readProjectManagementSearch({
    db,
    userId,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    userId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<z.infer<typeof Dto.projectManagementSearchResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const scope = { db: tx, userId };
            const published = await tx
                .select({
                    projectSlugId: projectTable.slugId,
                    conversationSlugId: conversationTable.slugId,
                    title: content.title,
                    translatedTitle: translation.translatedTitle,
                })
                .from(projectTable)
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.projectId, projectTable.id),
                )
                .innerJoin(
                    content,
                    eq(content.id, conversationTable.currentContentId),
                )
                .leftJoin(
                    projectContentTable,
                    and(
                        eq(
                            projectContentTable.id,
                            projectTable.currentContentId,
                        ),
                        isNull(projectContentTable.deletedAt),
                    ),
                )
                .leftJoin(
                    translation,
                    and(
                        eq(translation.conversationContentId, content.id),
                        eq(translation.displayLanguageCode, displayLanguage),
                        sql`${translation.sourceLanguageCode} is not distinct from ${content.sourceLanguageCode}`,
                        eq(projectTable.dynamicTranslationEnabled, true),
                        configuredProjectLanguage({ db: tx, displayLanguage }),
                    ),
                )
                .where(and(projectNavigationAccess(scope), publishedSource));
            const drafts = await tx
                .select({
                    projectSlugId: projectTable.slugId,
                    draftSlugId: conversationDraftTable.slugId,
                    title: sql<
                        string | null
                    >`${conversationDraftTable.content}->>'conversationTitle'`,
                })
                .from(projectTable)
                .innerJoin(
                    conversationDraftTable,
                    eq(conversationDraftTable.projectId, projectTable.id),
                )
                .where(
                    and(
                        isNull(projectTable.deletedAt),
                        projectManagementMembership(scope),
                        activeDraft,
                    ),
                );
            const conversations: z.infer<
                typeof Dto.projectManagementSearchResponse
            >["conversations"] = [];
            for (const { translatedTitle, title, ...ids } of published) {
                conversations.push({
                    ...ids,
                    title: translatedTitle ?? title,
                    status: "published",
                });
            }
            for (const { title, ...ids } of drafts) {
                if (title)
                    conversations.push({ ...ids, title, status: "draft" });
            }
            return { conversations };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function listProjectManagement({
    db,
    userId,
    displayLanguage,
    baseImageServiceUrl,
    mediaOrigin,
}: {
    db: PostgresJsDatabase;
    userId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
    baseImageServiceUrl: string;
    mediaOrigin: string;
}): Promise<z.infer<typeof Dto.listProjectManagementResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const projects = await tx
                .select({
                    id: projectTable.id,
                    canManage: projectManagementMembership({ db: tx, userId }),
                    projectSlugId: projectTable.slugId,
                    sourceVersion: projectContentTable.publicId,
                    title: projectTable.title,
                    directoryVisibility: projectTable.directoryVisibility,
                    bannerPath: projectContentTable.bannerPath,
                    bannerGradient: projectContentTable.bannerGradient,
                    bannerIsFullPath: projectContentTable.bannerIsFullPath,
                    bannerAssetSlugId: mediaAssetTable.slugId,
                    draftCount: tx.$count(
                        conversationDraftTable,
                        and(
                            eq(
                                conversationDraftTable.projectId,
                                projectTable.id,
                            ),
                            activeDraft,
                            projectManagementMembership({ db: tx, userId }),
                        ),
                    ),
                    publishedCount: tx.$count(
                        conversationTable,
                        and(
                            eq(conversationTable.projectId, projectTable.id),
                            publishedSource,
                        ),
                    ),
                })
                .from(projectTable)
                .leftJoin(
                    projectContentTable,
                    and(
                        eq(
                            projectContentTable.id,
                            projectTable.currentContentId,
                        ),
                        isNull(projectContentTable.deletedAt),
                    ),
                )
                .leftJoin(
                    mediaAssetTable,
                    eq(
                        mediaAssetTable.id,
                        projectContentTable.bannerMediaAssetId,
                    ),
                )
                .where(projectNavigationAccess({ db: tx, userId }))
                .orderBy(desc(projectTable.createdAt), desc(projectTable.id));
            if (projects.length === 0) return { projects: [] };
            const projectIds = projects.map((project) => project.id);
            const spokenLanguages = await readSpokenLanguages({
                db: tx,
                userId,
            });

            const organization = localizedOrganizations({
                db: tx,
                displayLanguage,
                listedOnly: false,
            });
            const [summaries, owners] = await Promise.all([
                readProjectReadingSummaries({
                    db: tx,
                    projectIds,
                    displayLanguage,
                    spokenLanguages,
                }),
                tx
                    .select({
                        projectId: projectOrganizationOwnershipTable.projectId,
                        name: organization.displayName,
                        organizationSlugId: organization.slugId,
                        role: organizationMembershipTable.role,
                    })
                    .from(projectOrganizationOwnershipTable)
                    .innerJoin(
                        organization,
                        eq(
                            organization.id,
                            projectOrganizationOwnershipTable.organizationId,
                        ),
                    )
                    // Display all owners, but identify only the viewer's grants.
                    .leftJoin(
                        organizationMembershipTable,
                        and(
                            eq(
                                organizationMembershipTable.organizationId,
                                organization.id,
                            ),
                            eq(organizationMembershipTable.userId, userId),
                            isNull(organizationMembershipTable.deletedAt),
                            inArray(
                                organizationMembershipTable.role,
                                organizationRolesWithCapability(
                                    "conversation_moderate",
                                ),
                            ),
                        ),
                    )
                    .where(
                        and(
                            inArray(
                                projectOrganizationOwnershipTable.projectId,
                                projectIds,
                            ),
                            isNull(projectOrganizationOwnershipTable.deletedAt),
                        ),
                    )
                    .orderBy(organization.displayName, organization.slugId),
            ]);

            const projectOwners = new Map<number, typeof owners>();
            for (const owner of owners) {
                const rows = projectOwners.get(owner.projectId) ?? [];
                rows.push(owner);
                projectOwners.set(owner.projectId, rows);
            }

            return {
                projects: projects.map((project) => {
                    const summary = summaries.get(project.id);
                    const rows = projectOwners.get(project.id) ?? [];
                    const managementOrganizationSlugIds: string[] = [];
                    const moderationOrganizationSlugIds: string[] = [];
                    for (const { role, organizationSlugId } of rows) {
                        if (!role) continue;
                        if (
                            organizationRoleHasCapability({
                                role,
                                capability: "project_update",
                            })
                        )
                            managementOrganizationSlugIds.push(
                                organizationSlugId,
                            );
                        else
                            moderationOrganizationSlugIds.push(
                                organizationSlugId,
                            );
                    }
                    return {
                        access: project.canManage ? "managing" : "moderating",
                        projectSlugId: project.projectSlugId,
                        sourceVersion: toUnionUndefined(project.sourceVersion),
                        title: summary?.title ?? project.title,
                        description: summary?.description,
                        translation: project.canManage
                            ? summary?.translation
                            : undefined,
                        bannerGradient: resolveProjectBannerGradient({
                            projectId: project.id,
                            bannerGradient: project.bannerGradient,
                        }),
                        coverImageUrl: project.bannerAssetSlugId
                            ? managedMediaUrl({
                                  origin: mediaOrigin,
                                  assetSlugId: project.bannerAssetSlugId,
                              })
                            : resolvePublicImageUrl({
                                  imagePath: project.bannerPath,
                                  isFullImagePath:
                                      project.bannerIsFullPath ?? false,
                                  baseImageServiceUrl,
                              }),
                        directoryVisibility: project.directoryVisibility,
                        managingOrganizationNames: rows.map(({ name }) => name),
                        managementOrganizationSlugIds,
                        moderationOrganizationSlugIds:
                            moderationOrganizationSlugIds.length
                                ? moderationOrganizationSlugIds
                                : undefined,
                        conversationCount:
                            project.publishedCount +
                            (project.canManage ? project.draftCount : 0),
                    };
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function getProjectManagementNavigation({
    db,
    userId,
    projectSlugId,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectSlugId: string;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<z.infer<typeof Dto.getProjectManagementNavigationResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const projects = await tx
                .select({
                    projectId: projectTable.id,
                    projectTitle: projectTable.title,
                    publicSlug: projectPublicSlugTable.slug,
                    directoryVisibility: projectTable.directoryVisibility,
                    projectContentId: projectContentTable.id,
                    sourceLanguageCode: projectContentTable.sourceLanguageCode,
                    sourceRawLanguageCode:
                        projectContentTable.sourceRawLanguageCode,
                    dynamicTranslationEnabled:
                        projectTable.dynamicTranslationEnabled,
                    canManage: projectManagementMembership({ db: tx, userId }),
                    keys: order.activityOrder,
                })
                .from(projectTable)
                .leftJoin(
                    projectContentTable,
                    and(
                        eq(
                            projectContentTable.id,
                            projectTable.currentContentId,
                        ),
                        isNull(projectContentTable.deletedAt),
                    ),
                )
                .leftJoin(order, eq(order.projectId, projectTable.id))
                .leftJoin(
                    projectPublicSlugTable,
                    and(
                        eq(projectPublicSlugTable.projectId, projectTable.id),
                        eq(projectPublicSlugTable.isCurrent, true),
                    ),
                )
                .where(
                    and(
                        eq(projectTable.slugId, projectSlugId),
                        projectNavigationAccess({ db: tx, userId }),
                    ),
                );
            const project = projects.at(0);
            if (!project) throw httpErrors.notFound("Project not found");

            const sequence = (project.keys ?? []).map(activityReference);
            const conversationSlugIds = sequence.flatMap((row) =>
                row.kind === "published" ? [row.conversationSlugId] : [],
            );
            const { title, conversations } =
                await readManagedProjectPresentation({
                    db: tx,
                    project,
                    displayLanguage,
                    conversationSlugIds,
                });
            function publishedCard(slug: string) {
                const card = conversations.get(slug);
                if (!card) throw new Error("Missing published activity");
                return card;
            }
            // Return a dense published sequence, not positions, revisions,
            // linked sources or draft publication history from the editor.
            if (!project.canManage) {
                return {
                    access: "moderating",
                    publicSlug: project.publicSlug ?? undefined,
                    directoryVisibility: project.directoryVisibility,
                    title,
                    conversations: conversationSlugIds.map(publishedCard),
                };
            }
            const drafts = await readOrderedDrafts({
                db: tx,
                projectId: project.projectId,
            });
            const bySlug = new Map(
                drafts.map(({ card }) => [card.draftSlugId, card]),
            );
            return {
                access: "managing",
                publicSlug: project.publicSlug ?? undefined,
                directoryVisibility: project.directoryVisibility,
                title,
                conversations: sequence.map((row) => {
                    if (row.kind === "published")
                        return publishedCard(row.conversationSlugId);
                    const card = bySlug.get(row.draftSlugId);
                    if (!card) throw new Error("Missing project draft card");
                    return { ...card, status: "draft" };
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

type Overview = z.infer<typeof Dto.getProjectManagementOverviewResponse>;

export async function getProjectManagementOverview({
    db,
    userId,
    request: { projectSlugId, before, limit },
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.getProjectManagementOverviewRequest>;
    displayLanguage: SupportedDisplayLanguageCodes;
}): Promise<Overview> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const project = await resolveManagementProject({
                db: tx,
                userId,
                projectSlugId,
            });
            if (!project?.canReadDrafts)
                throw httpErrors.notFound("Project not found");
            const { projectId } = project;
            const offset = before ? before.position + 1 : 0;
            // PostgreSQL array bounds are one-based signed int4 values. Include
            // the lookahead row when checking a client-supplied cursor.
            const end = offset + limit + 1;
            if (end > 2 ** 31 - 1)
                throw httpErrors.badRequest("Invalid project activity cursor");
            const sequences = await tx
                .select({
                    revision: order.managementRevision,
                    keys: sql<
                        string[]
                    >`${order.activityOrder}[${offset + 1}:${end}]`.mapWith(
                        order.activityOrder,
                    ),
                })
                .from(order)
                .where(eq(order.projectId, projectId));
            const sequence = sequences.at(0);
            const revision = sequence?.revision ?? 0;
            if (before && before.revision !== revision)
                throw httpErrors.conflict("Project activity order changed");
            const keys = sequence?.keys ?? [];
            const page = keys.slice(0, limit).map(activityReference);
            const draftSlugIds = page.flatMap((row) =>
                row.kind === "draft" ? [row.draftSlugId] : [],
            );
            const spokenLanguages = await readSpokenLanguages({
                db: tx,
                userId,
            });
            const [
                draftRows,
                draftCount,
                publishedCount,
                presentation,
                summaries,
            ] = await Promise.all([
                readOrderedDrafts({ db: tx, projectId, slugIds: draftSlugIds }),
                tx.$count(
                    conversationDraftTable,
                    and(
                        eq(conversationDraftTable.projectId, projectId),
                        activeDraft,
                    ),
                ),
                tx.$count(
                    conversationTable,
                    and(
                        eq(conversationTable.projectId, projectId),
                        publishedSource,
                    ),
                ),
                readManagedProjectPresentation({
                    db: tx,
                    project,
                    displayLanguage,
                    conversationSlugIds: page.flatMap((row) =>
                        row.kind === "published"
                            ? [row.conversationSlugId]
                            : [],
                    ),
                }),
                readProjectReadingSummaries({
                    db: tx,
                    projectIds: [projectId],
                    displayLanguage,
                    spokenLanguages,
                }),
            ]);
            const draftsBySlugId = new Map(
                draftRows.map(({ card }) => [card.draftSlugId, card]),
            );
            const pending = await pendingByActivity({
                tx,
                projectId,
                userId,
                slugs: [...presentation.conversations.keys()],
            });
            return {
                title: summaries.get(projectId)?.title ?? presentation.title,
                publicSlug: project.publicSlug ?? undefined,
                directoryVisibility: project.directoryVisibility,
                translation: summaries.get(projectId)?.translation,
                draftCount,
                publishedCount,
                conversations: page.map((row) => {
                    if (row.kind === "draft") {
                        const card = draftsBySlugId.get(row.draftSlugId);
                        if (!card)
                            throw new Error("Missing project draft card");
                        return { ...card, status: "draft" };
                    }
                    const card = presentation.conversations.get(
                        row.conversationSlugId,
                    );
                    if (!card)
                        throw new Error("Missing project management card");
                    return pending
                        ? {
                              ...card,
                              pendingSubmissionCount:
                                  pending.get(row.conversationSlugId) ?? 0,
                          }
                        : card;
                }),
                nextCursor:
                    keys.length > limit
                        ? { revision, position: offset + limit - 1 }
                        : undefined,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}
