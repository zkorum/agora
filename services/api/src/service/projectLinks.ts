import { and, eq, exists, inArray, isNull } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationTable,
    mediaAssetTable,
    projectContentTable,
    projectPublicSlugTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { toUnionUndefined } from "@/shared/shared.js";
import {
    conversationLinkSlugIdSchema,
    projectInvitationPrefix,
    projectSlugIdSchema,
    publicProjectSlugSchema,
} from "@/shared/types/project-links.js";
import type { Dto } from "@/shared/types/dto.js";
import type { z } from "zod";
import { hasProjectCapability } from "./projectAccess.js";
import { claimProjectAddress } from "./projectAddress.js";
import {
    activeProjectContent,
    publishedConversation,
} from "./participantConversationAccess.js";
import { resolveManagementProject } from "./draftManagementAccess.js";
import {
    withProjectOwnershipTransaction,
    type ProjectOwnershipDatabase,
} from "./projectOwnership.js";

type ProjectPublicationChange =
    | { kind: "publish"; publicSlug?: string }
    | { kind: "unpublish" }
    | { kind: "rename"; publicSlug: string; expectedPublicSlug: string };

type ProjectPublicationResult =
    | {
          success: true;
          directoryVisibility: "listed" | "unlisted";
          publicSlug: string | undefined;
      }
    | {
          success: false;
          reason:
              | "forbidden"
              | "project_not_found"
              | "invalid_slug"
              | "slug_required"
              | "slug_taken"
              | "slug_changed";
      };

const shareableProject = isNull(projectTable.deletedAt);
const listedProject = eq(projectTable.directoryVisibility, "listed");
const currentSlug = and(
    eq(projectPublicSlugTable.projectId, projectTable.id),
    eq(projectPublicSlugTable.isCurrent, true),
);

interface ManagedShareScope {
    db: ProjectOwnershipDatabase;
    userId: string;
    projectSlugId: string;
}

export async function readManagedProjectShare(scope: ManagedShareScope) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (tx) => {
            const project = await resolveManagementProject({
                ...scope,
                db: tx,
            });
            if (!project) throw httpErrors.notFound();
            const settings = await readShareableProject({
                db: tx,
                projectId: project.projectId,
            });
            return settings
                ? ({ shareable: true, ...settings } as const)
                : ({ shareable: false } as const);
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function changeManagedProjectListing({
    change,
    ...scope
}: ManagedShareScope &
    Pick<z.infer<typeof Dto.changeProjectListingRequest>, "change">) {
    const project = await resolveManagementProject(scope);
    if (!project) throw httpErrors.notFound();
    const result = await changeProjectPublication({
        ...scope,
        projectId: project.projectId,
        change,
    });
    if (result.success)
        return {
            directoryVisibility: result.directoryVisibility,
            publicSlug: result.publicSlug,
        };
    if (result.reason === "forbidden" || result.reason === "project_not_found")
        throw httpErrors.notFound();
    if (result.reason === "slug_changed" || result.reason === "slug_taken")
        throw httpErrors.conflict();
    throw httpErrors.badRequest();
}

async function readShareableProject({
    db,
    projectId,
}: {
    db: PostgresTransaction;
    projectId: number;
}) {
    const rows = await db
        .select({
            projectSlugId: projectTable.slugId,
            directoryVisibility: projectTable.directoryVisibility,
            publicSlug: projectPublicSlugTable.slug,
        })
        .from(projectTable)
        .innerJoin(projectContentTable, activeProjectContent)
        .leftJoin(projectPublicSlugTable, currentSlug)
        .where(and(eq(projectTable.id, projectId), shareableProject))
        .limit(1);
    const project = rows.at(0);
    return (
        project && { ...project, publicSlug: project.publicSlug ?? undefined }
    );
}

export async function getProjectShareSettings({
    db,
    projectId,
    userId,
}: {
    db: ProjectOwnershipDatabase;
    projectId: number;
    userId: string;
}): Promise<
    | {
          projectSlugId: string;
          directoryVisibility: "listed" | "unlisted";
          publicSlug: string | undefined;
      }
    | undefined
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            if (
                !(await hasProjectCapability({
                    db: tx,
                    projectId,
                    userId,
                    capability: "project_update",
                }))
            )
                return undefined;
            return await readShareableProject({ db: tx, projectId });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function changeProjectPublication({
    db,
    projectId,
    userId,
    change,
}: {
    db: ProjectOwnershipDatabase;
    projectId: number;
    userId: string;
    change: ProjectPublicationChange;
}): Promise<ProjectPublicationResult> {
    if (
        (change.kind !== "unpublish" &&
            change.publicSlug !== undefined &&
            !publicProjectSlugSchema.safeParse(change.publicSlug).success) ||
        (change.kind === "rename" &&
            !publicProjectSlugSchema.safeParse(change.expectedPublicSlug)
                .success)
    ) {
        return { success: false, reason: "invalid_slug" };
    }

    return await withProjectOwnershipTransaction<ProjectPublicationResult>({
        db,
        retrySerializationFailure: true,
        operation: async (tx) => {
            if (
                !(await hasProjectCapability({
                    db: tx,
                    projectId,
                    userId,
                    capability: "project_update",
                }))
            ) {
                return { success: false, reason: "forbidden" };
            }
            const rows = await tx
                .select({
                    directoryVisibility: projectTable.directoryVisibility,
                    publicSlug: projectPublicSlugTable.slug,
                })
                .from(projectTable)
                .innerJoin(projectContentTable, activeProjectContent)
                .leftJoin(projectPublicSlugTable, currentSlug)
                .where(and(eq(projectTable.id, projectId), shareableProject))
                .for("no key update", { of: projectTable });
            const project = rows.at(0);
            if (project === undefined)
                return { success: false, reason: "project_not_found" };

            const previousSlug = project.publicSlug ?? undefined;
            const publicSlug =
                change.kind === "unpublish"
                    ? previousSlug
                    : (change.publicSlug ?? previousSlug);
            if (change.kind !== "unpublish" && publicSlug === undefined)
                return { success: false, reason: "slug_required" };
            if (publicSlug !== undefined && publicSlug !== previousSlug) {
                if (
                    (change.kind === "rename" &&
                        change.expectedPublicSlug !== previousSlug) ||
                    (change.kind === "publish" && previousSlug !== undefined)
                ) {
                    return { success: false, reason: "slug_changed" };
                }
                if (
                    !(await claimProjectAddress({ tx, projectId, publicSlug }))
                )
                    return { success: false, reason: "slug_taken" };
            }

            const directoryVisibility =
                change.kind === "rename"
                    ? project.directoryVisibility
                    : change.kind === "publish"
                      ? "listed"
                      : "unlisted";
            if (directoryVisibility !== project.directoryVisibility) {
                await tx
                    .update(projectTable)
                    .set({ directoryVisibility, updatedAt: new Date() })
                    .where(eq(projectTable.id, projectId));
            }
            return { success: true, directoryVisibility, publicSlug };
        },
    });
}

export async function resolveProjectLink({
    db,
    reference,
    expectedIdentity,
}: {
    db: PostgresJsDatabase;
    reference: string;
    expectedIdentity?: string;
}): Promise<
    | { kind: "invitation"; projectId: number; publicSlug?: string }
    | { kind: "public"; projectId: number; publicSlug: string }
    | undefined
> {
    const writer = getPrimaryDatabase(db);
    if (reference.startsWith(projectInvitationPrefix)) {
        const slugId = projectSlugIdSchema.safeParse(
            reference.slice(projectInvitationPrefix.length),
        );
        if (!slugId.success) return undefined;
        const rows = await writer
            .select({
                projectId: projectTable.id,
                publicSlug: projectPublicSlugTable.slug,
            })
            .from(projectTable)
            .innerJoin(projectContentTable, activeProjectContent)
            .leftJoin(projectPublicSlugTable, and(currentSlug, listedProject))
            .where(and(shareableProject, eq(projectTable.slugId, slugId.data)))
            .limit(1);
        const project = rows.at(0);
        return (
            project && {
                kind: "invitation",
                projectId: project.projectId,
                publicSlug: toUnionUndefined(project.publicSlug),
            }
        );
    }

    const publicSlug = publicProjectSlugSchema.safeParse(reference);
    if (!publicSlug.success) return undefined;
    const rows = await writer
        .select({ projectId: projectTable.id })
        .from(projectTable)
        .innerJoin(projectContentTable, activeProjectContent)
        .innerJoin(projectPublicSlugTable, currentSlug)
        .where(
            and(
                shareableProject,
                listedProject,
                eq(projectPublicSlugTable.slug, publicSlug.data),
                expectedIdentity === undefined
                    ? undefined
                    : eq(projectContentTable.publicId, expectedIdentity),
            ),
        )
        .limit(1);
    const project = rows.at(0);
    return (
        project && {
            kind: "public",
            projectId: project.projectId,
            publicSlug: publicSlug.data,
        }
    );
}

export type ConversationLink = NonNullable<
    Awaited<ReturnType<typeof fetchConversationLink>>
>;

export async function resolveConversationLink({
    db,
    conversationSlugId,
    publicSlug,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    publicSlug?: string;
}): Promise<
    | { kind: "standalone" | "branded"; conversation: ConversationLink }
    | { kind: "fallback"; conversationSlugId: string }
    | undefined
> {
    const conversation = await fetchConversationLink({
        db,
        conversationSlugId,
        publicSlug,
    });
    if (conversation === undefined) return undefined;
    if (publicSlug === undefined) return { kind: "standalone", conversation };
    return conversation.publicSlug === publicSlug
        ? { kind: "branded", conversation }
        : { kind: "fallback", conversationSlugId };
}

export async function fetchConversationLink({
    db,
    conversationSlugId,
    publicSlug,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    publicSlug?: string;
}) {
    if (
        !conversationLinkSlugIdSchema.safeParse(conversationSlugId).success ||
        (publicSlug !== undefined &&
            !publicProjectSlugSchema.safeParse(publicSlug).success)
    )
        return undefined;

    const writer = getPrimaryDatabase(db);
    const belongsToRequestedProject =
        publicSlug === undefined
            ? undefined
            : exists(
                  writer
                      .select({ slug: projectPublicSlugTable.slug })
                      .from(projectPublicSlugTable)
                      .where(
                          and(
                              eq(
                                  projectPublicSlugTable.projectId,
                                  projectTable.id,
                              ),
                              eq(projectPublicSlugTable.slug, publicSlug),
                          ),
                      ),
              );
    const source = writer
        .select({
            id: conversationTable.id,
            projectId: conversationTable.projectId,
            title: conversationContentTable.title,
            slugId: conversationTable.slugId,
            isIndexed: conversationTable.isIndexed,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .where(and(publishedConversation, listedProject))
        .as("linked_source");
    const rows = await writer
        .select({
            conversationSlugId: conversationTable.slugId,
            conversationId: conversationTable.id,
            conversationType: conversationTable.conversationType,
            sourceType: conversationLinkTable.sourceTypeAtPublish,
            sourceTitle: source.title,
            sourceSlugId: source.slugId,
            sourceIndexed: source.isIndexed,
            isClosed: conversationTable.isClosed,
            publicSlug: projectPublicSlugTable.slug,
            projectId: projectTable.id,
            projectContentId: projectContentTable.id,
            bannerGradient: projectContentTable.bannerGradient,
            bannerAssetSlugId: mediaAssetTable.slugId,
            bannerPath: projectContentTable.bannerPath,
            bannerIsFullPath: projectContentTable.bannerIsFullPath,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(projectContentTable, activeProjectContent)
        .leftJoin(
            mediaAssetTable,
            eq(mediaAssetTable.id, projectContentTable.bannerMediaAssetId),
        )
        .leftJoin(projectPublicSlugTable, and(currentSlug, listedProject))
        .leftJoin(
            conversationLinkTable,
            eq(
                conversationLinkTable.targetConversationId,
                conversationTable.id,
            ),
        )
        .leftJoin(
            source,
            and(
                eq(source.id, conversationLinkTable.sourceConversationId),
                eq(source.projectId, projectPublicSlugTable.projectId),
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                publishedConversation,
                belongsToRequestedProject,
            ),
        )
        .limit(1);
    const row = rows.at(0);
    if (!row) return undefined;
    const { sourceType, sourceTitle, sourceSlugId, sourceIndexed, ...link } =
        row;
    return {
        ...link,
        linkedConversation:
            sourceType === "gathering" || sourceType === "polis"
                ? {
                      conversationType: sourceType,
                      title: toUnionUndefined(sourceTitle),
                      conversationSlugId: sourceIndexed
                          ? toUnionUndefined(sourceSlugId)
                          : undefined,
                  }
                : undefined,
    };
}

export async function matchConversationProjects({
    db,
    request,
}: {
    db: PostgresJsDatabase;
    request: z.infer<typeof Dto.matchConversationProjectsRequest>;
}): Promise<z.infer<typeof Dto.matchConversationProjectsResponse>> {
    const projectSlugIds = request.projectInvitationAddresses.map((address) =>
        address.slice(projectInvitationPrefix.length),
    );
    const rows = await getPrimaryDatabase(db)
        .select({
            conversationSlugId: conversationTable.slugId,
            projectSlugId: projectTable.slugId,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .innerJoin(projectContentTable, activeProjectContent)
        .where(
            and(
                publishedConversation,
                shareableProject,
                inArray(conversationTable.slugId, request.conversationSlugIds),
                inArray(projectTable.slugId, projectSlugIds),
            ),
        );
    return {
        matches: rows.map(({ conversationSlugId, projectSlugId }) => ({
            conversationSlugId,
            projectInvitationAddress: `${projectInvitationPrefix}${projectSlugId}`,
        })),
    };
}
