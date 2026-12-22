import { createHash } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, asc, eq, exists, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationDraftTable as draft,
    conversationTable as conversation,
    organizationTable,
    projectOrganizationOwnershipTable as ownership,
    projectTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { createConversationDraftService } from "./conversationDraft.js";
import {
    activeDraft,
    eligibleOwners,
    resolveManagementProject,
} from "./draftManagementAccess.js";
import {
    cleanupRemovedConversationExports,
    retirePublishedConversation,
} from "./post.js";
import { cleanupProjectDocumentStorage } from "./projectDocument.js";
import {
    lockListedProjectOrganizations,
    revokeProjectOwnershipInvitations,
} from "./projectOwnership.js";
import { readManagedProjectPresentation } from "./projectPage.js";
import { queueSourceInvalidationEvent } from "./realtimeEventOutbox.js";

type Target = z.infer<typeof Dto.workspaceDeletionTarget>;
type Review = z.infer<typeof Dto.workspaceDeletionReview>;
type Discard = ReturnType<typeof createConversationDraftService>["discard"];
interface Scope {
    db: PostgresJsDatabase;
    userId: string;
    target: Target;
    displayLanguage: SupportedDisplayLanguageCodes;
}

function authorizedProject({
    db,
    userId,
    target,
}: Omit<Scope, "displayLanguage">) {
    const capability =
        target.kind === "draft"
            ? "conversation_create"
            : target.kind === "project"
              ? "project_delete"
              : "conversation_delete";
    // Retained ownership permits a minimal outcome read after deletion.
    // A stranger or a former member cannot distinguish the tombstone from a missing ID.
    return db
        .select({ id: projectTable.id, deletedAt: projectTable.deletedAt })
        .from(projectTable)
        .where(
            and(
                eq(projectTable.slugId, target.projectSlugId),
                exists(
                    eligibleOwners({
                        db,
                        userId,
                        roles: organizationRolesWithCapability(capability),
                    }),
                ),
            ),
        );
}

type Prepared =
    | { review: Review; apply?: never }
    | {
          review: Extract<Review, { reviewToken: string }>;
          apply: (
              discard: Discard,
          ) => Promise<(() => Promise<void>) | undefined>;
      };

async function prepare({
    db,
    tx,
    target,
    userId,
    displayLanguage,
    writing,
}: Scope & { tx: PostgresTransaction; writing: boolean }): Promise<Prepared> {
    const scope = { db: tx, userId, target };
    const initial = (await authorizedProject(scope)).at(0);
    if (!initial) throw httpErrors.notFound();
    if (writing) {
        // Same actor → owner organizations → project order as ownership changes.
        // Creation/publication also locks the project before adding a child.
        await tx
            .select({ id: userTable.id })
            .from(userTable)
            .where(eq(userTable.id, userId))
            .for("no key update");
        await lockListedProjectOrganizations({
            db: tx,
            projectId: initial.id,
            organizationIds: [],
            requireListed: false,
        });
        await tx
            .select({ id: projectTable.id })
            .from(projectTable)
            .where(eq(projectTable.id, initial.id))
            .for("update");
    }
    const row = writing ? (await authorizedProject(scope)).at(0) : initial;
    if (!row) throw httpErrors.notFound();
    if (row.deletedAt !== null) {
        if (target.kind !== "project") throw httpErrors.notFound();
        return { review: { kind: "removed" } };
    }
    const project = await resolveManagementProject({
        db: tx,
        userId,
        projectId: row.id,
    });
    if (!project) throw httpErrors.notFound();
    const token = (...fields: unknown[]) =>
        createHash("sha256")
            .update(
                JSON.stringify([
                    userId,
                    target.kind,
                    target.projectSlugId,
                    ...fields,
                ]),
            )
            .digest("hex");

    if (target.kind === "draft") {
        const item = (
            await tx
                .select({
                    id: draft.id,
                    revision: draft.revision,
                    publishedAt: draft.publishedAt,
                    deletedAt: draft.deletedAt,
                    title: sql<
                        string | null
                    >`${draft.content}->>'conversationTitle'`,
                })
                .from(draft)
                .where(
                    and(
                        eq(draft.projectId, row.id),
                        eq(draft.slugId, target.draftSlugId),
                    ),
                )
        ).at(0);
        if (!item) throw httpErrors.notFound();
        if (item.deletedAt !== null) return { review: { kind: "removed" } };
        if (item.publishedAt !== null)
            throw httpErrors.conflict("Draft has been published");
        return {
            review: {
                kind: "draft",
                title: item.title ?? "",
                reviewToken: token(target.draftSlugId, item.revision),
            },
            apply: async (discard) => {
                await discard({
                    database: tx,
                    userId,
                    request: {
                        draftId: item.id,
                        expectedRevision: item.revision,
                    },
                });
                return undefined;
            },
        };
    }
    if (target.kind === "conversation") {
        const query = tx
            .select({
                id: conversation.id,
                contentId: conversation.currentContentId,
                deletedAt: conversation.deletedAt,
                isClosed: conversation.isClosed,
            })
            .from(conversation)
            .where(
                and(
                    eq(conversation.projectId, row.id),
                    eq(conversation.slugId, target.conversationSlugId),
                ),
            );
        const item = (await (writing ? query.for("no key update") : query)).at(
            0,
        );
        if (!item) throw httpErrors.notFound();
        if (item.deletedAt !== null) return { review: { kind: "removed" } };
        if (item.contentId === null) throw httpErrors.notFound();
        const { conversations } = await readManagedProjectPresentation({
            db: tx,
            project,
            displayLanguage,
            conversationSlugIds: [target.conversationSlugId],
        });
        const card = conversations.get(target.conversationSlugId);
        if (!card) throw httpErrors.notFound();
        return {
            review: {
                kind: "conversation",
                title: card.title,
                isClosed: item.isClosed,
                reviewToken: token(
                    target.conversationSlugId,
                    item.contentId,
                    card.title,
                    item.isClosed,
                ),
            },
            apply: async () => {
                await retirePublishedConversation({
                    tx,
                    conversationId: item.id,
                });
                return () =>
                    cleanupRemovedConversationExports({
                        db,
                        conversationId: item.id,
                    });
            },
        };
    }
    const activeConversations = await tx
        .select({ id: conversation.id })
        .from(conversation)
        .where(
            and(
                eq(conversation.projectId, row.id),
                isNull(conversation.deletedAt),
                or(
                    isNotNull(conversation.currentContentId),
                    eq(conversation.isImporting, true),
                ),
            ),
        )
        .limit(1);
    if (activeConversations.length) return { review: { kind: "blocked" } };
    const activeDrafts = await tx
        .select({ draftId: draft.id, expectedRevision: draft.revision })
        .from(draft)
        .where(and(eq(draft.projectId, row.id), activeDraft))
        .orderBy(asc(draft.id));
    const owners = await tx
        .select({
            id: organizationTable.slugId,
            name: organizationTable.displayName,
        })
        .from(ownership)
        .innerJoin(
            organizationTable,
            eq(organizationTable.id, ownership.organizationId),
        )
        .where(
            and(
                eq(ownership.projectId, row.id),
                isNull(ownership.deletedAt),
                isNull(organizationTable.deletedAt),
            ),
        )
        .orderBy(asc(organizationTable.id));
    const { title } = await readManagedProjectPresentation({
        db: tx,
        project,
        displayLanguage,
        conversationSlugIds: [],
    });
    return {
        review: {
            kind: "project",
            title,
            owners: owners.map(({ name }) => name),
            reviewToken: token(
                project.projectContentId,
                title,
                owners,
                activeDrafts,
            ),
        },
        apply: async (discard) => {
            // Discard needs the project's active ownership and also retires generation jobs.
            for (const request of activeDrafts) {
                await discard({ database: tx, userId, request });
            }
            const now = new Date();
            await tx
                .update(projectTable)
                .set({
                    directoryVisibility: "unlisted",
                    deletedAt: now,
                    updatedAt: now,
                })
                .where(eq(projectTable.id, row.id));
            await revokeProjectOwnershipInvitations({
                db: tx,
                projectId: row.id,
                userId,
                removed: "project",
            });
            await queueSourceInvalidationEvent(tx);
            return async () => {
                try {
                    await cleanupProjectDocumentStorage({
                        db,
                        projectSlug: project.projectSlug,
                    });
                } catch (error) {
                    logApiError({
                        logger: log,
                        level: "error",
                        event: {
                            event: "application_error",
                            failure: "documentCleanup",
                        },
                        error,
                    });
                }
            };
        },
    };
}

export async function readWorkspaceDeletion(scope: Scope): Promise<Review> {
    return await getPrimaryDatabase(scope.db).transaction(
        async (tx) => (await prepare({ ...scope, tx, writing: false })).review,
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function confirmWorkspaceDeletion({
    reviewToken,
    discard,
    ...scope
}: Scope & { reviewToken: string; discard: Discard }): Promise<
    z.infer<typeof Dto.workspaceDeletionResult>
> {
    const cleanup = await getPrimaryDatabase(scope.db).transaction(
        async (tx) => {
            const prepared = await prepare({ ...scope, tx, writing: true });
            // A second facilitator may have acted since review. The subsequent
            // signed read distinguishes its tombstone from a changed live item.
            if (!prepared.apply || prepared.review.reviewToken !== reviewToken)
                throw httpErrors.conflict("Deletion review changed");
            return await prepared.apply(discard);
        },
    );
    await cleanup?.();
    return { kind: "removed" };
}
