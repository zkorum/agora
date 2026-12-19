import { httpErrors } from "@fastify/sensible";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationDraftTable as draft,
    conversationTable as conversation,
    projectTable,
} from "@/shared-backend/schema.js";
import {
    activeDraft,
    canAccessProject,
    draftSourceManagementRoles,
    publishedSource,
} from "./draftManagementAccess.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import { eligibleGatheringResponseVersions } from "./gatheringEligibility.js";
import { readGatheringAnswersByContentId } from "./gatheringPersistence.js";
import {
    readLinkedMappingCatalogue,
    readLinkedMappingOpinions,
} from "./linkedMappingOpinions.js";
import { resolveManagementProject } from "./managementLinks.js";
import { readProjectOrderMembers } from "./projectConversationOrder.js";
import { readManagedProjectPresentation } from "./projectPage.js";

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
    projectSlugId: string;
}

function publishedCatalogSource(conversationSlugId: string | null) {
    if (conversationSlugId)
        return { kind: "published" as const, conversationSlugId };
}

export async function listWorkshopSources({
    db,
    userId,
    projectSlugId,
    displayLanguage,
}: Scope & { displayLanguage: SupportedDisplayLanguageCodes }): Promise<
    z.infer<typeof Dto.linkedSourceCatalog>
> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const project = await resolveManagementProject({
                db: tx,
                userId,
                projectSlugId,
            });
            if (
                !project?.canReadDrafts ||
                !(await tx.$count(
                    projectTable,
                    and(
                        eq(projectTable.id, project.projectId),
                        canAccessProject({
                            db: tx,
                            userId,
                            roles: draftSourceManagementRoles,
                        }),
                    ),
                ))
            )
                throw httpErrors.notFound();
            const members = await readProjectOrderMembers({
                db: tx,
                projectId: project.projectId,
            });
            const presentation = await readManagedProjectPresentation({
                db: tx,
                project,
                displayLanguage,
                conversationSlugIds: members.map(
                    (row) => row.conversationSlugId,
                ),
            });
            const published = members.flatMap((member) => {
                const card = presentation.conversations.get(
                    member.conversationSlugId,
                );
                return card
                    ? [
                          {
                              slugId: card.conversationSlugId,
                              title: card.title,
                              status: card.status,
                              conversationType: card.conversationType,
                              source: publishedCatalogSource(
                                  member.sourceConversationSlugId,
                              ),
                          },
                      ]
                    : [];
            });
            const planned = alias(draft, "workshop_source_draft");
            const drafts = await tx
                .select({
                    slugId: draft.slugId,
                    conversationType: draft.conversationType,
                    title: sql<
                        string | null
                    >`${draft.content}->>'conversationTitle'`,
                    selected: sql<
                        string | null
                    >`${draft.content}->'linkedConversation'->>'sourceConversationSlugId'`,
                    planned: planned.slugId,
                    started: conversation.slugId,
                })
                .from(draft)
                .leftJoin(
                    planned,
                    and(
                        eq(planned.projectId, draft.projectId),
                        isNull(planned.deletedAt),
                        eq(
                            planned.slugId,
                            sql<string>`${draft.content}->>'sourceDraftSlugId'`,
                        ),
                    ),
                )
                .leftJoin(
                    conversation,
                    and(
                        eq(conversation.id, planned.publishedConversationId),
                        eq(conversation.projectId, draft.projectId),
                        publishedSource,
                    ),
                )
                .where(and(eq(draft.projectId, project.projectId), activeDraft))
                .orderBy(asc(draft.createdAt), asc(draft.id));
            return {
                sources: [
                    ...published,
                    ...drafts.map((row) => ({
                        slugId: row.slugId,
                        conversationType: row.conversationType,
                        status: "draft" as const,
                        title: row.title ?? "",
                        source:
                            publishedCatalogSource(row.selected ?? row.started) ??
                            (row.planned
                                ? { kind: "draft" as const, draftSlugId: row.planned }
                                : undefined),
                    })),
                ],
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readGatheringSourcePage({
    tx,
    conversationId,
    configId,
    beforeId,
    limit,
}: {
    tx: PostgresTransaction;
    conversationId: number;
    configId: number;
    beforeId?: number;
    limit: number;
}) {
    const responseFormat = await readGatheringFormat({ tx, configId });
    const eligible = eligibleGatheringResponseVersions({
        db: tx,
        conversationId,
    });
    const rows = await tx
        .select({
            id: eligible.id,
            responseSlugId: eligible.responseSlugId,
            contentId: eligible.contentId,
            sourceVersion: eligible.sourceVersion,
        })
        .from(eligible)
        .where(beforeId === undefined ? undefined : lt(eligible.id, beforeId))
        .orderBy(desc(eligible.id))
        .limit(limit + 1);
    const page = rows.slice(0, limit);
    const byId = await readGatheringAnswersByContentId({
        tx,
        contentIds: page.map((row) => row.contentId),
    });
    return {
        responseFormat,
        responses: page.map(({ responseSlugId, sourceVersion, contentId }) => {
            const answers = byId.get(contentId);
            if (answers?.length !== responseFormat.length)
                throw new Error("Gathering response does not match its format");
            return { responseSlugId, sourceVersion, answers };
        }),
        nextBeforeId: rows.length > limit ? page.at(-1)?.id : undefined,
    };
}

async function requireWorkshopSource({
    tx,
    userId,
    request,
}: {
    tx: PostgresTransaction;
    userId: string;
    request: z.infer<typeof Dto.linkedSourceRequest>;
}) {
    const sources = await tx
        .select({
            id: conversation.id,
            type: conversation.conversationType,
            configId: conversation.gatheringConfigId,
        })
        .from(projectTable)
        .innerJoin(conversation, eq(conversation.projectId, projectTable.id))
        .where(
            and(
                eq(projectTable.slugId, request.projectSlugId),
                eq(conversation.slugId, request.sourceConversationSlugId),
                publishedSource,
                inArray(conversation.conversationType, ["gathering", "polis"]),
                canAccessProject({
                    db: tx,
                    userId,
                    roles: draftSourceManagementRoles,
                }),
            ),
        );
    const source = sources.at(0);
    if (!source) throw httpErrors.notFound();
    return source;
}

export async function readWorkshopMappingCatalogue({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.linkedSourceRequest>;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const source = await requireWorkshopSource({ tx, userId, request });
            if (source.type !== "polis") throw httpErrors.notFound();
            return await readLinkedMappingCatalogue({
                tx,
                conversationId: source.id,
            });
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readWorkshopSourcePage({
    db,
    userId,
    request,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: z.infer<typeof Dto.linkedSourcePageRequest>;
}): Promise<z.infer<typeof Dto.linkedSourcePageResponse>> {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const source = await requireWorkshopSource({ tx, userId, request });
            let cursor: unknown;
            if (request.cursor) {
                try {
                    cursor = JSON.parse(
                        Buffer.from(request.cursor, "base64url").toString(
                            "utf8",
                        ),
                    );
                } catch {
                    throw httpErrors.badRequest("Invalid source page cursor");
                }
            }
            if (source.type === "gathering" && source.configId !== null) {
                const parsed =
                    Dto.listLinkedGatheringResponsesRequest.shape.beforeId.safeParse(
                        cursor,
                    );
                if (!parsed.success)
                    throw httpErrors.badRequest("Invalid source page cursor");
                const { nextBeforeId, ...page } = await readGatheringSourcePage(
                    {
                        tx,
                        configId: source.configId,
                        conversationId: source.id,
                        beforeId: parsed.data,
                        limit: 100,
                    },
                );
                return {
                    ...page,
                    sourceType: "gathering",
                    nextCursor: encodeCursor(nextBeforeId),
                };
            }
            if (source.type !== "polis") throw httpErrors.notFound();
            const parsed =
                Dto.listLinkedMappingOpinionsRequest.shape.after.safeParse(
                    cursor,
                );
            if (!parsed.success)
                throw httpErrors.badRequest("Invalid source page cursor");
            const { next, opinions } = await readLinkedMappingOpinions({
                tx,
                conversationId: source.id,
                after: parsed.data,
                limit: 100,
            });
            return {
                opinions,
                sourceType: "polis",
                nextCursor: encodeCursor(next),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

function encodeCursor(value: unknown) {
    return value === undefined
        ? undefined
        : Buffer.from(JSON.stringify(value)).toString("base64url");
}
