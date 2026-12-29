import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { log } from "@/app.js";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import {
    conversationTable,
    conversationModerationTable,
    opinionTable,
    opinionContentTable,
    opinionModerationTable,
    userTable,
} from "@/shared-backend/schema.js";
import type {
    SupportedDisplayLanguageCodes,
    SupportedSpokenLanguageCodes,
} from "@/shared/languages.js";
import { Dto } from "@/shared/types/dto.js";
import {
    fetchOpinionsByOpinionSlugIdList,
    requirePolisConversation,
} from "./comment.js";
import { prepareParticipantStatement } from "./participantStatementAdmission.js";
import { requireParticipationAllowed } from "./participationRestriction.js";
import {
    type ContentLanguageMetadata,
    contentLanguageMetadataUpdateValues,
    resolveContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import { createEagerContentTranslationWorkForOpinion } from "./contentTranslation.js";
import { wakeTranslationWorker } from "./translationWakeup.js";
import { getConversationMultilingualSetting } from "./conversationMultilingual.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import {
    getOpinionEditingAvailability,
    hasBlockingOpinionVotes,
} from "./opinionPermissions.js";
import { queueOpinionSourceChangedEvent } from "./realtimeEventOutbox.js";
import { normalizeUserRichTextInput } from "./richText.js";
import type { VoteBuffer } from "./voteBuffer.js";
import { requireImmediateContributionPublication } from "./preModerationPolicy.js";
import { recordInboxContribution } from "./inboxContribution.js";
import type { PostgresTransaction } from "@/shared-backend/db.js";

type EditOpinionResponse = z.infer<typeof Dto.editOpinionResponse>;
type EditOpinionFailure = Extract<EditOpinionResponse, { success: false }>;

async function loadOpinion({
    db,
    opinionSlugId,
}: {
    db: PostgresJsDatabase;
    opinionSlugId: string;
}) {
    const rows = await db
        .select({
            id: opinionTable.id,
            slugId: opinionTable.slugId,
            authorId: opinionTable.authorId,
            isSeed: opinionTable.isSeed,
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            projectId: conversationTable.projectId,
            conversationContentId: conversationTable.currentContentId,
            isImporting: conversationTable.isImporting,
            sourceVersion: opinionContentTable.publicId,
            contentId: opinionContentTable.id,
            content: opinionContentTable.content,
            conversationLocked: conversationModerationTable.id,
            moderationAction: opinionModerationTable.moderationAction,
        })
        .from(opinionTable)
        .innerJoin(
            opinionContentTable,
            and(
                eq(opinionContentTable.id, opinionTable.currentContentId),
                eq(opinionContentTable.opinionId, opinionTable.id),
            ),
        )
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(
            conversationModerationTable,
            and(
                eq(
                    conversationModerationTable.conversationId,
                    conversationTable.id,
                ),
                isNull(conversationModerationTable.deletedAt),
            ),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinionTable.slugId, opinionSlugId),
                eq(userTable.isDeleted, false),
            ),
        )
        .limit(1);
    return rows.at(0);
}

type CurrentOpinion = NonNullable<Awaited<ReturnType<typeof loadOpinion>>>;
type EditableOpinion = CurrentOpinion & { conversationContentId: number };

interface ParticipantEdit {
    userId: string;
    didWrite: string;
    conversationSlugId: string;
    newSourceVersion: string;
}

async function decideEdit({
    db,
    opinion,
    sourceVersion,
    voteBuffer,
    checkBufferedVotes = true,
    participant,
}: {
    db: PostgresJsDatabase;
    opinion: CurrentOpinion | undefined;
    sourceVersion: string;
    voteBuffer: VoteBuffer;
    checkBufferedVotes?: boolean;
    participant?: ParticipantEdit;
}): Promise<EditOpinionFailure | { success: true; opinion: EditableOpinion }> {
    if (!opinion) return { success: false, reason: "not_found" };
    if (!participant && !opinion.isSeed && opinion.authorId) {
        await requireParticipationAllowed({
            db,
            conversationId: opinion.conversationId,
            userId: opinion.authorId,
            action: "contribution",
        });
    }
    if (participant) {
        if (
            opinion.isSeed ||
            opinion.authorId !== participant.userId ||
            opinion.conversationSlugId !== participant.conversationSlugId
        )
            return { success: false, reason: "not_allowed" };
        await requirePolisConversation({
            db,
            conversationSlugId: opinion.conversationSlugId,
        });
        const admission = await prepareParticipantStatement({
            db,
            conversationSlugId: opinion.conversationSlugId,
            family: "polis",
            didWrite: participant.didWrite,
            expectedAuthorId: participant.userId,
            now: new Date(),
        });
        if (!admission.success)
            return { success: false, reason: "not_allowed" };
    }
    if (opinion.conversationContentId === null || opinion.isImporting)
        return { success: false, reason: "not_found" };
    if (opinion.sourceVersion !== sourceVersion)
        return { success: false, reason: "version_conflict" };
    const hasVotes =
        (await hasBlockingOpinionVotes({
            db,
            opinionId: opinion.id,
            conversationId: opinion.conversationId,
        })) ||
        (checkBufferedVotes &&
            (await voteBuffer.hasBlockingVotes({
                db,
                opinionId: opinion.id,
                authorId: opinion.authorId,
                isSeed: opinion.isSeed,
            })));
    const editing = getOpinionEditingAvailability({
        canManage: true,
        isImporting: opinion.isImporting,
        isLocked: opinion.conversationLocked !== null,
        isHidden: opinion.moderationAction === "hide",
        hasVotes,
    });
    if (editing.allowed)
        return {
            success: true,
            opinion: {
                ...opinion,
                conversationContentId: opinion.conversationContentId,
            },
        };
    return {
        success: false,
        reason:
            editing.reason === "import_in_progress"
                ? "not_found"
                : editing.reason,
    };
}

type PreparedChange =
    | { readonly kind: "unchanged" }
    | { readonly kind: "changed"; readonly language: ContentLanguageMetadata };

export async function reviewedOpinionTarget({
    db,
    userId,
    conversationId,
    sourceVersion,
    voteBuffer,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationId: number;
    sourceVersion: string;
    voteBuffer: VoteBuffer;
}) {
    const target = (
        await db
            .select({ slugId: opinionTable.slugId })
            .from(opinionTable)
            .innerJoin(
                opinionContentTable,
                eq(opinionContentTable.id, opinionTable.currentContentId),
            )
            .where(
                and(
                    eq(opinionTable.authorId, userId),
                    eq(opinionTable.conversationId, conversationId),
                    eq(opinionTable.isSeed, false),
                    isNull(opinionTable.deletedAt),
                    isNull(opinionTable.accountHiddenAt),
                    eq(opinionContentTable.publicId, sourceVersion),
                ),
            )
            .for("update", { of: opinionTable })
    ).at(0);
    if (!target) return undefined;
    const opinion = await loadOpinion({ db, opinionSlugId: target.slugId });
    const decision = await decideEdit({
        db,
        opinion,
        sourceVersion,
        voteBuffer,
    });
    return decision.success ? decision.opinion : undefined;
}

export async function publishReviewedOpinionRevision({
    tx,
    userId,
    conversationId,
    sourceVersion,
    voteBuffer,
    content,
    language,
}: {
    tx: PostgresTransaction;
    userId: string;
    conversationId: number;
    sourceVersion: string;
    voteBuffer: VoteBuffer;
    content: { html: string; plainText: string };
    language: ContentLanguageMetadata;
}) {
    const opinion = await reviewedOpinionTarget({
        db: tx,
        userId,
        conversationId,
        sourceVersion,
        voteBuffer,
    });
    if (!opinion || opinion.content === content.html) return undefined;
    return await publishOpinionRevision({
        tx,
        opinion,
        userId,
        content,
        language,
    });
}

async function publishOpinionRevision({
    tx,
    opinion,
    userId,
    content,
    language,
    publicId,
}: {
    tx: PostgresTransaction;
    opinion: EditableOpinion;
    userId: string;
    content: { html: string; plainText: string };
    language: ContentLanguageMetadata;
    publicId?: string;
}) {
    const saved = (
        await tx
            .insert(opinionContentTable)
            .values({
                publicId,
                opinionId: opinion.id,
                conversationContentId: opinion.conversationContentId,
                content: content.html,
                contentPlainText: content.plainText,
                isEdited: true,
                editedByUserId: userId,
                ...contentLanguageMetadataUpdateValues(language),
            })
            .returning({
                id: opinionContentTable.id,
                publicId: opinionContentTable.publicId,
                createdAt: opinionContentTable.createdAt,
            })
    ).at(0);
    if (!saved) throw new Error("Statement content insertion returned no row");
    await tx
        .update(opinionTable)
        .set({ currentContentId: saved.id, updatedAt: saved.createdAt })
        .where(eq(opinionTable.id, opinion.id));
    await scheduleConversationAnalysisRefresh({
        db: tx,
        conversationId: opinion.conversationId,
        log,
    });
    await createConversationViewSnapshotsFromCurrentState({
        db: tx,
        conversationId: opinion.conversationId,
        viewReason: "conversation_content_updated",
        emitCommentStatsRealtimeEvent: true,
    });
    await queueOpinionSourceChangedEvent({
        db: tx,
        data: {
            conversationSlugId: opinion.conversationSlugId,
            opinionSlugId: opinion.slugId,
            previousSourceVersion: opinion.sourceVersion,
            sourceVersion: saved.publicId,
            timestamp: Date.now(),
        },
    });
    return saved;
}

export async function editOpinion({
    db,
    request,
    userId,
    voteBuffer,
    googleCloudCredentials,
    enqueueTranslationWork,
    displayLanguage,
    spokenLanguages,
    participant,
}: {
    db: PostgresJsDatabase;
    request: z.infer<typeof Dto.editOpinionRequest>;
    userId: string;
    voteBuffer: VoteBuffer;
    googleCloudCredentials: GoogleCloudCredentials | undefined;
    enqueueTranslationWork: (workIds: number[]) => Promise<void>;
    displayLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages: SupportedSpokenLanguageCodes[];
    participant?: Omit<ParticipantEdit, "userId">;
}): Promise<EditOpinionResponse> {
    const normalized = normalizeUserRichTextInput({
        html: request.opinionBody,
        validationMode: "opinion",
    });
    if (!normalized.success)
        return { success: false, reason: normalized.reason };
    const writer = getPrimaryDatabase(db);
    const author = participant && { ...participant, userId };
    const preflight = await decideEdit({
        participant: author,
        db: writer,
        opinion: await loadOpinion({
            db: writer,
            opinionSlugId: request.opinionSlugId,
        }),
        sourceVersion: request.sourceVersion,
        voteBuffer,
    });
    if (!preflight.success) return preflight;
    const initial = preflight.opinion;
    if (!initial.isSeed) {
        await requireImmediateContributionPublication({
            tx: writer,
            conversationId: initial.conversationId,
        });
    }

    // Detection can call a provider. Prepare it without holding statement or
    // conversation locks; the immutable source version is checked again below.
    const multilingual =
        normalized.content.html === initial.content
            ? undefined
            : await getConversationMultilingualSetting({
                  db: writer,
                  conversationId: initial.conversationId,
              });
    const prepared: PreparedChange =
        multilingual === undefined
            ? { kind: "unchanged" }
            : {
                  kind: "changed",
                  language: await resolveContentLanguageMetadata({
                      text: normalized.content.plainText,
                      googleCloudCredentials,
                      useGoogleLanguageDetection:
                          multilingual.dynamicTranslationEnabled,
                  }),
              };
    const blockedDuringSave = new Error(
        "Statement received votes while saving",
    );
    let result: { response: EditOpinionResponse; translationWorkIds: number[] };
    try {
        result = await writer.transaction(async (tx) => {
            // Match the vote-buffer lock order: conversation, then statement.
            await tx
                .select({ id: conversationTable.id })
                .from(conversationTable)
                .where(eq(conversationTable.id, initial.conversationId))
                .for("no key update");
            await tx
                .select({ id: opinionTable.id })
                .from(opinionTable)
                .where(
                    and(
                        eq(opinionTable.id, initial.id),
                        eq(opinionTable.conversationId, initial.conversationId),
                    ),
                )
                .for("update");
            const decision = await decideEdit({
                participant: author,
                db: tx,
                opinion: await loadOpinion({
                    db: tx,
                    opinionSlugId: request.opinionSlugId,
                }),
                sourceVersion: request.sourceVersion,
                voteBuffer,
                checkBufferedVotes: false,
            });
            if (!decision.success)
                return { response: decision, translationWorkIds: [] };
            const { opinion } = decision;
            const translationWorkIds: number[] = [];
            if (prepared.kind === "changed") {
                if (!opinion.isSeed) {
                    await requireImmediateContributionPublication({
                        tx,
                        conversationId: opinion.conversationId,
                    });
                }
                const content = await publishOpinionRevision({
                    tx,
                    opinion,
                    userId,
                    content: normalized.content,
                    language: prepared.language,
                    publicId: participant?.newSourceVersion,
                });
                if (!opinion.isSeed)
                    await recordInboxContribution({
                        tx,
                        conversationId: opinion.conversationId,
                        contributionSlugId: opinion.slugId,
                        edit: true,
                    });
                if (opinion.isSeed)
                    translationWorkIds.push(
                        ...(await createEagerContentTranslationWorkForOpinion({
                            db: tx,
                            source: {
                                conversationId: opinion.conversationId,
                                conversationSlugId: opinion.conversationSlugId,
                                opinionSlugId: opinion.slugId,
                                contentId: content.id,
                                publicId: content.publicId,
                                content: normalized.content.html,
                                ...prepared.language,
                            },
                            now: content.createdAt,
                            log,
                        })),
                    );
            }
            // Reuse the localized mapper in the write transaction, including its
            // policy-derived translation controls, without a replica follow-up.
            const displayed = await fetchOpinionsByOpinionSlugIdList({
                db: tx,
                audience: "editor",
                opinionSlugIdList: [opinion.slugId],
                displayContentViewerPreferences: {
                    viewerUserId: userId,
                    displayLanguage,
                    spokenLanguages,
                },
            });
            const saved = displayed.at(0);
            if (saved === undefined)
                throw new Error("Saved statement is not readable");
            if (
                prepared.kind === "changed" &&
                (await hasBlockingOpinionVotes({
                    db: tx,
                    opinionId: opinion.id,
                    conversationId: opinion.conversationId,
                }))
            ) {
                // A policy refusal after staging writes must abort the transaction.
                throw blockedDuringSave;
            }
            return {
                response: {
                    success: true,
                    displayedOpinionItem: saved,
                } satisfies EditOpinionResponse,
                translationWorkIds,
            };
        });
    } catch (error: unknown) {
        if (error === blockedDuringSave)
            return { success: false, reason: "has_votes" };
        throw error;
    }
    await wakeTranslationWorker({
        workIds: result.translationWorkIds,
        enqueueTranslationWork,
    });
    return result.response;
}
