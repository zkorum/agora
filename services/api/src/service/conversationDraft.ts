import { httpErrors } from "@fastify/sensible";
import {
    and,
    desc,
    eq,
    exists,
    getColumns,
    inArray,
    isNotNull,
    isNull,
    lt,
    or,
    sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationDraftTable as draftTable,
    gatheringToPolisGenerationTable as jobs,
    conversationContentTable,
    conversationTable,
    gatheringConfigTable,
    projectTable,
} from "@/shared-backend/schema.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import {
    activeDraft,
    publishedSource,
    createRoles,
    draftSourceManagementRoles,
    eligibleOwners,
    canAccessProject,
    managedLinkedSource,
} from "./draftManagementAccess.js";
import { Dto } from "@/shared/types/dto.js";
import { duplicateConversationTitle } from "@/shared/duplicateConversationTitle.js";
import { toUnionUndefined } from "@/shared/shared.js";
import {
    checkDraftDocument,
    linkedDraftContent,
    parseDraftPublication,
    prepareDraftContent,
    readDraftContent,
    splitDraftDocument,
    type DraftContent,
    type DraftLinkedConversation,
    type StoredLinkedPrioritizingItem,
} from "./conversationDraftContent.js";
import {
    resolveCurrentVersionPins,
    resolveDraftLinkedConversation,
} from "./draftLinkedConversation.js";
import type { DraftPublicationSource } from "./post.js";
import {
    applyMappingSuggestionReviews,
    prepareMappingSuggestionReviews,
} from "./draftMappingSuggestions.js";
import {
    applyLinkedPrioritizingItemEdits,
    linkedItemOriginKind,
    linkedPrioritizingItemForEdit,
    prepareLinkedPrioritizingItemEdits,
} from "./draftLinkedPrioritizingItems.js";
import type { createConversationWriteService } from "./conversationWrite.js";
import {
    activeGeneration,
    generationColumns,
    generationSummary,
    type GenerationRow,
    enqueueGatheringToPolisGeneration,
    retireGatheringToPolisGeneration,
    retryFailedGatheringToPolisGeneration,
    type GatheringToPolisGenerationConfig,
} from "./gatheringToPolisGeneration.js";
import {
    getProjectLanguageSettings,
    lockConversationCreateTarget,
} from "./projectAccess.js";
import type { InheritableProjectLanguageSettingsInput } from "./translationLanguageSetting.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import {
    eligibleGatheringResponseVersions,
    gatheringSelectionIsCurrent,
} from "./gatheringEligibility.js";
import { readGatheringAnswersByContentId } from "./gatheringPersistence.js";
import { readLinkedMappingOpinions } from "./linkedMappingOpinions.js";
import {
    readDraftForDuplicate,
    readSettingsForDuplicate,
} from "./duplicateConversation.js";
import { getConversationMultilingualSetting } from "./conversationMultilingual.js";
import {
    getManualMultilingualSettingsFromEffectiveTargets,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";

type DraftRow = typeof draftTable.$inferSelect;
type DraftMutation = z.infer<typeof Dto.mutateConversationDraftRequest>;
type DraftProjectTarget = { projectSlug: string } | { projectId: number };
type DraftChange =
    | {
          kind: "save";
          content: DraftContent;
          selection?: DraftLinkedConversation | null;
          reviews: z.infer<
              typeof Dto.saveConversationDraftRequest
          >["mappingSuggestionReviews"];
          edits: z.infer<
              typeof Dto.saveConversationDraftRequest
          >["linkedPrioritizingItemEdits"];
      }
    | { kind: "link"; selection: DraftLinkedConversation | null }
    | { kind: "discard" };
interface AuthorizedRequest<T> {
    userId: string;
    request: T;
}

const summaryColumns = {
    id: draftTable.id,
    revision: draftTable.revision,
    conversationType: draftTable.conversationType,
    createdAt: draftTable.createdAt,
    updatedAt: draftTable.updatedAt,
};
function draftNotFound() {
    return httpErrors.notFound("Conversation draft not found");
}

function checkRevision({
    revision,
    expectedRevision,
}: {
    revision: number;
    expectedRevision: number;
}) {
    if (revision !== expectedRevision) {
        throw httpErrors.conflict("Conversation draft revision changed");
    }
}

function toSummary({
    draft,
    projectSlug,
    conversationTitle,
}: {
    draft: Pick<DraftRow, keyof typeof summaryColumns>;
    projectSlug: string;
    conversationTitle: string | undefined;
}): z.infer<typeof Dto.conversationDraftSummary> {
    return {
        id: draft.id,
        revision: draft.revision,
        conversationType: draft.conversationType,
        createdAt: draft.createdAt.toISOString(),
        updatedAt: draft.updatedAt.toISOString(),
        projectSlug,
        conversationTitle,
    };
}

function toDraft({
    draft,
    projectSlug,
    generation,
}: {
    draft: Pick<DraftRow, keyof typeof summaryColumns | "content">;
    projectSlug: string;
    generation?: GenerationRow | null;
}): z.infer<typeof Dto.conversationDraft> {
    const {
        content,
        linkedConversation,
        linkedPrioritizingItems,
        mappingSuggestions,
    } = splitDraftDocument(draft.content);
    const parsed = readDraftContent({
        content,
        conversationType: draft.conversationType,
    });
    return {
        ...toSummary({
            draft,
            projectSlug,
            conversationTitle: parsed.conversationTitle,
        }),
        content: parsed,
        mappingSuggestions,
        linkedConversation,
        mappingGeneration: generation
            ? generationSummary(generation)
            : undefined,
        linkedPrioritizingItems: linkedPrioritizingItems?.map(
            linkedPrioritizingItemForEdit,
        ),
    };
}

async function getDraftProjectScope({
    db,
    userId,
    target,
}: {
    db: PostgresJsDatabase;
    userId: string;
    target: DraftProjectTarget;
}) {
    const owner = eligibleOwners({ db, userId }).as("eligible_draft_owner");
    const owners = await db
        .select({
            projectId: projectTable.id,
            projectSlug: projectTable.slug,
            participationMode: projectTable.participationMode,
            organizationId: owner.organizationId,
            organizationSlug: owner.organizationSlug,
            isPersonalOrganization: owner.isPersonalOrganization,
        })
        .from(projectTable)
        // Each row is one eligible owner of this single project.
        .innerJoinLateral(owner, sql`true`)
        .where(
            and(
                isNull(projectTable.deletedAt),
                "projectId" in target
                    ? eq(projectTable.id, target.projectId)
                    : eq(projectTable.slug, target.projectSlug),
            ),
        )
        .orderBy(owner.organizationId);
    const first = owners.at(0);
    if (first === undefined) throw draftNotFound();
    return { project: first, owners };
}

async function lockDraftProject({
    tx,
    userId,
    target,
}: {
    tx: PostgresTransaction;
    userId: string;
    target: DraftProjectTarget;
}) {
    const { project } = await getDraftProjectScope({ db: tx, userId, target });
    if (
        !(await lockConversationCreateTarget({
            db: tx,
            userId,
            target: project,
        }))
    ) {
        throw draftNotFound();
    }
    // Use a fresh SELECT after waiting on account/organization/project locks.
    const locked = await getDraftProjectScope({ db: tx, userId, target });
    if (locked.project.projectId !== project.projectId) throw draftNotFound();
    return locked.project;
}

async function lockDraft({
    tx,
    draftId,
    includeContent,
}: {
    tx: PostgresTransaction;
    draftId: string;
    includeContent: boolean;
}) {
    const state = (
        await tx
            .select({
                revision: draftTable.revision,
                ...(includeContent && { content: draftTable.content }),
                conversationType: draftTable.conversationType,
                publishedAt: draftTable.publishedAt,
                publishedConversationId: draftTable.publishedConversationId,
            })
            .from(draftTable)
            .where(
                and(eq(draftTable.id, draftId), isNull(draftTable.deletedAt)),
            )
            .for("update")
    ).at(0);
    if (state === undefined) throw draftNotFound();
    return state;
}

async function replayPublication({
    db,
    userId,
    projectId,
    publishedConversationId,
}: {
    db: PostgresJsDatabase;
    userId: string;
    projectId: number;
    publishedConversationId: number | null;
}) {
    if (publishedConversationId === null) throw draftNotFound();
    const published = (
        await db
            .select({ conversationSlugId: conversationTable.slugId })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(
                and(
                    eq(conversationTable.id, publishedConversationId),
                    eq(projectTable.id, projectId),
                    canAccessProject({ db, userId }),
                    isNull(conversationTable.deletedAt),
                    isNotNull(conversationTable.currentContentId),
                ),
            )
    ).at(0);
    if (published === undefined) throw draftNotFound();
    return published;
}

function sameProjectLanguageSettings({
    before,
    after,
}: {
    before: InheritableProjectLanguageSettingsInput;
    after: InheritableProjectLanguageSettingsInput;
}): boolean {
    return (
        before.dynamicTranslationEnabled === after.dynamicTranslationEnabled &&
        before.defaultLanguageCode === after.defaultLanguageCode &&
        before.targetLanguageCodes.toSorted().join(",") ===
            after.targetLanguageCodes.toSorted().join(",")
    );
}

export function createConversationDraftService({
    db,
    createConversation,
    gatheringToPolisConfig,
}: {
    db: PostgresJsDatabase;
    gatheringToPolisConfig?: GatheringToPolisGenerationConfig;
    createConversation: ReturnType<
        typeof createConversationWriteService
    >["create"];
}) {
    const primary = getPrimaryDatabase(db);

    async function create({
        request,
        userId,
    }: AuthorizedRequest<z.infer<typeof Dto.createConversationDraftRequest>>) {
        return await primary.transaction(async (tx) => {
            const { projectId, projectSlug } = await lockDraftProject({
                tx,
                userId,
                target: request,
            });
            const [draft] = await tx
                .insert(draftTable)
                .values({
                    projectId,
                    createdByUserId: userId,
                    conversationType: request.conversationType,
                })
                .returning({ ...summaryColumns, content: draftTable.content });
            return toDraft({ draft, projectSlug });
        });
    }

    async function readPublishedForDuplicate({
        tx,
        projectSlug,
        conversationSlugId,
        userId,
    }: {
        tx: PostgresTransaction;
        projectSlug: string;
        conversationSlugId: string;
        userId: string;
    }) {
        // One snapshot for current settings, ordered organizer seeds and survey
        // definitions. Lock the granting membership/ownership until draft creation.
        const sources = await tx
            .select({
                id: conversationTable.id,
                projectId: projectTable.id,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                isIndexed: conversationTable.isIndexed,
                gatheringConfigId: conversationTable.gatheringConfigId,
                participationMode: conversationTable.participationMode,
                participationModeSettingsSource:
                    conversationTable.participationModeSettingsSource,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                languageCode: conversationContentTable.sourceLanguageCode,
            })
            .from(projectTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.projectId, projectTable.id),
            )
            .innerJoin(
                conversationContentTable,
                and(
                    eq(
                        conversationContentTable.id,
                        conversationTable.currentContentId,
                    ),
                    eq(
                        conversationContentTable.conversationId,
                        conversationTable.id,
                    ),
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    isNull(projectTable.deletedAt),
                    eq(conversationTable.slugId, conversationSlugId),
                    publishedSource,
                    exists(
                        eligibleOwners({
                            db: tx,
                            userId,
                            roles: draftSourceManagementRoles,
                        }).for("share"),
                    ),
                ),
            )
            .for("share", { of: [projectTable, conversationTable] });
        const source = sources.at(0);
        if (source === undefined)
            throw httpErrors.notFound("Conversation to duplicate not found");
        const settings = await readSettingsForDuplicate({
            tx,
            conversationId: source.id,
            gatheringConfigId: source.gatheringConfigId,
        });
        const multilingualSetting =
            source.languageSettingsSource === "conversation_override"
                ? getManualMultilingualSettingsFromEffectiveTargets({
                      effectiveMultilingualSettings:
                          await getConversationMultilingualSetting({
                              db: tx,
                              conversationId: source.id,
                          }),
                      detectedTargetLanguageCode:
                          sourceLanguageToDisplayLanguage({
                              sourceLanguageCode: source.languageCode,
                          }),
                  })
                : undefined;
        return {
            projectId: source.projectId,
            settings: {
                ...settings,
                conversationTitle: source.title,
                conversationBody: source.body ?? undefined,
                isIndexed: source.isIndexed,
                participationModeSettingsSource:
                    source.participationModeSettingsSource,
                participationMode:
                    source.participationModeSettingsSource ===
                    "conversation_override"
                        ? source.participationMode
                        : undefined,
                languageSettingsSource: source.languageSettingsSource,
                multilingualSetting,
            } satisfies DraftContent,
        };
    }

    async function duplicate({
        request,
        userId,
        displayLanguage,
    }: AuthorizedRequest<z.infer<typeof Dto.duplicateConversationRequest>> & {
        displayLanguage: SupportedDisplayLanguageCodes;
    }): Promise<z.infer<typeof Dto.conversationDraft>> {
        const { projectSlug } = request;
        return await primary.transaction(
            async (tx) => {
                const { projectId, settings } =
                    "draftId" in request
                        ? await readDraftForDuplicate({
                              tx,
                              userId,
                              ...request,
                          })
                        : await readPublishedForDuplicate({
                              tx,
                              userId,
                              ...request,
                          });
                // This is a new write. The read schema also accepts legacy drafts
                // whose item documents exceed today's authoring limits.
                const parsed =
                    Dto.saveConversationDraftRequest.shape.content.safeParse({
                        ...settings,
                        conversationTitle: duplicateConversationTitle({
                            title: settings.conversationTitle,
                            displayLanguage,
                        }),
                    });
                if (!parsed.success)
                    throw httpErrors.badRequest(
                        "Conversation settings exceed the supported draft format",
                    );
                const { conversationType, ...content } = parsed.data;
                checkDraftDocument(content);
                const [draft] = await tx
                    .insert(draftTable)
                    .values({
                        projectId,
                        createdByUserId: userId,
                        conversationType,
                        content,
                    })
                    .returning(summaryColumns);
                return {
                    ...toSummary({
                        draft,
                        projectSlug,
                        conversationTitle: parsed.data.conversationTitle,
                    }),
                    content: parsed.data,
                };
            },
            { isolationLevel: "repeatable read" },
        );
    }

    async function list({
        request: { projectSlug, before, limit },
        userId,
    }: AuthorizedRequest<
        z.infer<typeof Dto.listConversationDraftsRequest>
    >): Promise<z.infer<typeof Dto.listConversationDraftsResponse>> {
        const cursorTime =
            before === undefined ? undefined : new Date(before.createdAt);
        const older =
            before === undefined || cursorTime === undefined
                ? undefined
                : or(
                      lt(draftTable.createdAt, cursorTime),
                      and(
                          eq(draftTable.createdAt, cursorTime),
                          lt(draftTable.id, before.id),
                      ),
                  );
        // The outer project row distinguishes an empty page from missing access.
        const rows = await primary
            .select({
                draft: {
                    ...summaryColumns,
                    // Extract the title without transferring the JSON document.
                    conversationTitle: sql<
                        string | null
                    >`${draftTable.content}->>'conversationTitle'`,
                },
            })
            .from(projectTable)
            .leftJoin(
                draftTable,
                and(
                    eq(draftTable.projectId, projectTable.id),
                    activeDraft,
                    older,
                ),
            )
            .where(
                and(
                    eq(projectTable.slug, projectSlug),
                    canAccessProject({ db: primary, userId }),
                ),
            )
            .orderBy(desc(draftTable.createdAt), desc(draftTable.id))
            .limit(limit + 1);
        if (rows.length === 0) throw draftNotFound();
        const drafts = rows.slice(0, limit).flatMap(({ draft }) => {
            if (draft === null) return [];
            const { conversationTitle, ...summary } = draft;
            return [
                toSummary({
                    draft: summary,
                    projectSlug,
                    conversationTitle: conversationTitle ?? undefined,
                }),
            ];
        });
        const last = drafts.at(-1);
        return {
            drafts,
            nextCursor:
                rows.length > limit && last !== undefined
                    ? { id: last.id, createdAt: last.createdAt }
                    : undefined,
        };
    }

    async function get({
        request: { draftId },
        userId,
    }: AuthorizedRequest<z.infer<typeof Dto.conversationDraftRequest>>) {
        return await primary.transaction(
            async (tx) => {
                const row = (
                    await tx
                        .select({
                            draft: {
                                ...summaryColumns,
                                content: draftTable.content,
                            },
                            projectSlug: projectTable.slug,
                            generation: generationColumns,
                        })
                        .from(draftTable)
                        .leftJoin(
                            jobs,
                            and(
                                eq(jobs.draftId, draftTable.id),
                                isNull(jobs.deletedAt),
                            ),
                        )
                        .innerJoin(
                            projectTable,
                            eq(projectTable.id, draftTable.projectId),
                        )
                        .where(
                            and(
                                eq(draftTable.id, draftId),
                                activeDraft,
                                canAccessProject({ db: tx, userId }),
                                or(
                                    isNull(jobs.id),
                                    canAccessProject({
                                        db: tx,
                                        userId,
                                        roles: draftSourceManagementRoles,
                                    }),
                                ),
                            ),
                        )
                ).at(0);
                if (row === undefined) throw draftNotFound();
                const draft = toDraft(row);
                if (draft.content.conversationType === "polis")
                    await verifyGatheringSourceAccess({
                        tx,
                        userId,
                        draftId,
                        selection: draft.linkedConversation,
                        hasReview: draft.mappingSuggestions !== undefined,
                    });
                return draft;
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function verifyGatheringSourceAccess({
        tx,
        userId,
        draftId,
        selection,
        hasReview,
    }: {
        tx: PostgresTransaction;
        userId: string;
        draftId: string;
        selection: DraftLinkedConversation | undefined;
        hasReview: boolean;
    }) {
        if (selection?.sourceType !== "gathering") return;
        const row = (
            await tx
                .select({ sourceId: conversationTable.id })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.projectId, projectTable.id),
                )
                .where(
                    managedLinkedSource({
                        db: tx,
                        draftId,
                        userId,
                        sourceConversationSlugId:
                            selection.sourceConversationSlugId,
                    }),
                )
        ).at(0);
        if (!row) throw draftNotFound();
        if (!hasReview) return;
        if (
            !selection.selectedResponses ||
            !(await gatheringSelectionIsCurrent({
                db: tx,
                sourceId: row.sourceId,
                versions: selection.selectedResponses.map(
                    (pin) => pin.sourceVersion,
                ),
            }))
        )
            throw httpErrors.conflict(
                "The selected Gathering responses have changed",
            );
    }

    async function mutate({
        request: { draftId, expectedRevision },
        userId,
        change,
    }: AuthorizedRequest<DraftMutation> & { change: DraftChange }) {
        const project = (
            await primary
                .select({ projectId: draftTable.projectId })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .where(
                    and(
                        eq(draftTable.id, draftId),
                        activeDraft,
                        canAccessProject({ db: primary, userId }),
                    ),
                )
        ).at(0);
        if (project === undefined) throw draftNotFound();
        // Sanitize and bound input before acquiring write locks.
        const settings =
            change.kind === "save"
                ? prepareDraftContent(change.content)
                : undefined;
        const edits = prepareLinkedPrioritizingItemEdits(
            change.kind === "save" ? change.edits : undefined,
        );
        const reviews = prepareMappingSuggestionReviews(
            change.kind === "save" ? change.reviews : undefined,
        );
        return await primary.transaction(async (tx) => {
            const { projectSlug } = await lockDraftProject({
                tx,
                userId,
                target: project,
            });
            const state = await lockDraft({
                tx,
                draftId,
                includeContent: change.kind !== "discard",
            });
            if (state.publishedAt !== null) throw draftNotFound();
            checkRevision({ revision: state.revision, expectedRevision });
            if (
                settings !== undefined &&
                settings.conversationType !== state.conversationType
            ) {
                throw httpErrors.badRequest(
                    "Conversation draft type cannot change",
                );
            }
            const now = new Date();
            let document: Record<string, unknown> = {};
            let generation =
                state.conversationType === "polis"
                    ? (
                          await tx
                              .select(generationColumns)
                              .from(jobs)
                              .where(activeGeneration(draftId))
                      ).at(0)
                    : undefined;
            if (
                generation &&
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
                throw draftNotFound();
            if (change.kind !== "discard") {
                const stored = splitDraftDocument(state.content);
                const draftContent =
                    settings ??
                    readDraftContent({
                        conversationType: state.conversationType,
                        content: stored.content,
                    });
                // Pin-only drafts from before document generation hydrate on the next save.
                const pinsToHydrate =
                    (state.conversationType === "prioritizing" &&
                        stored.linkedPrioritizingItems === undefined) ||
                    (state.conversationType === "polis" &&
                        !generation &&
                        stored.mappingSuggestions === undefined)
                        ? stored.linkedConversation
                        : undefined;
                const selection =
                    change.selection === undefined
                        ? pinsToHydrate
                        : change.selection;
                if (
                    selection === undefined &&
                    state.conversationType === "polis"
                )
                    await verifyGatheringSourceAccess({
                        tx,
                        draftId,
                        userId,
                        selection: stored.linkedConversation,
                        hasReview: stored.mappingSuggestions !== undefined,
                    });
                const resolved =
                    selection === undefined
                        ? { ...stored, generation }
                        : await resolveSelection({
                              tx,
                              draftId,
                              userId,
                              projectId: project.projectId,
                              draftContent,
                              selection,
                              previous: stored,
                              generation,
                          });
                generation = resolved.generation;
                const {
                    linkedConversation,
                    linkedPrioritizingItems,
                    mappingSuggestions,
                } = resolved;
                const { conversationType: _type, ...content } =
                    linkedDraftContent({
                        content: draftContent,
                        linkedConversation,
                        savingSettings: change.kind === "save",
                        replacedGatheringSource:
                            selection !== undefined &&
                            stored.linkedConversation
                                ?.sourceConversationSlugId !==
                                linkedConversation?.sourceConversationSlugId,
                    });
                document = {
                    ...content,
                    linkedConversation,
                    mappingSuggestions: applyMappingSuggestionReviews({
                        suggestions: mappingSuggestions,
                        reviews,
                    }),
                    linkedPrioritizingItems: applyLinkedPrioritizingItemEdits({
                        items: linkedPrioritizingItems,
                        edits,
                    }),
                };
                checkDraftDocument(document);
            } else if (generation) {
                await retireGatheringToPolisGeneration(tx, draftId);
                generation = undefined;
            }
            const drafts = await tx
                .update(draftTable)
                .set({
                    revision: state.revision + 1,
                    updatedAt: now,
                    deletedAt: change.kind === "discard" ? now : undefined,
                    content: document,
                })
                .from(projectTable)
                .where(
                    and(
                        eq(draftTable.id, draftId),
                        eq(projectTable.id, draftTable.projectId),
                        canAccessProject({ db: tx, userId }),
                    ),
                )
                .returning(summaryColumns);
            const draft = drafts.at(0);
            if (draft === undefined) throw draftNotFound();
            return {
                draft: { ...draft, content: document },
                projectSlug,
                generation,
            };
        });
    }

    async function save({
        request,
        userId,
    }: AuthorizedRequest<z.infer<typeof Dto.saveConversationDraftRequest>>) {
        return toDraft(
            await mutate({
                request,
                userId,
                change: {
                    kind: "save",
                    content: request.content,
                    selection: request.linkedConversation,
                    edits: request.linkedPrioritizingItemEdits,
                    reviews: request.mappingSuggestionReviews,
                },
            }),
        );
    }

    async function discard(
        params: AuthorizedRequest<DraftMutation>,
    ): Promise<z.infer<typeof Dto.discardConversationDraftResponse>> {
        await mutate({ ...params, change: { kind: "discard" } });
        return { success: true };
    }

    async function setLinkedConversation({
        request,
        userId,
    }: AuthorizedRequest<
        z.infer<typeof Dto.setDraftLinkedConversationRequest>
    >) {
        return toDraft(
            await mutate({
                request,
                userId,
                change: { kind: "link", selection: request.linkedConversation },
            }),
        );
    }

    async function retryGatheringToPolisGeneration({
        request: { draftId, expectedRevision, generationId },
        userId,
    }: AuthorizedRequest<
        z.infer<typeof Dto.retryGatheringToPolisGenerationRequest>
    >) {
        return await primary.transaction(async (tx) => {
            const state = (
                await tx
                    .select({
                        content: draftTable.content,
                        revision: draftTable.revision,
                    })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .where(
                        and(
                            eq(draftTable.id, draftId),
                            activeDraft,
                            canAccessProject({
                                db: tx,
                                userId,
                                roles: draftSourceManagementRoles,
                            }),
                        ),
                    )
                    .for("update", { of: draftTable })
            ).at(0);
            if (!state) throw draftNotFound();
            const link = splitDraftDocument(state.content).linkedConversation;
            if (link?.sourceType !== "gathering" || !link.selectedResponses)
                throw draftNotFound();
            const source = await lockManagedLinkedSource({
                tx,
                draftId,
                userId,
                selection: link,
                lock: "share",
            });
            checkRevision({ revision: state.revision, expectedRevision });
            if (
                !(await gatheringSelectionIsCurrent({
                    db: tx,
                    sourceId: source.conversationId,
                    versions: link.selectedResponses.map(
                        (pin) => pin.sourceVersion,
                    ),
                }))
            )
                throw httpErrors.conflict(
                    "The selected Gathering responses have changed",
                );
            return await retryFailedGatheringToPolisGeneration({
                tx,
                draftId,
                generationId,
            });
        });
    }

    async function resolveSelection({
        tx,
        draftId,
        userId,
        projectId,
        draftContent,
        selection,
        previous,
        generation,
    }: {
        tx: PostgresTransaction;
        draftId: string;
        userId: string;
        projectId: number;
        draftContent: DraftContent;
        selection: DraftLinkedConversation | null;
        previous: ReturnType<typeof splitDraftDocument>;
        generation: GenerationRow | undefined;
    }) {
        if (selection === null) {
            if (generation) await retireGatheringToPolisGeneration(tx, draftId);
            return {
                generation: undefined,
                linkedConversation: undefined,
                linkedPrioritizingItems: undefined,
                mappingSuggestions: undefined,
            };
        }
        const source = await lockManagedLinkedSource({
            tx,
            draftId,
            userId,
            selection,
            lock: "share",
        });
        const sameSource =
            previous.linkedConversation?.sourceConversationSlugId ===
                selection.sourceConversationSlugId &&
            previous.linkedConversation.sourceType === selection.sourceType;
        const { generationAction, ...resolved } =
            await resolveDraftLinkedConversation({
                tx,
                conversationId: source.conversationId,
                targetType: draftContent.conversationType,
                targetTitle: draftContent.conversationTitle,
                sourceTitle: source.title,
                selection,
                previous: sameSource ? previous : undefined,
                reuseGeneration:
                    sameSource &&
                    generation !== undefined &&
                    generation.status !== "needs_refresh",
                generateAsynchronously: gatheringToPolisConfig !== undefined,
            });
        if (generationAction === "keep") return { ...resolved, generation };
        if (generation) await retireGatheringToPolisGeneration(tx, draftId);
        if (generationAction === "retire")
            return { ...resolved, generation: undefined };
        if (!gatheringToPolisConfig)
            throw new Error("Missing Mapping generation configuration");
        return {
            ...resolved,
            generation: await enqueueGatheringToPolisGeneration({
                tx,
                draftId,
                userId,
                projectId,
                sourceId: source.conversationId,
                context: {
                    protocol: 1,
                    ...gatheringToPolisConfig,
                    sourceTitle: source.title,
                    sourceBody: source.body,
                    mappingTitle: draftContent.conversationTitle,
                    mappingBody: draftContent.conversationBody,
                    language: toUnionUndefined(source.sourceLanguageCode),
                },
            }),
        };
    }

    async function lockManagedLinkedSource({
        tx,
        draftId,
        userId,
        selection,
        lock,
    }: {
        tx: PostgresTransaction;
        draftId: string;
        userId: string;
        selection: DraftLinkedConversation;
        lock: "share" | "update";
    }) {
        const sources = await tx
            .select({
                conversationId: conversationTable.id,
                slugId: conversationTable.slugId,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
            })
            .from(draftTable)
            .innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
            .innerJoin(
                conversationTable,
                eq(conversationTable.projectId, projectTable.id),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .where(
                and(
                    managedLinkedSource({
                        db: tx,
                        userId,
                        draftId,
                        sourceConversationSlugId:
                            selection.sourceConversationSlugId,
                    }),
                    eq(
                        conversationTable.conversationType,
                        selection.sourceType,
                    ),
                ),
            )
            .for(lock, { of: conversationTable });
        const source = sources.at(0);
        if (source === undefined) throw draftNotFound();
        return source;
    }

    async function publish({
        request: { draftId, expectedRevision, postAsOrganization },
        userId,
        displayLanguage,
    }: AuthorizedRequest<
        z.infer<typeof Dto.publishConversationDraftRequest>
    > & {
        displayLanguage: SupportedDisplayLanguageCodes;
    }): Promise<z.infer<typeof Dto.publishConversationDraftResponse>> {
        const draft = (
            await primary
                .select({
                    projectId: draftTable.projectId,
                    revision: draftTable.revision,
                    conversationType: draftTable.conversationType,
                    content: draftTable.content,
                    publishedAt: draftTable.publishedAt,
                    publishedConversationId: draftTable.publishedConversationId,
                })
                .from(draftTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, draftTable.projectId),
                )
                .where(
                    and(
                        eq(draftTable.id, draftId),
                        isNull(draftTable.deletedAt),
                        canAccessProject({ db: primary, userId }),
                    ),
                )
        ).at(0);
        if (draft === undefined) throw draftNotFound();
        checkRevision({ revision: draft.revision, expectedRevision });
        const { projectId } = draft;
        if (draft.publishedAt !== null) {
            return {
                success: true,
                ...(await replayPublication({
                    db: primary,
                    userId,
                    projectId,
                    publishedConversationId: draft.publishedConversationId,
                })),
            };
        }

        const scope = await getDraftProjectScope({
            db: primary,
            userId,
            target: { projectId },
        });
        if (postAsOrganization === undefined && scope.owners.length > 1) {
            throw httpErrors.badRequest(
                "Select an owning organization for publication",
            );
        }
        const owner = scope.owners.find(
            (candidate) =>
                postAsOrganization === undefined ||
                candidate.organizationSlug === postAsOrganization,
        );
        if (owner === undefined)
            throw httpErrors.forbidden(
                "Organization unavailable for publication",
            );
        const stored = splitDraftDocument(draft.content);
        const selection = stored.linkedConversation;
        const linkedItems = stored.linkedPrioritizingItems;
        if (
            selection !== undefined &&
            draft.conversationType === "polis" &&
            stored.mappingSuggestions === undefined
        )
            throw httpErrors.conflict(
                "Save the draft to prepare the Mapping suggestions before publication",
            );
        if (
            draft.conversationType === "prioritizing" &&
            selection !== undefined &&
            linkedItems === undefined
        )
            throw httpErrors.conflict(
                "Save the draft to prepare the linked items before publication",
            );
        const content = linkedDraftContent({
            content: readDraftContent({
                content: stored.content,
                conversationType: draft.conversationType,
            }),
            linkedConversation: selection,
            savingSettings: true,
        });
        const projectLanguageSettings =
            content.languageSettingsSource === "conversation_override"
                ? undefined
                : await getProjectLanguageSettings({ db: primary, projectId });
        const publication = parseDraftPublication({
            content,
            linkedItems,
            mappingSuggestions: stored.mappingSuggestions,
            linkedConversation: selection,
            projectSlug: scope.project.projectSlug,
            postAsOrganization: owner.isPersonalOrganization
                ? undefined
                : owner.organizationSlug,
            projectParticipationMode: scope.project.participationMode,
            projectLanguageSettings,
        });
        if (!publication.success) {
            return {
                success: false,
                failure: {
                    target: "draft",
                    reason: "invalid_configuration",
                    fields: [
                        ...new Set(
                            publication.error.issues.flatMap(({ path }) =>
                                path.length === 0
                                    ? []
                                    : [path.map(String).join(".")],
                            ),
                        ),
                    ],
                },
            };
        }

        return await createConversation({
            request: publication.data,
            userId,
            displayLanguage,
            draft: {
                target: owner,
                projectLanguageSettings,
                linkedItemCount: linkedItems?.length ?? 0,
                async claim(tx) {
                    const lockedScope = await getDraftProjectScope({
                        db: tx,
                        userId,
                        target: { projectId },
                    });
                    const lockedOwner = lockedScope.owners.find(
                        (candidate) =>
                            candidate.organizationId === owner.organizationId,
                    );
                    if (lockedOwner === undefined) {
                        throw httpErrors.forbidden(
                            "Organization unavailable for publication",
                        );
                    }
                    const state = await lockDraft({
                        tx,
                        draftId,
                        includeContent: false,
                    });
                    checkRevision({
                        revision: state.revision,
                        expectedRevision,
                    });
                    if (state.publishedAt !== null) {
                        return {
                            kind: "already_published",
                            ...(await replayPublication({
                                db: tx,
                                userId,
                                projectId,
                                publishedConversationId:
                                    state.publishedConversationId,
                            })),
                        };
                    }
                    if (
                        lockedOwner.organizationSlug !==
                            owner.organizationSlug ||
                        (postAsOrganization === undefined &&
                            lockedScope.owners.length > 1)
                    ) {
                        throw httpErrors.conflict(
                            "Publication organizations changed; retry publication",
                        );
                    }
                    const modeChanged =
                        publication.data.participationModeSettingsSource ===
                            "project_inherited" &&
                        lockedScope.project.participationMode !==
                            publication.data.participationMode;
                    const languagesChanged =
                        projectLanguageSettings !== undefined &&
                        !sameProjectLanguageSettings({
                            before: projectLanguageSettings,
                            after: await getProjectLanguageSettings({
                                db: tx,
                                projectId,
                            }),
                        });
                    if (modeChanged || languagesChanged) {
                        throw httpErrors.conflict(
                            "Project settings changed; retry publication",
                        );
                    }
                    return {
                        kind: "publish",
                        source:
                            selection === undefined
                                ? undefined
                                : await lockPublicationSource({
                                      tx,
                                      userId,
                                      draftId,
                                      selection,
                                      targetType: draft.conversationType,
                                      items: linkedItems ?? [],
                                  }),
                        async complete(conversationId) {
                            if (state.conversationType === "polis")
                                await retireGatheringToPolisGeneration(
                                    tx,
                                    draftId,
                                );
                            const now = new Date();
                            const completed = await tx
                                .update(draftTable)
                                .set({
                                    publishedConversationId: conversationId,
                                    publishedAt: now,
                                    updatedAt: now,
                                    content: {},
                                })
                                .from(projectTable)
                                .where(
                                    and(
                                        eq(draftTable.id, draftId),
                                        eq(
                                            projectTable.id,
                                            draftTable.projectId,
                                        ),
                                        isNull(projectTable.deletedAt),
                                        exists(
                                            eligibleOwners({
                                                db: tx,
                                                userId,
                                                organizationId:
                                                    owner.organizationId,
                                                roles:
                                                    selection === undefined
                                                        ? createRoles
                                                        : draftSourceManagementRoles,
                                            }),
                                        ),
                                    ),
                                )
                                .returning({ id: draftTable.id });
                            if (!completed.length) throw draftNotFound();
                        },
                    };
                },
            },
        });
    }

    async function lockPublicationSource({
        tx,
        userId,
        draftId,
        selection,
        items,
        targetType,
    }: {
        tx: PostgresTransaction;
        userId: string;
        draftId: string;
        selection: DraftLinkedConversation;
        items: StoredLinkedPrioritizingItem[];
        targetType: DraftContent["conversationType"];
    }): Promise<DraftPublicationSource> {
        const source = await lockManagedLinkedSource({
            tx,
            draftId,
            userId,
            selection,
            lock: "update",
        });
        if (targetType === "gathering") {
            if (
                selection.sourceType !== "gathering" ||
                selection.selectedResponses !== undefined
            )
                throw httpErrors.conflict(
                    "Invalid source for a linked Gathering amendment",
                );
            return {
                ...source,
                type: selection.sourceType,
                closeSourceOnPublish: selection.closeSourceOnPublish,
                itemOrigins: [],
            };
        }
        if (
            selection.sourceType === "gathering" &&
            selection.selectedResponses === undefined
        )
            throw httpErrors.conflict(
                "The draft has no pinned response selection",
            );
        const { pins } = await resolveCurrentVersionPins({
            tx,
            conversationId: source.conversationId,
            selection,
        });
        if (targetType === "polis") {
            if (selection.sourceType !== "gathering")
                throw httpErrors.conflict(
                    "Mapping requires a Gathering source",
                );
            return {
                ...source,
                type: selection.sourceType,
                closeSourceOnPublish: selection.closeSourceOnPublish,
                itemOrigins: [],
            };
        }
        if (pins.length !== items.length)
            throw httpErrors.conflict(
                "Linked items changed; refresh the draft selection",
            );
        return {
            ...source,
            type: selection.sourceType,
            closeSourceOnPublish: selection.closeSourceOnPublish,
            itemOrigins: pins.map((pin, index) => {
                const item = items.at(index);
                if (item?.sourceVersion !== pin.sourceVersion)
                    throw httpErrors.conflict(
                        "Linked items changed; refresh the draft selection",
                    );
                return {
                    kind: linkedItemOriginKind(item),
                    version:
                        selection.sourceType === "polis"
                            ? { opinionContentId: pin.contentId }
                            : { gatheringResponseContentId: pin.contentId },
                };
            }),
        };
    }

    async function listLinkedConversations({
        userId,
        request: { draftId, beforeId, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedConversationsRequest>
    >): Promise<z.infer<typeof Dto.listLinkedConversationsResponse>> {
        const candidates = primary
            .select({
                id: conversationTable.id,
                conversationSlugId: conversationTable.slugId,
                conversationType: conversationTable.conversationType,
                conversationTitle: conversationContentTable.title,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                isClosed: conversationTable.isClosed,
            })
            .from(conversationTable)
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .where(
                and(
                    eq(conversationTable.projectId, draftTable.projectId),
                    publishedSource,
                    or(
                        eq(conversationTable.conversationType, "gathering"),
                        and(
                            eq(conversationTable.conversationType, "polis"),
                            eq(draftTable.conversationType, "prioritizing"),
                        ),
                    ),
                    beforeId === undefined
                        ? undefined
                        : lt(conversationTable.id, beforeId),
                ),
            )
            .orderBy(desc(conversationTable.id))
            .limit(limit + 1)
            .as("linked_candidates");
        // The outer draft distinguishes an empty result from missing management access.
        const rows = await primary
            .select({ source: getColumns(candidates) })
            .from(draftTable)
            .innerJoin(projectTable, eq(projectTable.id, draftTable.projectId))
            .leftJoinLateral(candidates, sql`true`)
            .where(
                and(
                    eq(draftTable.id, draftId),
                    activeDraft,
                    canAccessProject({
                        db: primary,
                        userId,
                        roles: draftSourceManagementRoles,
                    }),
                ),
            )
            .orderBy(desc(candidates.id));
        if (!rows.length) throw draftNotFound();
        const page = rows.slice(0, limit);
        return {
            conversations: page.flatMap(({ source }) => {
                if (source === null) return [];
                if (
                    source.conversationType !== "gathering" &&
                    source.conversationType !== "polis"
                )
                    throw new Error(
                        "Unexpected linked conversation source type",
                    );
                const {
                    conversationSlugId,
                    conversationTitle,
                    sourceLanguageCode,
                    conversationType,
                    isClosed,
                } = source;
                return [
                    {
                        conversationSlugId,
                        conversationTitle,
                        sourceLanguageCode:
                            toUnionUndefined(sourceLanguageCode),
                        conversationType,
                        isClosed,
                    },
                ];
            }),
            nextBeforeId:
                rows.length > limit ? page.at(-1)?.source?.id : undefined,
        };
    }

    async function listLinkedGatheringResponses({
        userId,
        request: { draftId, sourceConversationSlugId, beforeId, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedGatheringResponsesRequest>
    >): Promise<z.infer<typeof Dto.listLinkedGatheringResponsesResponse>> {
        // Authorize and read the current versions, answers and format in the same snapshot.
        return await primary.transaction(
            async (tx) => {
                const sources = await tx
                    .select({
                        conversationId: conversationTable.id,
                        configId: gatheringConfigTable.id,
                    })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .innerJoin(
                        conversationTable,
                        eq(conversationTable.projectId, projectTable.id),
                    )
                    .innerJoin(
                        gatheringConfigTable,
                        eq(
                            gatheringConfigTable.id,
                            conversationTable.gatheringConfigId,
                        ),
                    )
                    .where(
                        and(
                            managedLinkedSource({
                                db: tx,
                                draftId,
                                userId,
                                sourceConversationSlugId,
                            }),
                            inArray(draftTable.conversationType, [
                                "polis",
                                "prioritizing",
                            ]),
                            eq(conversationTable.conversationType, "gathering"),
                        ),
                    );
                const source = sources.at(0);
                if (source === undefined) throw draftNotFound();
                const responseFormat = await readGatheringFormat({
                    tx,
                    configId: source.configId,
                });
                const eligible = eligibleGatheringResponseVersions({
                    db: tx,
                    conversationId: source.conversationId,
                });
                const rows = await tx
                    .select({
                        id: eligible.id,
                        responseSlugId: eligible.responseSlugId,
                        contentId: eligible.contentId,
                        sourceVersion: eligible.sourceVersion,
                    })
                    .from(eligible)
                    .where(
                        beforeId === undefined
                            ? undefined
                            : lt(eligible.id, beforeId),
                    )
                    .orderBy(desc(eligible.id))
                    .limit(limit + 1);
                const page = rows.slice(0, limit);
                const answersByContentId =
                    await readGatheringAnswersByContentId({
                        tx,
                        contentIds: page.map((row) => row.contentId),
                    });
                return {
                    responseFormat,
                    responses: page.map(
                        ({ contentId, responseSlugId, sourceVersion }) => {
                            const answers = answersByContentId.get(contentId);
                            if (answers?.length !== responseFormat.length)
                                throw new Error(
                                    "Gathering response version does not match its field format",
                                );
                            return { responseSlugId, sourceVersion, answers };
                        },
                    ),
                    nextBeforeId:
                        rows.length > limit ? page.at(-1)?.id : undefined,
                };
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    async function listLinkedMappingOpinions({
        userId,
        request: { draftId, sourceConversationSlugId, after, limit },
    }: AuthorizedRequest<
        z.infer<typeof Dto.listLinkedMappingOpinionsRequest>
    >) {
        return await primary.transaction(
            async (tx) => {
                const sources = await tx
                    .select({ conversationId: conversationTable.id })
                    .from(draftTable)
                    .innerJoin(
                        projectTable,
                        eq(projectTable.id, draftTable.projectId),
                    )
                    .innerJoin(
                        conversationTable,
                        eq(conversationTable.projectId, projectTable.id),
                    )
                    .where(
                        and(
                            managedLinkedSource({
                                db: tx,
                                draftId,
                                userId,
                                sourceConversationSlugId,
                            }),
                            eq(draftTable.conversationType, "prioritizing"),
                            eq(conversationTable.conversationType, "polis"),
                        ),
                    );
                const source = sources.at(0);
                if (source === undefined) throw draftNotFound();
                return await readLinkedMappingOpinions({
                    tx,
                    conversationId: source.conversationId,
                    after,
                    limit,
                });
            },
            { isolationLevel: "repeatable read", accessMode: "read only" },
        );
    }

    return {
        create,
        duplicate,
        list,
        get,
        save,
        discard,
        publish,
        listLinkedConversations,
        listLinkedGatheringResponses,
        listLinkedMappingOpinions,
        setLinkedConversation,
        retryGatheringToPolisGeneration,
    };
}
