import { httpErrors } from "@fastify/sensible";
import { isDeepStrictEqual } from "node:util";
import { log } from "@/app.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import { and, eq, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import { resolveConversationParticipationMode } from "@/shared/participationMode.js";
import type { Dto } from "@/shared/types/dto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationLinkTable,
    conversationModerationTable,
    conversationTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { effectiveConversationIndexingWithProjectLookup } from "./conversationDiscovery.js";
import { readConversationSettingsDefaults } from "./conversationSettingsDefaults.js";
import { lockConversationEmailUpdateProject } from "./conversationEmailUpdateProjectLock.js";
import {
    conversationEmailUpdateFields,
    prepareConversationEmailUpdateOverride,
} from "./conversationEmailUpdate.js";
import { recordEmailDependencyChange, requireEmailParticipation } from "./projectEmailContact.js";
import { getProjectLanguageSettings } from "./projectAccess.js";
import {
    getConversationMultilingualSetting,
    upsertConversationMultilingualSetting,
} from "./conversationMultilingual.js";
import {
    createEagerContentTranslationWorkForConversation,
    fetchConversationSource,
} from "./contentTranslation.js";
import {
    refreshCurrentConversationOwnedContentLanguageMetadata,
    resolveContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import { createEagerGatheringTranslationWork } from "./gatheringTranslationScheduling.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getManualMultilingualSettingsFromEffectiveTargets,
    getProjectTranslationTargetLanguagePolicy,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { managedPublishedActivity } from "./activitySurveyAccess.js";
import { queueConversationSettingsUpdatedEvent } from "./realtimeEventOutbox.js";
import {
    readPracticeProject,
    type PracticePresentationOptions,
} from "./practiceProject.js";
import { isConversationEmailUpdateConfigured } from "./conversationEmailUpdatePolicy.js";

type Settings = z.infer<typeof Dto.conversationParticipationSettings>;
interface Scope {
    db: PostgresJsDatabase;
    userId: string;
    conversationSlugId: string;
}

async function loadParticipationSettings(scope: Scope) {
    const rows = await scope.db
        .select({
            conversationId: conversationTable.id,
            linkedSourceType: conversationLinkTable.sourceTypeAtPublish,
            projectId: projectTable.id,
            projectContentId: projectTable.currentContentId,
            projectTitle: projectTable.title,
            projectDefaultEnabled:
                projectTable.conversationEmailUpdateDefaultEnabled,
            conversationOverrideEnabled:
                conversationTable.conversationEmailUpdateEnabledOverride,
            participationModeSettingsSource:
                conversationTable.participationModeSettingsSource,
            participationMode: conversationTable.participationMode,
            projectParticipationMode: projectTable.participationMode,
            projectDefault: projectTable.preModerationEnabled,
            override: conversationTable.preModerationEnabledOverride,
            prioritizationType: conversationTable.prioritizationType,
            moderationAction: conversationModerationTable.moderationAction,
            isClosed: conversationTable.isClosed,
            isIndexed: conversationTable.isIndexed,
            shareWhenClosed: conversationTable.shareWhenClosed,
            conversationType: conversationTable.conversationType,
            languageSettingsSource: conversationTable.languageSettingsSource,
        })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            conversationLinkTable,
            eq(
                conversationLinkTable.targetConversationId,
                conversationTable.id,
            ),
        )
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
        .where(managedPublishedActivity(scope));
    const row = rows.at(0);
    if (!row) throw httpErrors.notFound();
    const {
        participationModeSettingsSource,
        participationMode,
        projectParticipationMode,
    } = row;
    const choice: Settings["choice"] =
        participationModeSettingsSource === "conversation_override"
            ? { participationModeSettingsSource, participationMode }
            : { participationModeSettingsSource };
    const settings: Settings = {
        defaults: await readConversationSettingsDefaults({
            ...scope,
            projectId: row.projectId,
        }),
        preferences: {
            isIndexed: row.isIndexed,
            shareWhenClosed: row.shareWhenClosed,
            conversationEmailUpdateEnabledOverride:
                row.conversationOverrideEnabled,
            language:
                row.languageSettingsSource === "project_inherited"
                    ? { languageSettingsSource: "project_inherited" }
                    : {
                          languageSettingsSource: "conversation_override",
                          multilingualSetting:
                              getManualMultilingualSettingsFromEffectiveTargets(
                                  {
                                      effectiveMultilingualSettings:
                                          await getConversationMultilingualSetting(
                                              {
                                                  db: scope.db,
                                                  conversationId:
                                                      row.conversationId,
                                              },
                                          ),
                                      detectedTargetLanguageCode:
                                          sourceLanguageToDisplayLanguage({
                                              sourceLanguageCode:
                                                  (
                                                      await fetchConversationSource(
                                                          scope,
                                                      )
                                                  )?.sourceLanguageCode ?? null,
                                          }),
                                  },
                              ),
                      },
        },
        preModeration:
            row.prioritizationType === "qv"
                ? undefined
                : {
                      projectDefault: row.projectDefault,
                      override: row.override,
                  },
        choice,
        projectParticipationMode,
        effectiveParticipationMode: resolveConversationParticipationMode({
            source: participationModeSettingsSource,
            participationMode,
            projectParticipationMode,
        }),
        isLocked: row.moderationAction === "lock",
    };
    return { row, settings };
}

export async function getPublishedParticipationSettings(scope: Scope) {
    return await getPrimaryDatabase(scope.db).transaction(
        async (db) =>
            (await loadParticipationSettings({ ...scope, db })).settings,
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

/** Project artwork and credits are public presentation, not project settings.
 * The authorization and participant projection share one primary snapshot. */
export async function readPublishedPreviewContext({
    db,
    userId,
    conversationSlugId,
    ...presentationOptions
}: Scope & PracticePresentationOptions) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const { row, settings } = await loadParticipationSettings({
                db: tx,
                userId,
                conversationSlugId,
            });
            return {
                linkedGathering: row.linkedSourceType === "gathering",
                participation: settings,
                emailUpdatesEnabled: isConversationEmailUpdateConfigured(row),
                project: await readPracticeProject({
                    db: tx,
                    conversationSlugId,
                    presentationOptions,
                    project: {
                        id: row.projectId,
                        title: row.projectTitle,
                        currentContentId: row.projectContentId,
                        emailUpdatesEnabled: row.projectDefaultEnabled,
                        preModerationEnabled: row.projectDefault,
                    },
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

type ParticipationRequest = z.infer<
    typeof Dto.saveConversationParticipationSettings
>;

export async function lockPublishedActivity({
    db: tx,
    userId,
    conversationSlugId,
    changesParticipation,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    changesParticipation: boolean;
}) {
    const scope = { db: tx, userId, conversationSlugId };
    // Match project default updates and Vue moves: project before conversation.
    const targets = await tx
        .select({ projectId: projectTable.id })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(managedPublishedActivity(scope));
    const target = targets.at(0);
    if (
        !target ||
        !(await lockConversationEmailUpdateProject({
            db: tx,
            projectId: target.projectId,
            lockMode: changesParticipation ? "no key update" : "share",
        }))
    )
        throw httpErrors.notFound();
    const locked = await tx
        .select({ id: conversationTable.id })
        .from(conversationTable)
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .where(managedPublishedActivity(scope))
        .for("update", { of: conversationTable });
    if (!locked.length) throw httpErrors.notFound();
    return target.projectId;
}

export async function applyPublishedParticipationSettings({
    db: tx,
    userId,
    request,
    googleCloudCredentials,
    lockedProjectId,
}: {
    db: PostgresTransaction;
    userId: string;
    request: ParticipationRequest;
    googleCloudCredentials?: GoogleCloudCredentials;
    lockedProjectId: number;
}) {
    const { conversationSlugId, expected, choice } = request;
    const workIds: number[] = [];
    const scope = { db: tx, userId, conversationSlugId };
    // A lock wait does not refresh the joined project, membership or
    // moderation rows. Make the decision with a post-lock snapshot.
    const { row, settings } = await loadParticipationSettings(scope);
    if (settings.isLocked || row.projectId !== lockedProjectId)
        throw httpErrors.conflict();
    const preferences = request.preferences;
    if (
        preferences &&
        !isDeepStrictEqual(preferences.expected, settings.preferences)
    )
        throw httpErrors.conflict();
    const approval = request.preModeration;
    if (approval && approval.expected !== settings.preModeration?.override)
        throw httpErrors.conflict();
    if (
        expected.participationModeSettingsSource !==
            settings.choice.participationModeSettingsSource ||
        (expected.participationModeSettingsSource === "conversation_override" &&
            expected.participationMode !== settings.effectiveParticipationMode)
    )
        throw httpErrors.conflict();
    const override =
        choice.participationModeSettingsSource === "conversation_override"
            ? choice.participationMode
            : undefined;
    const effectiveParticipationMode =
        override ?? settings.projectParticipationMode;
    if (
        !preferences &&
        (!approval || approval.override === row.override) &&
        choice.participationModeSettingsSource ===
            settings.choice.participationModeSettingsSource &&
        effectiveParticipationMode === settings.effectiveParticipationMode
    )
        return { settings, workIds };
    const now = new Date();
    const email = preferences?.changes.conversationEmailUpdateEnabledOverride;
    const emailChanged = email !== undefined && email !== row.conversationOverrideEnabled;
    const participationChanged = !isDeepStrictEqual(choice, settings.choice);
    if (emailChanged || participationChanged)
        requireEmailParticipation({
            participationMode: effectiveParticipationMode,
            enabled: (email === undefined ? row.conversationOverrideEnabled : email) ??
                row.projectDefaultEnabled,
        });
    if (!emailChanged && participationChanged &&
        row.conversationOverrideEnabled !== false)
        await recordEmailDependencyChange({ db: tx, projectId: row.projectId });
    if (email !== undefined) {
        if (!settings.defaults.canConfigureEmailUpdates)
            throw httpErrors.forbidden();
        const updated =
            await prepareConversationEmailUpdateOverride({
                ...scope,
                enabledOverride: email,
            });
        if (!updated.success) {
            if (updated.reason === "target_not_found")
                throw httpErrors.notFound();
            if (updated.reason === "active_delivery_conflict")
                throw httpErrors.locked();
            throw httpErrors.badRequest(updated.reason);
        }
    }
    const language = preferences?.changes.language;
    const [updated] = await tx
        .update(conversationTable)
        .set({
            ...(email !== undefined && conversationEmailUpdateFields({
                enabledOverride: email, userId, now,
            })),
            isIndexed: preferences?.changes.isIndexed,
            shareWhenClosed: preferences?.changes.shareWhenClosed,
            languageSettingsSource: language?.languageSettingsSource,
            preModerationEnabledOverride: approval?.override,
            participationMode: override,
            participationModeSettingsSource:
                choice.participationModeSettingsSource,
            updatedAt: now,
        })
        .where(eq(conversationTable.id, row.conversationId))
        .returning({
            isIndexed: effectiveConversationIndexingWithProjectLookup(tx),
        });
    if (language) {
        const projectLanguages = await getProjectLanguageSettings({
            db: tx,
            projectId: row.projectId,
        });
        const source = await fetchConversationSource(scope);
        if (!source) throw httpErrors.notFound();
        const dynamic =
            language.languageSettingsSource === "project_inherited"
                ? projectLanguages.dynamicTranslationEnabled
                : language.multilingualSetting.dynamicTranslationEnabled;
        const refreshed =
            dynamic && !source.dynamicTranslationEnabled
                ? await refreshCurrentConversationOwnedContentLanguageMetadata({
                      db: tx,
                      conversationId: row.conversationId,
                      resolveLanguageMetadata: async (input) =>
                          await resolveContentLanguageMetadata({
                              ...input,
                              googleCloudCredentials,
                          }),
                      useGoogleLanguageDetection: true,
                  })
                : undefined;
        const policy =
            language.languageSettingsSource === "project_inherited"
                ? getProjectTranslationTargetLanguagePolicy({
                      languageSettings: projectLanguages,
                  })
                : getConversationOverrideTranslationTargetLanguagePolicy({
                      multilingualSettings: language.multilingualSetting,
                      detectedTargetLanguageCode:
                          sourceLanguageToDisplayLanguage(refreshed ?? source),
                  });
        await upsertConversationMultilingualSetting({
            db: tx,
            conversationId: row.conversationId,
            now,
            setting: {
                dynamicTranslationEnabled: dynamic,
                additionalLanguageCodes: policy.effectiveTargetLanguageCodes,
            },
        });
        if (dynamic) {
            workIds.push(
                ...(await createEagerContentTranslationWorkForConversation({
                    db: tx,
                    conversationSlugId,
                    now,
                    log,
                })),
            );
            if (row.conversationType === "gathering")
                workIds.push(
                    ...(await createEagerGatheringTranslationWork({
                        tx,
                        conversationSlugId,
                        now,
                    })),
                );
        }
    }
    const typeSettings = await fetchCurrentConversationTypeSettings({
        db: tx,
        conversationId: row.conversationId,
    });
    await queueConversationSettingsUpdatedEvent({
        db: tx,
        conversationSlugId,
        settings: {
            ...typeSettings,
            isClosed: row.isClosed,
            isIndexed: updated.isIndexed,
            participationMode: effectiveParticipationMode,
        },
    });
    return {
        settings: (await loadParticipationSettings(scope)).settings,
        workIds,
    };
}

export async function savePublishedParticipationSettings({
    db,
    userId,
    request,
    googleCloudCredentials,
    scheduleTranslations,
}: {
    db: PostgresJsDatabase;
    userId: string;
    request: ParticipationRequest;
    googleCloudCredentials?: GoogleCloudCredentials;
    scheduleTranslations?: (workIds: number[]) => Promise<void>;
}) {
    const { settings, workIds } = await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const lockedProjectId = await lockPublishedActivity({
                db: tx,
                userId,
                conversationSlugId: request.conversationSlugId,
                changesParticipation: true,
            });
            return await applyPublishedParticipationSettings({
                db: tx,
                userId,
                request,
                googleCloudCredentials,
                lockedProjectId,
            });
        },
    );
    if (workIds.length) await scheduleTranslations?.(workIds);
    return settings;
}
