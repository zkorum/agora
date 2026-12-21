import { httpErrors } from "@fastify/sensible";
import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { log } from "@/app.js";
import { htmlToCountedText } from "@/shared/richText.js";
import { getDuplicateSeedOpinionIndexes } from "@/shared/seedOpinions.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    activitySaveReceiptTable,
    conversationTable,
    projectTable,
    mappingSetupSaveTable,
    polisConversationConfigTable,
} from "@/shared-backend/schema.js";
import {
    managedActivity,
    readPublishedMappingTitleTarget,
    savePublishedActivityContent,
} from "./publishedMappingTitle.js";
import { getPublishedParticipationSettings } from "./publishedParticipationSettings.js";
import { queueConversationSettingsUpdatedEvent } from "./realtimeEventOutbox.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { requireUsableActivity } from "./participationRequirements.js";
import {
    resolveContentLanguageMetadata,
    type ContentLanguageDetectionInput,
} from "./contentLanguageMetadata.js";
import {
    fetchSeedOpinionSources,
    resolveConversationTranslationTargetLanguagePolicy,
    createEagerContentTranslationWorkForKnownConversation,
} from "./contentTranslation.js";
import {
    normalizeSeedOpinionList,
    fetchConversationSeedOpinions,
    appendConversationSeedOpinions,
} from "./conversationSeedOpinions.js";
import {
    prepareSeedOpinionChanges,
    applySeedOpinionChanges,
    assertSeedOpinionEditsHaveNoVotes,
    withSeedOpinionChangeRollback,
} from "./conversationSeedOpinionChanges.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import {
    scheduleConversationAnalysisForSurveyChange,
    wakeScheduledConversationAnalysisForSurveyChange,
} from "./survey.js";
import type { VoteBuffer } from "./voteBuffer.js";
import type { ValkeyRef } from "./valkeyRef.js";

interface Scope {
    db: PostgresJsDatabase;
    userId: string;
}

export async function confirmPublishedMappingSetup({
    db,
    userId,
    request,
}: Scope & {
    request: z.infer<typeof Dto.confirmPublishedMappingSetup>;
}) {
    const primary = getPrimaryDatabase(db);
    const scope = {
        db: primary,
        userId,
        conversationSlugId: request.conversationSlugId,
    };
    const rows = await primary
        .select({
            saveId: activitySaveReceiptTable.saveId,
            previousSaveId: mappingSetupSaveTable.saveId,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            activitySaveReceiptTable,
            and(
                eq(
                    activitySaveReceiptTable.conversationId,
                    conversationTable.id,
                ),
                eq(activitySaveReceiptTable.userId, userId),
                eq(activitySaveReceiptTable.saveId, request.saveId),
            ),
        )
        .leftJoin(
            mappingSetupSaveTable,
            and(
                eq(mappingSetupSaveTable.conversationId, conversationTable.id),
                eq(mappingSetupSaveTable.userId, userId),
                eq(mappingSetupSaveTable.saveId, request.saveId),
            ),
        )
        .where(managedActivity(scope));
    const row = rows.at(0);
    if (!row) throw httpErrors.notFound();
    return { saved: row.saveId !== null || row.previousSaveId !== null };
}

export async function recordPublishedActivitySave({
    db,
    conversationId,
    userId,
    saveId,
}: {
    db: PostgresTransaction;
    conversationId: number;
    userId: string;
    saveId: string;
}) {
    // Older clients may still be checking a pre-migration attempt.
    if (
        await db.$count(
            mappingSetupSaveTable,
            eq(mappingSetupSaveTable.saveId, saveId),
        )
    )
        throw httpErrors.conflict("Save reference already used");
    const receipt = await db
        .insert(activitySaveReceiptTable)
        .values({ conversationId, userId, saveId })
        .onConflictDoNothing()
        .returning({ id: activitySaveReceiptTable.saveId });
    if (!receipt.length)
        throw httpErrors.conflict("Save reference already used");
}

export async function applyPublishedMappingSetup({
    db: tx,
    userId,
    request,
    voteBuffer,
}: {
    db: PostgresTransaction;
    userId: string;
    request: Omit<z.infer<typeof Dto.savePublishedMappingSetup>, "saveId">;
    voteBuffer: VoteBuffer;
}) {
    const { conversationSlugId } = request;
    const additions = normalizeSeedOpinionList({
        conversationType: "polis",
        opinions: request.newSeedOpinionList ?? [],
    });
    if (!additions.success)
        throw httpErrors.badRequest("Invalid seed statement");
    const scope = { db: tx, userId, conversationSlugId };
    const locks = await tx
        .select({ configId: conversationTable.polisConfigId })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(managedActivity(scope))
        .for("update", { of: conversationTable });
    const locked = locks.at(0);
    if (locked?.configId == null) throw httpErrors.notFound();
    const current = await readPublishedMappingTitleTarget(scope);
    if (!current) throw httpErrors.notFound();
    if (current.titleEditing !== "allowed") throw httpErrors.forbidden();
    const { conversationId } = current;
    const settings = await fetchCurrentConversationTypeSettings({
        db: tx,
        conversationId,
    });
    const {
        votingPresentation,
        preferredOpinionGroupCount,
        aiLabelingEnabled,
        allowParticipantStatements,
    } = request;
    if (settings.presentation.conversationType !== "polis")
        throw httpErrors.notFound();
    if (
        (votingPresentation &&
            votingPresentation.expected !==
                settings.presentation.votingPresentation) ||
        (preferredOpinionGroupCount &&
            preferredOpinionGroupCount.expected !==
                settings.preferredOpinionGroupCount) ||
        (aiLabelingEnabled &&
            aiLabelingEnabled.expected !== settings.aiLabelingEnabled) ||
        (allowParticipantStatements &&
            (!settings.participantStatements.supported ||
                allowParticipantStatements.expected !==
                    settings.participantStatements.enabled))
    )
        throw httpErrors.conflict("Mapping settings changed");
    const now = new Date();
    const changes = request.seedOpinionChanges ?? [];
    if (
        current.isClosed &&
        (additions.opinions.length ||
            changes.some((change) => change.action === "edit"))
    )
        throw httpErrors.conflict(
            "Reopen the Mapping to add or edit statements",
        );
    const prepared = await prepareSeedOpinionChanges({
        mappingSeedScope: "published_setup",
        db: tx,
        conversationId,
        conversationType: "polis",
        changes,
        voteBuffer,
        lockTargets: true,
    });
    if (!prepared.success) throw httpErrors.conflict(prepared.reason);
    const wording = [
        ...additions.opinions.map((opinion) => opinion.plainText),
        ...prepared.changes.flatMap((change) =>
            change.action === "edit" ? [change.document.contentPlainText] : [],
        ),
    ];
    if (wording.length) {
        const existing = await fetchConversationSeedOpinions({
            mappingSeedScope: "published_setup",
            db: tx,
            conversationId,
            conversationType: "polis",
        });
        const replaced = new Set(
            prepared.changes.map((change) => change.target.slugId),
        );
        if (
            getDuplicateSeedOpinionIndexes({
                opinions: wording.map((plainText, index) => ({
                    plainText,
                    index,
                })),
                existingOpinions: existing
                    .filter((seed) => !replaced.has(seed.slugId))
                    .map((seed) => htmlToCountedText(seed.content)),
            }).length
        )
            throw httpErrors.conflict("Duplicate seed wording");
    }
    const workIds: number[] = [];
    const seedChanged =
        additions.opinions.length > 0 || prepared.changes.length > 0;
    let source = current;
    let contentChanged = false;
    // Title and body share a single immutable content revision.
    if (request.conversationTitle !== undefined && !request.description)
        throw httpErrors.badRequest("Missing activity content version");
    if (request.description) {
        const content = await savePublishedActivityContent({
            ...scope,
            method: "polis",
            conversationTitle:
                request.conversationTitle ?? current.conversationTitle,
            body: request.description.conversationBody,
            expectedSourceVersion: request.description.expectedSourceVersion,
            snapshotWithSeedChanges: seedChanged,
        });
        if (content.kind !== "saved") throw httpErrors.forbidden();
        contentChanged = content.changedConversationId !== undefined;
        workIds.push(...content.workIds);
        if (seedChanged) {
            const updated = await readPublishedMappingTitleTarget(scope);
            if (!updated) throw httpErrors.notFound();
            source = updated;
        }
    }
    const seedWrite = {
        db: tx,
        conversation: {
            id: conversationId,
            slugId: conversationSlugId,
            contentId: source.contentId,
            conversationType: "polis" as const,
        },
        userId,
        now,
        useGoogleLanguageDetection: false,
        resolveLanguageMetadata: (input: ContentLanguageDetectionInput) =>
            resolveContentLanguageMetadata({
                ...input,
                googleCloudCredentials: undefined,
            }),
    };
    await applySeedOpinionChanges({
        ...seedWrite,
        changes: prepared.changes,
    });
    if (additions.opinions.length)
        await appendConversationSeedOpinions({
            ...seedWrite,
            opinions: additions.opinions,
        });
    if (
        votingPresentation ||
        allowParticipantStatements ||
        preferredOpinionGroupCount ||
        aiLabelingEnabled
    ) {
        await tx
            .update(polisConversationConfigTable)
            .set({
                votingPresentation: votingPresentation?.value,
                allowParticipantStatements: allowParticipantStatements?.value,
                preferredOpinionGroupCount: preferredOpinionGroupCount?.value,
                aiLabelingEnabled: aiLabelingEnabled?.value,
                facilitatorPreferenceRevision:
                    preferredOpinionGroupCount &&
                    preferredOpinionGroupCount.value !==
                        preferredOpinionGroupCount.expected
                        ? sql`${polisConversationConfigTable.facilitatorPreferenceRevision} + 1`
                        : undefined,
                updatedAt: now,
            })
            .where(eq(polisConversationConfigTable.id, locked.configId));
        await queueConversationSettingsUpdatedEvent({
            db: tx,
            conversationSlugId,
            settings: {
                ...(await fetchCurrentConversationTypeSettings({
                    db: tx,
                    conversationId,
                })),
                isClosed: current.isClosed,
                isIndexed: current.isIndexed,
                participationMode: (
                    await getPublishedParticipationSettings(scope)
                ).effectiveParticipationMode,
            },
        });
    }
    const conversation = {
        conversationId,
        slugId: conversationSlugId,
        conversationType: "polis" as const,
    };
    if (seedChanged) {
        await createConversationViewSnapshotsFromCurrentState({
            db: tx,
            conversationId,
            viewReason: "conversation_content_updated",
            emitCommentStatsRealtimeEvent: true,
        });
        const conversationSource = {
            ...source,
            conversationSlugId,
            publicId: source.sourceVersion,
            title: source.conversationTitle,
            body: source.conversationBody,
        };
        const targetLanguagePolicy =
            await resolveConversationTranslationTargetLanguagePolicy({
                db: tx,
                source: conversationSource,
            });
        if (wording.length && targetLanguagePolicy.dynamicTranslationEnabled)
            workIds.push(
                ...(await createEagerContentTranslationWorkForKnownConversation(
                    {
                        db: tx,
                        conversationSource,
                        targetLanguagePolicy,
                        seedOpinionSources: await fetchSeedOpinionSources({
                            db: tx,
                            conversationId,
                            conversationSlugId,
                        }),
                        rankingItemSources: [],
                        surveySources: [],
                        now,
                        log,
                    },
                )),
            );
    }
    if (!current.isClosed && (seedChanged || allowParticipantStatements))
        await requireUsableActivity({ tx, conversationId });
    const refresh =
        contentChanged ||
        seedChanged ||
        preferredOpinionGroupCount?.value !== preferredOpinionGroupCount?.expected ||
        aiLabelingEnabled?.value !== aiLabelingEnabled?.expected;
    await tx
        .update(conversationTable)
        .set({ updatedAt: now })
        .where(eq(conversationTable.id, conversationId));
    await assertSeedOpinionEditsHaveNoVotes({
        db: tx,
        conversationId,
        changes: prepared.changes,
    });
    return { conversation, refresh, workIds };
}

export async function savePublishedMappingSetup({
    db,
    userId,
    request,
    voteBuffer,
    valkey,
    scheduleTranslations,
}: Scope & {
    request: z.infer<typeof Dto.savePublishedMappingSetup>;
    voteBuffer: VoteBuffer;
    valkey: ValkeyRef["current"];
    scheduleTranslations: (ids: number[]) => Promise<void>;
}) {
    const result = await withSeedOpinionChangeRollback({
        operation: () =>
            getPrimaryDatabase(db).transaction(async (tx) => {
                const applied = await applyPublishedMappingSetup({
                    db: tx,
                    userId,
                    request,
                    voteBuffer,
                });
                await recordPublishedActivitySave({
                    db: tx,
                    conversationId: applied.conversation.conversationId,
                    userId,
                    saveId: request.saveId,
                });
                const scheduled =
                    applied.refresh &&
                    (await scheduleConversationAnalysisForSurveyChange({
                        db: tx,
                        conversation: applied.conversation,
                    }));
                return { ...applied, scheduled };
            }),
    });
    if ("success" in result)
        throw httpErrors.conflict("Seed statement changed");
    if (result.scheduled)
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: result.conversation,
            valkey,
        });
    await scheduleTranslations(result.workIds);
    return { kind: "saved" } as const;
}
