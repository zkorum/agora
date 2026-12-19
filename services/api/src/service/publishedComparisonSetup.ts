import { httpErrors } from "@fastify/sensible";
import { eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { log } from "@/app.js";
import { htmlToCountedText } from "@/shared/richText.js";
import { getDuplicateSeedOpinionIndexes } from "@/shared/seedOpinions.js";
import { requireUsableActivity } from "./participationRequirements.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationTable,
    projectTable,
    rankingConversationConfigTable,
    rankingItemTable,
} from "@/shared-backend/schema.js";
import {
    resolveContentLanguageMetadata,
    type ContentLanguageMetadataResolver,
} from "./contentLanguageMetadata.js";
import {
    createEagerContentTranslationWorkForKnownConversation,
    resolveConversationTranslationTargetLanguagePolicy,
} from "./contentTranslation.js";
import {
    applySeedOpinionChanges,
    assertSeedOpinionEditsHaveNoVotes,
    prepareSeedOpinionChanges,
    withSeedOpinionChangeRollback,
} from "./conversationSeedOpinionChanges.js";
import {
    appendConversationSeedOpinions,
    fetchConversationSeedOpinions,
} from "./conversationSeedOpinions.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import {
    managedActivity,
    readPublishedMappingTitleTarget,
} from "./publishedMappingTitle.js";
import { getPublishedParticipationSettings } from "./publishedParticipationSettings.js";
import {
    queueComparisonItemsUpdatedEvent,
    queueConversationSettingsUpdatedEvent,
} from "./realtimeEventOutbox.js";
import {
    normalizeUserRichTextInput,
    type NormalizedUserRichText,
} from "./richText.js";
import { wakeScheduledConversationAnalysisForSurveyChange } from "./survey.js";
import type { ValkeyRef } from "./valkeyRef.js";

type Request = z.infer<typeof Dto.savePublishedComparisonSetup>;
type Response = z.infer<typeof Dto.savePublishedComparisonSetupResponse>;
type Rejection = Extract<Response, { kind: "rejected" }>;

function rejected(reason: Rejection["reason"]): Rejection {
    return { kind: "rejected", reason };
}

export async function applyPublishedComparisonChanges({
    db: tx,
    userId,
    conversationSlugId,
    changes,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    changes: Request["change"][];
}) {
    const scope = {
        db: tx,
        userId,
        conversationSlugId,
        method: "comparisons" as const,
    };
    const locked = await tx
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(managedActivity(scope))
        .for("update", { of: conversationTable });
    if (!locked.length) throw httpErrors.notFound();
    const current = await readPublishedMappingTitleTarget(scope);
    if (!current) throw httpErrors.notFound();
    if (current.titleEditing === "locked") return rejected("not_allowed");
    if (current.isClosed && changes.some(({action}) => action === "add" || action === "edit"))
        return rejected("not_allowed");
    const configs = await tx
        .select({
            id: rankingConversationConfigTable.id,
            externalSourceConfig:
                rankingConversationConfigTable.externalSourceConfig,
        })
        .from(rankingConversationConfigTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.rankingConfigId,
                rankingConversationConfigTable.id,
            ),
        )
        .where(eq(conversationTable.id, current.conversationId));
    const config = configs.at(0);
    if (!config) throw httpErrors.notFound();
    const now = new Date();
    const { conversationId } = current;
    const policies = changes.filter((change) => change.action === "set_policy");
    if (policies.length > 1) return rejected("changed");
    const change = policies.at(0);
    if (change) {
        const settings = await fetchCurrentConversationTypeSettings({
            db: tx,
            conversationId,
        });
        if (!settings.participantStatements.supported)
            return rejected("not_allowed");
        if (settings.participantStatements.enabled !== change.expectedEnabled)
            return rejected("changed");
        if (change.enabled !== change.expectedEnabled) {
            await tx
                .update(rankingConversationConfigTable)
                .set({
                    allowParticipantStatements: change.enabled,
                    updatedAt: now,
                })
                .where(eq(rankingConversationConfigTable.id, config.id));
            await tx
                .update(conversationTable)
                .set({ updatedAt: now })
                .where(eq(conversationTable.id, conversationId));
            await queueConversationSettingsUpdatedEvent({
                db: tx,
                conversationSlugId,
                settings: {
                    ...settings,
                    participantStatements: {
                        supported: true,
                        enabled: change.enabled,
                    },
                    isClosed: current.isClosed,
                    isIndexed: current.isIndexed,
                    participationMode: (
                        await getPublishedParticipationSettings(scope)
                    ).effectiveParticipationMode,
                },
            });
        }
        if (changes.length === 1) {
            if (!current.isClosed) await requireUsableActivity({ tx, conversationId });
            return { kind: "saved" } as const;
        }
    }

    if (config.externalSourceConfig !== null) return rejected("not_allowed");
    const additions: (NormalizedUserRichText & { itemSlugId: string })[] = [];
    const edits = [];
    for (const item of changes) {
        if (item.action === "set_policy") continue;
        if (item.action === "add") {
            const normalized = normalizeUserRichTextInput({
                html: item.content,
                validationMode: "ranking_item",
            });
            if (!normalized.success) return rejected("invalid_content");
            additions.push({
                ...normalized.content,
                itemSlugId: item.itemSlugId,
            });
        } else {
            const target = {
                slugId: item.itemSlugId,
                sourceVersion: item.sourceVersion,
            };
            edits.push(
                item.action === "edit"
                    ? {
                          ...target,
                          action: "edit" as const,
                          content: item.content,
                      }
                    : { ...target, action: "delete" as const },
            );
        }
    }
    const addedIds = additions.map((item) => item.itemSlugId);
    if (
        addedIds.length &&
        (new Set(addedIds).size !== addedIds.length ||
            (await tx.$count(
                rankingItemTable,
                inArray(rankingItemTable.slugId, addedIds),
            )))
    )
        return rejected("duplicate");
    const prepared = await prepareSeedOpinionChanges({
        db: tx,
        conversationId,
        conversationType: "prioritizing",
        changes: edits,
        lockTargets: true,
    });
    if (!prepared.success) {
        if (prepared.reason === "invalid_seed_opinion")
            return rejected("invalid_content");
        if (prepared.reason === "seed_opinion_change_rejected")
            return rejected(
                prepared.changeFailure === "has_votes" ? "ranked" : "changed",
            );
        return rejected("not_allowed");
    }
    // Validate the final wording as a set, allowing swaps and replacements.
    const wording = [
        ...additions.map((item) => item.plainText),
        ...prepared.changes.flatMap((item) =>
            item.action === "edit" ? [item.document.contentPlainText] : [],
        ),
    ];
    if (wording.length) {
        const replaced = new Set(
            prepared.changes.map((item) => item.target.slugId),
        );
        const items = await fetchConversationSeedOpinions({
            db: tx,
            conversationId,
            conversationType: "prioritizing",
        });
        if (
            getDuplicateSeedOpinionIndexes({
                opinions: wording.map((plainText, index) => ({
                    index,
                    plainText,
                })),
                existingOpinions: items
                    .filter(({ slugId }) => !replaced.has(slugId))
                    .map(({ content }) => htmlToCountedText(content)),
            }).length
        )
            return rejected("duplicate");
    }
    if (!additions.length && !prepared.changes.length) {
        if (change && !current.isClosed)
            await requireUsableActivity({ tx, conversationId });
        return { kind: "saved" } as const;
    }
    const resolveLanguageMetadata: ContentLanguageMetadataResolver = (input) =>
        resolveContentLanguageMetadata({
            ...input,
            googleCloudCredentials: undefined,
        });
    const seedWrite = {
        db: tx,
        conversation: {
            id: conversationId,
            slugId: conversationSlugId,
            contentId: current.contentId,
            conversationType: "prioritizing" as const,
        },
        userId,
        now,
        resolveLanguageMetadata,
        useGoogleLanguageDetection: false,
    };
    const rankingItemSources = await applySeedOpinionChanges({
        ...seedWrite,
        changes: prepared.changes,
    });
    if (additions.length) {
        const added = await appendConversationSeedOpinions({
            ...seedWrite,
            opinions: additions,
        });
        rankingItemSources.push(...added.rankingItemSources);
    } else
        await queueComparisonItemsUpdatedEvent({
            db: tx,
            conversationSlugId,
        });
    await tx
        .update(conversationTable)
        .set({ updatedAt: now })
        .where(eq(conversationTable.id, conversationId));
    await requireUsableActivity({ tx, conversationId, closedSeedEdit: current.isClosed });
    await createConversationViewSnapshotsFromCurrentState({
        db: tx,
        conversationId,
        viewReason: "conversation_content_updated",
        emitCommentStatsRealtimeEvent: false,
    });
    await assertSeedOpinionEditsHaveNoVotes({
        db: tx,
        conversationId,
        changes: prepared.changes,
    });

    const conversationSource = {
        ...current,
        conversationSlugId,
        publicId: current.sourceVersion,
        title: current.conversationTitle,
        body: current.conversationBody,
    };
    const targetLanguagePolicy =
        await resolveConversationTranslationTargetLanguagePolicy({
            db: tx,
            source: conversationSource,
        });
    const workIds =
        rankingItemSources.length &&
        targetLanguagePolicy.dynamicTranslationEnabled
            ? await createEagerContentTranslationWorkForKnownConversation({
                  db: tx,
                  conversationSource,
                  targetLanguagePolicy,
                  rankingItemSources,
                  seedOpinionSources: [],
                  surveySources: [],
                  now,
                  log,
              })
            : [];
    return { kind: "saved", conversationId, workIds } as const;
}

export async function savePublishedComparisonSetup({
    db,
    userId,
    request: { conversationSlugId, change },
    valkey,
    scheduleTranslations,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: Request;
    valkey: ValkeyRef["current"];
    scheduleTranslations: (workIds: number[]) => Promise<void>;
}): Promise<Response> {
    const result = await withSeedOpinionChangeRollback({
        operation: () =>
            getPrimaryDatabase(db).transaction((tx) =>
                applyPublishedComparisonChanges({
                    db: tx,
                    userId,
                    conversationSlugId,
                    changes: [change],
                }),
            ),
    });
    if ("success" in result) return rejected("ranked");
    if (result.kind === "saved" && result.conversationId !== undefined) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: {
                conversationId: result.conversationId,
                slugId: conversationSlugId,
                conversationType: "prioritizing",
                prioritizationType: "comparisons",
            },
            valkey,
        });
        await scheduleTranslations(result.workIds);
    }
    return result.kind === "saved" ? { kind: "saved" } : result;
}
