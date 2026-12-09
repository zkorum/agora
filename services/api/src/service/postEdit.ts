// Edit conversation functionality
import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { log } from "@/app.js";
import { createEagerGatheringTranslationWork } from "./gatheringTranslationScheduling.js";
import { getEffectiveConversationParticipationMode } from "./conversationParticipationMode.js";
import { effectiveConversationIndexingWithProjectLookup } from "./conversationDiscovery.js";
import {
    resolveConversationParticipationMode,
    resolveEditedParticipationModeSettingsSource,
} from "@/shared/participationMode.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationTable,
    conversationModerationTable,
    conversationTranslationTargetLanguageTable,
    organizationTable,
    polisConversationConfigTable,
    rankingConversationConfigTable,
    qvConfigTable,
    projectContentTable,
    projectOrganizationOwnershipTable,
    projectSurveyRevisionTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { and, desc, eq, isNull, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { httpErrors } from "@fastify/sensible";
import { toUnionUndefined } from "@/shared/shared.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import {
    buildSurveyAnalysisRefreshContext,
    getActiveSurveyConfigRecord,
    getSurveyConfigForConversation,
    scheduleConversationAnalysisForSurveyChange,
    setSurveyConfigForConversation,
    wakeScheduledConversationAnalysisForSurveyChange,
} from "@/service/survey.js";
import { shouldRecomputeAnalysisForSurveyConfigChange } from "@/shared-backend/surveyAnalysis.js";
import type { Valkey } from "@/shared-backend/valkey.js";
import type {
    GetConversationForEditResponse,
    UpdateConversationRequest,
    UpdateConversationResponse,
} from "@/shared/types/dto.js";
import type {
    ConversationProjectAssignment,
    PremiumFeature,
} from "@/shared/types/zod.js";
import { zodExternalSourceConfig } from "@/shared/types/zod.js";
import { getProjectLanguageSettings } from "@/service/projectAccess.js";
import {
    buildConversationEditPermissions,
    getPremiumEntitlementSubjectForConversation,
    getPremiumFeaturesInConversation,
    getRestrictedPremiumFeatures,
} from "@/service/premiumEntitlement.js";
import { createConversationViewSnapshotsFromCurrentState } from "@/service/conversationViewSnapshot.js";
import {
    queueConversationSettingsUpdatedEvent,
    queueConversationSurveyUpdatedEvent,
} from "@/service/realtimeEventOutbox.js";
import {
    conversationContentSourceMetadataToContentLanguageMetadataOutput,
    conversationContentSourceMetadataToLanguageSettingOutput,
} from "@/service/conversationLanguage.js";
import {
    getConversationMultilingualSetting,
    upsertConversationMultilingualSetting,
} from "@/service/conversationMultilingual.js";
import {
    contentLanguageMetadataUpdateValues,
    refreshCurrentConversationOwnedContentLanguageMetadata,
    type ContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import { getImplicitDefaultDisplayLanguage } from "./projectLanguage.js";
import {
    getManualMultilingualSettingsFromEffectiveTargets,
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    sourceLanguageToDisplayLanguage,
} from "./translationLanguageSetting.js";
import {
    authorizeConversationTranslationEdit,
    type ConversationTranslationSelection,
} from "./conversationTranslationEdit.js";
import { normalizeUserRichTextInput } from "./richText.js";
import { getDuplicateSeedOpinionIndexes } from "@/shared/seedOpinions.js";
import { htmlToCountedText } from "@/shared/richText.js";
import {
    fetchConversationSeedOpinions,
    appendConversationSeedOpinions,
    normalizeSeedOpinionList,
} from "./conversationSeedOpinions.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import type { VoteBuffer } from "./voteBuffer.js";
import {
    fetchOpinionsByOpinionSlugIdList,
    type OpinionDisplayContentViewerPreferences,
} from "./comment.js";
import {
    prepareSeedOpinionChanges,
    applySeedOpinionChanges,
    assertSeedOpinionEditsHaveNoVotes,
    withSeedOpinionChangeRollback,
} from "./conversationSeedOpinionChanges.js";
import {
    areConversationTypeConfigsEqual,
    canEditPublishedConversationTypeConfig,
    projectConversationTypeConfig,
} from "@/shared/utils/conversationTypeConfig.js";
import {
    fetchCurrentConversationTypeSettings,
    parseStoredParticipantStatements,
    parseStoredConversationTypeConfig,
} from "./conversationTypeConfig.js";
import {
    fetchQvItems,
    prepareQvItemUpdate,
    applyQvItemUpdate,
    normalizeQvItemUpdate,
} from "./qvItems.js";
import {
    updateConversationEmailUpdateOverrideInTransaction,
    hasActiveDelivery,
    validateConversationEmailUpdateProjectMove,
} from "./conversationEmailUpdate.js";
import { lockConversationEmailUpdateProject } from "./conversationEmailUpdateProjectLock.js";
import {
    getConversationProjectOptions,
    resolveConversationProjectTarget,
} from "./conversationProject.js";
import {
    createEagerContentTranslationWorkForKnownConversation,
    fetchCurrentSurveyQuestionSources,
    fetchSeedOpinionSources,
    type ConversationContentSource,
    type SurveyQuestionContentSource,
} from "./contentTranslation.js";
import {
    buildConversationEditLanguageInput,
    prepareConversationEditLanguages,
} from "./conversationEditLanguagePreparation.js";

interface GetConversationForEditProps {
    db: PostgresDatabase;
    conversationSlugId: string;
    userId: string;
}

export async function getConversationForEdit({
    db,
    conversationSlugId,
    userId,
}: GetConversationForEditProps): Promise<GetConversationForEditResponse> {
    const primaryDb = getPrimaryDatabase(db);
    const defaultProjectOrganization = alias(
        organizationTable,
        "defaultProjectOrganization",
    );
    const results = await primaryDb
        .select({
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
            projectId: conversationTable.projectId,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            defaultProjectOrganizationId:
                projectTable.autoProvisionedForOrganizationId,
            defaultProjectOrganizationSlug: defaultProjectOrganization.slug,
            projectSourceLanguageCode: projectContentTable.sourceLanguageCode,
            conversationTitle: conversationContentTable.title,
            conversationBody: conversationContentTable.body,
            sourceLanguageCode: conversationContentTable.sourceLanguageCode,
            sourceRawLanguageCode:
                conversationContentTable.sourceRawLanguageCode,
            sourceLanguageConfidence:
                conversationContentTable.sourceLanguageConfidence,
            // The editor round-trips stored intent, not the parent's current
            // discovery ceiling. An unrelated save must preserve an opt-out.
            isIndexed: conversationTable.isIndexed,
            participationMode: getEffectiveConversationParticipationMode(
                projectTable.participationMode,
            ),
            participationModeSettingsSource:
                conversationTable.participationModeSettingsSource,
            projectParticipationMode: projectTable.participationMode,
            conversationType: conversationTable.conversationType,
            linkedSourceType: conversationLinkTable.sourceTypeAtPublish,
            rankingMode: rankingConversationConfigTable.rankingMode,
            prioritizationType: conversationTable.prioritizationType,
            creditVotingConfigId: conversationTable.creditVotingConfigId,
            allowOpposition: qvConfigTable.allowOpposition,
            isClosed: conversationTable.isClosed,
            externalSourceConfig:
                rankingConversationConfigTable.externalSourceConfig,
            isImporting: conversationTable.isImporting,
            aiLabelingEnabled: polisConversationConfigTable.aiLabelingEnabled,
            votingPresentation: polisConversationConfigTable.votingPresentation,
            polisAllowParticipantStatements:
                polisConversationConfigTable.allowParticipantStatements,
            comparisonAllowParticipantStatements:
                rankingConversationConfigTable.allowParticipantStatements,
            preferredOpinionGroupCount:
                polisConversationConfigTable.preferredOpinionGroupCount,
            postAsOrganizationSlug: organizationTable.slug,
            autoProvisionedForUserId:
                organizationTable.autoProvisionedForUserId,
            createdAt: conversationTable.createdAt,
            updatedAt: conversationTable.updatedAt,
            moderationAction: conversationModerationTable.moderationAction,
            languageSettingsSource: conversationTable.languageSettingsSource,
        })
        .from(conversationTable)
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .leftJoin(
            conversationLinkTable,
            eq(
                conversationLinkTable.targetConversationId,
                conversationTable.id,
            ),
        )
        .innerJoin(
            projectTable,
            eq(projectTable.id, conversationTable.projectId),
        )
        .leftJoin(
            defaultProjectOrganization,
            eq(
                defaultProjectOrganization.id,
                projectTable.autoProvisionedForOrganizationId,
            ),
        )
        .leftJoin(
            projectContentTable,
            eq(projectContentTable.id, projectTable.currentContentId),
        )
        .innerJoin(
            projectOrganizationOwnershipTable,
            and(
                eq(
                    projectOrganizationOwnershipTable.projectId,
                    conversationTable.projectId,
                ),
                isNull(projectOrganizationOwnershipTable.deletedAt),
            ),
        )
        .innerJoin(
            organizationTable,
            eq(
                projectOrganizationOwnershipTable.organizationId,
                organizationTable.id,
            ),
        )
        .leftJoin(
            polisConversationConfigTable,
            eq(
                polisConversationConfigTable.id,
                conversationTable.polisConfigId,
            ),
        )
        .leftJoin(
            rankingConversationConfigTable,
            eq(
                rankingConversationConfigTable.id,
                conversationTable.rankingConfigId,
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
        .leftJoin(
            qvConfigTable,
            eq(qvConfigTable.id, conversationTable.creditVotingConfigId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                isNull(organizationTable.deletedAt),
                isNull(projectTable.deletedAt),
            ),
        );

    if (results.length === 0) {
        return { success: false, reason: "not_found" };
    }

    const conversation = results[0];

    // Check if conversation is locked
    const isLocked = conversation.moderationAction === "lock";
    const externalSourceConfig = zodExternalSourceConfig
        .nullable()
        .parse(conversation.externalSourceConfig);

    const surveyConfig = await getSurveyConfigForConversation({
        db: primaryDb,
        conversationId: conversation.conversationId,
    });
    const multilingualSetting = await getConversationMultilingualSetting({
        db: primaryDb,
        conversationId: conversation.conversationId,
    });
    const projectLanguageSettings = await getProjectLanguageSettings({
        db: primaryDb,
        projectId: conversation.projectId,
    });
    const projectLanguageProject =
        conversation.defaultProjectOrganizationId === null
            ? {
                  projectSlug: conversation.projectSlug,
                  projectTitle: conversation.projectTitle,
                  participationMode: conversation.projectParticipationMode,
                  defaultLanguageCode:
                      sourceLanguageToDisplayLanguage({
                          sourceLanguageCode:
                              conversation.projectSourceLanguageCode,
                      }) ?? getImplicitDefaultDisplayLanguage(),
                  languageSettings: {
                      dynamicTranslationEnabled:
                          projectLanguageSettings.dynamicTranslationEnabled,
                      targetLanguageCodes: [
                          ...projectLanguageSettings.targetLanguageCodes,
                      ],
                  },
              }
            : undefined;
    const projectTarget: Extract<
        GetConversationForEditResponse,
        { success: true }
    >["projectTarget"] =
        conversation.defaultProjectOrganizationSlug === null
            ? { kind: "project", projectSlug: conversation.projectSlug }
            : {
                  kind: "no_project",
                  organizationSlug:
                      conversation.autoProvisionedForUserId === null
                          ? conversation.defaultProjectOrganizationSlug
                          : undefined,
              };
    const projectOptions = await getConversationProjectOptions({
        db: primaryDb,
        userId,
    });
    const editMultilingualSetting =
        conversation.languageSettingsSource === "conversation_override"
            ? getManualMultilingualSettingsFromEffectiveTargets({
                  effectiveMultilingualSettings: multilingualSetting,
                  detectedTargetLanguageCode: sourceLanguageToDisplayLanguage({
                      sourceLanguageCode: conversation.sourceLanguageCode,
                  }),
              })
            : {
                  dynamicTranslationEnabled:
                      projectLanguageSettings.dynamicTranslationEnabled,
                  additionalLanguageCodes: [],
              };

    const editPermissions = await buildConversationEditPermissions({
        db: primaryDb,
        conversation: {
            conversationId: conversation.conversationId,
            projectId: conversation.projectId,
            userId,
        },
        hasSurvey: surveyConfig !== undefined,
        now: new Date(),
    });
    const conversationTypeConfig =
        parseStoredConversationTypeConfig(conversation);
    const qvItems =
        conversation.creditVotingConfigId === null
            ? undefined
            : await fetchQvItems({
                  db: primaryDb,
                  conversationId: conversation.conversationId,
                  configId: conversation.creditVotingConfigId,
                  isClosed: conversation.isClosed,
                  canEdit:
                      editPermissions.canEditConversationContent && !isLocked,
              });

    return {
        success: true,
        conversationSlugId: conversation.conversationSlugId,
        conversationTitle: conversation.conversationTitle,
        conversationBody: toUnionUndefined(conversation.conversationBody),
        conversationTypeConfig,
        participantStatements: parseStoredParticipantStatements(conversation),
        contentLanguageMetadata:
            conversationContentSourceMetadataToContentLanguageMetadataOutput({
                sourceLanguageCode: conversation.sourceLanguageCode,
                sourceRawLanguageCode: conversation.sourceRawLanguageCode,
                sourceLanguageConfidence: conversation.sourceLanguageConfidence,
            }),
        languageSetting:
            conversationContentSourceMetadataToLanguageSettingOutput({
                sourceLanguageCode: conversation.sourceLanguageCode,
                sourceRawLanguageCode: conversation.sourceRawLanguageCode,
                sourceLanguageConfidence: conversation.sourceLanguageConfidence,
            }),
        multilingualSetting: editMultilingualSetting,
        languageSettingsSource: conversation.languageSettingsSource,
        projectLanguageProject,
        currentProjectSlug: conversation.projectSlug,
        projectTarget,
        projectOptions,
        isIndexed: conversation.isIndexed,
        participationMode: conversation.participationMode,
        participationModeSettingsSource:
            conversation.participationModeSettingsSource,
        projectParticipationMode: conversation.projectParticipationMode,
        aiLabelingEnabled: conversation.aiLabelingEnabled ?? false,
        preferredOpinionGroupCount:
            conversation.preferredOpinionGroupCount ?? null,
        postAsOrganizationSlug: toUnionUndefined(
            conversation.autoProvisionedForUserId === null
                ? conversation.postAsOrganizationSlug
                : null,
        ),
        surveyConfig,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        isLocked,
        editPermissions,
        qvStatements: qvItems,
        seedOpinions:
            qvItems === undefined
                ? await fetchConversationSeedOpinions({
                      db: primaryDb,
                      conversationId: conversation.conversationId,
                      conversationType: conversation.conversationType,
                      externalSourceManaged: externalSourceConfig !== null,
                  })
                : [],
        canAddSeedOpinions:
            conversation.conversationType !== "gathering" &&
            qvItems === undefined &&
            editPermissions.canEditConversationContent &&
            !isLocked &&
            !conversation.isImporting &&
            externalSourceConfig === null,
        externalSourceConfig,
    };
}

interface UpdateConversationProps {
    db: PostgresDatabase;
    userId: string;
    realtimeSSEManager?: RealtimeSSEManager;
    googleCloudCredentials?: GoogleCloudCredentials;
    valkey?: Valkey;
    data: UpdateConversationRequest;
    voteBuffer?: VoteBuffer;
    displayContentViewerPreferences?: OpinionDisplayContentViewerPreferences;
}

type UpdateConversationServiceResponse =
    | Exclude<UpdateConversationResponse, { success: true }>
    | (Extract<UpdateConversationResponse, { success: true }> & {
          eagerContentTranslationWorkIds: number[];
      });

export async function updateConversation({
    db,
    userId,
    realtimeSSEManager,
    googleCloudCredentials,
    valkey,
    data,
    voteBuffer,
    displayContentViewerPreferences,
}: UpdateConversationProps): Promise<UpdateConversationServiceResponse> {
    const {
        conversationSlugId,
        conversationTitle,
        conversationBody,
        isIndexed,
        participationMode,
        languageSettingsSource,
        multilingualSetting,
        conversationTypeConfig,
        surveyConfig,
        conversationEmailUpdateEnabledOverride,
        newSeedOpinionList = [],
        seedOpinionChanges = [],
        projectChange,
    } = data;
    const aiLabelingEnabled =
        conversationTypeConfig.conversationType === "polis"
            ? conversationTypeConfig.aiLabelingEnabled
            : undefined;
    const preferredOpinionGroupCount =
        conversationTypeConfig.conversationType === "polis"
            ? conversationTypeConfig.preferredOpinionGroupCount
            : undefined;

    const normalizedSeeds = normalizeSeedOpinionList({
        opinions: newSeedOpinionList,
        conversationType: conversationTypeConfig.conversationType,
    });
    if (!normalizedSeeds.success) return normalizedSeeds;
    const normalizedSeedOpinions = normalizedSeeds.opinions;

    let sanitizedBody = conversationBody;
    let bodyPlainText = "";
    if (sanitizedBody != null) {
        try {
            const normalizationResult = normalizeUserRichTextInput({
                html: sanitizedBody,
                validationMode: "conversation",
            });
            if (!normalizationResult.success) {
                return {
                    success: false,
                    reason: normalizationResult.reason,
                };
            }
            sanitizedBody = normalizationResult.content.html;
            bodyPlainText = normalizationResult.content.plainText;
        } catch (error) {
            if (error instanceof Error) {
                throw httpErrors.badRequest(error.message);
            } else {
                throw httpErrors.badRequest(
                    "Error while sanitizing request body",
                );
            }
        }
    }

    const primaryDb = getPrimaryDatabase(db);
    if (projectChange !== undefined) {
        const source = (
            await primaryDb
                .select({
                    projectId: conversationTable.projectId,
                    projectSlug: projectTable.slug,
                    moderationAction:
                        conversationModerationTable.moderationAction,
                })
                .from(conversationTable)
                .innerJoin(
                    projectTable,
                    eq(projectTable.id, conversationTable.projectId),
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
                .where(
                    and(
                        eq(conversationTable.slugId, conversationSlugId),
                        isNotNull(conversationTable.currentContentId),
                        isNull(projectTable.deletedAt),
                    ),
                )
        ).at(0);
        if (source === undefined)
            return { success: false, reason: "not_found" };
        if (source.moderationAction === "lock")
            return { success: false, reason: "conversation_locked" };
        if (source.projectSlug !== projectChange.expectedProjectSlug)
            return { success: false, reason: "project_assignment_changed" };
    }
    // The conversation write service authorizes the request. Mutation locks protect destination
    // state and assignment consistency, not the actor's role.
    const destination =
        projectChange === undefined
            ? undefined
            : await resolveConversationProjectTarget({
                  db: primaryDb,
                  userId,
                  target: projectChange.target,
              });
    if (projectChange !== undefined && destination === undefined)
        return { success: false, reason: "project_not_available" };
    const normalizedQvUpdate =
        data.qvStatementUpdate === undefined
            ? undefined
            : await normalizeQvItemUpdate(data.qvStatementUpdate);
    const languagePreparation = await withSeedOpinionChangeRollback({
        operation: () =>
            prepareConversationEditLanguages({
                db: primaryDb,
                userId,
                data,
                destinationProjectId: destination?.projectId,
                normalizedSeeds: normalizedSeedOpinions,
                sanitizedBody,
                bodyPlainText,
                googleCloudCredentials,
                voteBuffer,
                qvItemUpdate: normalizedQvUpdate,
            }),
    });
    if (!languagePreparation.success) return languagePreparation;
    const { resolveLanguageMetadata } = languagePreparation;
    const updateInTransaction = async (tx: PostgresTransaction) => {
        const now = new Date();
        const initialConversation = (
            await tx
                .select({
                    id: conversationTable.id,
                    projectId: conversationTable.projectId,
                })
                .from(conversationTable)
                .where(eq(conversationTable.slugId, conversationSlugId))
        ).at(0);
        if (initialConversation === undefined)
            return {
                success: false,
                reason: "not_found",
            } satisfies UpdateConversationServiceResponse;
        const destinationProjectId =
            destination?.projectId ?? initialConversation.projectId;
        const projectIds = [
            ...new Set([initialConversation.projectId, destinationProjectId]),
        ].sort((a, b) => a - b);
        for (const projectId of projectIds) {
            if (
                !(await lockConversationEmailUpdateProject({
                    db: tx,
                    projectId,
                    lockMode:
                        projectChange !== undefined ||
                        conversationEmailUpdateEnabledOverride !== undefined
                            ? "no key update"
                            : "share",
                }))
            )
                return {
                    success: false,
                    reason: "project_not_available",
                } satisfies UpdateConversationServiceResponse;
        }
        const lockedDestination =
            destination === undefined
                ? undefined
                : (
                      await tx
                          .select({
                              projectId: projectTable.id,
                              projectSlug: projectTable.slug,
                              projectTitle: projectTable.title,
                              participationMode: projectTable.participationMode,
                          })
                          .from(projectTable)
                          .where(eq(projectTable.id, destination.projectId))
                  ).at(0);
        if (
            projectChange !== undefined &&
            (lockedDestination === undefined ||
                (projectChange.target.kind === "project" &&
                    lockedDestination.projectSlug !==
                        projectChange.target.projectSlug))
        ) {
            return {
                success: false,
                reason: "project_not_available",
            } satisfies UpdateConversationServiceResponse;
        }
        // Reload mutable conversation state under the write lock.
        const conversationResults = await tx
            .select({
                conversationId: conversationTable.id,
                projectId: conversationTable.projectId,
                projectSlug: projectTable.slug,
                currentContentId: conversationTable.currentContentId,
                surveyRevisionOffset: conversationTable.surveyRevisionOffset,
                conversationType: conversationTable.conversationType,
                rankingMode: rankingConversationConfigTable.rankingMode,
                prioritizationType: conversationTable.prioritizationType,
                creditVotingConfigId: conversationTable.creditVotingConfigId,
                allowOpposition: qvConfigTable.allowOpposition,
                externalSourceConfig:
                    rankingConversationConfigTable.externalSourceConfig,
                isImporting: conversationTable.isImporting,
                polisConfigId: conversationTable.polisConfigId,
                isIndexed: conversationTable.isIndexed,
                participationMode: getEffectiveConversationParticipationMode(
                    projectTable.participationMode,
                ),
                storedParticipationMode: conversationTable.participationMode,
                participationModeSettingsSource:
                    conversationTable.participationModeSettingsSource,
                projectParticipationMode: projectTable.participationMode,
                aiLabelingEnabled:
                    polisConversationConfigTable.aiLabelingEnabled,
                votingPresentation:
                    polisConversationConfigTable.votingPresentation,
                isClosed: conversationTable.isClosed,
                currentPreferredOpinionGroupCount:
                    polisConversationConfigTable.preferredOpinionGroupCount,
                currentLanguageSettingsSource:
                    conversationTable.languageSettingsSource,
                currentDynamicTranslationEnabled:
                    conversationTable.dynamicTranslationEnabled,
                currentTitle: conversationContentTable.title,
                currentBody: conversationContentTable.body,
                currentSourceLanguageCode:
                    conversationContentTable.sourceLanguageCode,
                currentSourceRawLanguageCode:
                    conversationContentTable.sourceRawLanguageCode,
                currentSourceLanguageProvider:
                    conversationContentTable.sourceLanguageProvider,
                currentSourceLanguageConfidence:
                    conversationContentTable.sourceLanguageConfidence,
                currentContentPublicId: conversationContentTable.publicId,
                moderationAction: conversationModerationTable.moderationAction,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .leftJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
            )
            .leftJoin(
                polisConversationConfigTable,
                eq(
                    polisConversationConfigTable.id,
                    conversationTable.polisConfigId,
                ),
            )
            .leftJoin(
                rankingConversationConfigTable,
                eq(
                    rankingConversationConfigTable.id,
                    conversationTable.rankingConfigId,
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
            .leftJoin(
                qvConfigTable,
                eq(qvConfigTable.id, conversationTable.creditVotingConfigId),
            )
            .where(and(eq(conversationTable.slugId, conversationSlugId)))
            // Editing currentContentId/projectId can upgrade the row lock too.
            // Take UPDATE up front, before participant KEY SHARE locks can race it.
            .for("update", { of: conversationTable });

        if (conversationResults.length === 0) {
            return { success: false, reason: "not_found" } as const;
        }

        const conversation = conversationResults[0];

        if (
            conversation.projectId !== initialConversation.projectId ||
            (projectChange !== undefined &&
                projectChange.expectedProjectSlug !== conversation.projectSlug)
        ) {
            return {
                success: false,
                reason: "project_assignment_changed",
            } satisfies UpdateConversationServiceResponse;
        }
        const projectChanged = destinationProjectId !== conversation.projectId;
        if (projectChanged) {
            for (const projectId of projectIds) {
                if (await hasActiveDelivery({ db: tx, projectId }))
                    return {
                        success: false,
                        reason: "active_delivery_conflict",
                    } satisfies UpdateConversationServiceResponse;
            }
        }

        // Check if conversation is locked
        if (conversation.moderationAction === "lock") {
            return {
                success: false,
                reason: "conversation_locked",
            } as const;
        }

        // Check if conversation was deleted
        if (
            conversation.currentContentId === null ||
            conversation.currentContentPublicId === null ||
            conversation.currentTitle === null
        ) {
            return { success: false, reason: "not_found" } as const;
        }

        const conversationId = conversation.conversationId;
        // Read settings after the lock: joined configuration rows may have been
        // read before waiting for a concurrent editor to commit.
        const currentSettings = await fetchCurrentConversationTypeSettings({
            db: tx,
            conversationId,
        });
        const currentTypeConfig = currentSettings.presentation;
        if (
            currentTypeConfig.conversationType === "gathering" &&
            (surveyConfig != null ||
                normalizedSeedOpinions.length > 0 ||
                seedOpinionChanges.length > 0)
        ) {
            throw httpErrors.badRequest(
                "Gathering does not support surveys or seed opinions",
            );
        }
        const policyChange = data.participantStatementsChange;
        const currentPolicy = currentSettings.participantStatements;
        if (policyChange !== undefined && !currentPolicy.supported)
            return {
                success: false,
                reason: "participant_statements_unsupported",
            } satisfies UpdateConversationServiceResponse;
        if (
            policyChange !== undefined &&
            currentPolicy.supported &&
            policyChange.expectedEnabled !== currentPolicy.enabled
        )
            return {
                success: false,
                reason: "participant_statements_changed",
            } satisfies UpdateConversationServiceResponse;
        const participantStatements = currentPolicy.supported
            ? ({
                  supported: true,
                  enabled: policyChange?.enabled ?? currentPolicy.enabled,
              } as const)
            : currentPolicy;
        const participantStatementsChanged =
            currentPolicy.supported &&
            participantStatements.supported &&
            currentPolicy.enabled !== participantStatements.enabled;
        if (
            !canEditPublishedConversationTypeConfig({
                current: currentTypeConfig,
                requested: conversationTypeConfig,
            })
        )
            return {
                success: false,
                reason: "conversation_type_fixed",
            } satisfies UpdateConversationServiceResponse;
        const configChanged = !areConversationTypeConfigsEqual({
            left: currentTypeConfig,
            right: conversationTypeConfig,
        });
        if (
            data.expectedConversationTypeConfig !== undefined &&
            !areConversationTypeConfigsEqual({
                left: currentTypeConfig,
                right: data.expectedConversationTypeConfig,
            })
        )
            return {
                success: false,
                reason: "conversation_type_changed",
            } satisfies UpdateConversationServiceResponse;
        if (configChanged && data.expectedConversationTypeConfig === undefined)
            return {
                success: false,
                reason: "conversation_type_changed",
            } satisfies UpdateConversationServiceResponse;
        if (
            (conversation.prioritizationType === "qv" &&
                (normalizedSeedOpinions.length > 0 ||
                    seedOpinionChanges.length > 0)) ||
            (data.qvStatementUpdate !== undefined &&
                conversation.creditVotingConfigId === null)
        ) {
            return {
                success: false,
                reason: "seed_opinions_not_allowed",
            } satisfies UpdateConversationServiceResponse;
        }
        const preparedQv =
            normalizedQvUpdate === undefined ||
            conversation.creditVotingConfigId === null
                ? undefined
                : await prepareQvItemUpdate({
                      db: tx,
                      conversationId,
                      configId: conversation.creditVotingConfigId,
                      isClosed: conversation.isClosed,
                      update: normalizedQvUpdate,
                      lockConfig: true,
                  });
        if (preparedQv !== undefined && !preparedQv.success) return preparedQv;
        if (
            normalizedSeedOpinions.length > 0 ||
            seedOpinionChanges.length > 0
        ) {
            if (
                conversation.isImporting ||
                conversation.externalSourceConfig !== null
            ) {
                return {
                    success: false,
                    reason: "seed_opinions_not_allowed",
                } satisfies UpdateConversationServiceResponse;
            }
        }
        const preparedChanges = await prepareSeedOpinionChanges({
            db: tx,
            conversationId,
            conversationType: conversation.conversationType,
            changes: seedOpinionChanges,
            voteBuffer,
            lockTargets: true,
        });
        if (!preparedChanges.success) return preparedChanges;
        const seedStatementsChanged =
            normalizedSeedOpinions.length > 0 ||
            preparedChanges.changes.length > 0 ||
            (preparedQv !== undefined &&
                (preparedQv.changes.length > 0 ||
                    preparedQv.positions.length > 0));
        const editedOpinions = preparedChanges.changes.filter(
            (change) => change.action === "edit",
        );
        if (editedOpinions.length > 0 || normalizedSeedOpinions.length > 0) {
            const existingOpinions = await fetchConversationSeedOpinions({
                db: tx,
                conversationId,
                conversationType: conversation.conversationType,
            });
            const changedSlugs = new Set(
                preparedChanges.changes.map((change) => change.target.slugId),
            );
            const submittedText = [
                ...editedOpinions.map(
                    (change) => change.document.contentPlainText,
                ),
                ...normalizedSeedOpinions.map((opinion) => opinion.plainText),
            ];
            const duplicateIndex = getDuplicateSeedOpinionIndexes({
                opinions: submittedText.map((plainText, index) => ({
                    index,
                    plainText,
                })),
                existingOpinions: existingOpinions
                    .filter((opinion) => !changedSlugs.has(opinion.slugId))
                    .map((opinion) => htmlToCountedText(opinion.content)),
            }).at(0);
            if (duplicateIndex !== undefined) {
                return {
                    success: false,
                    reason: "invalid_seed_opinion",
                    seedOpinionSlugId:
                        editedOpinions[duplicateIndex]?.target.slugId,
                    seedOpinionFailure: {
                        index:
                            duplicateIndex < editedOpinions.length
                                ? duplicateIndex
                                : duplicateIndex - editedOpinions.length,
                        reason: "duplicate",
                    },
                } satisfies UpdateConversationServiceResponse;
            }
        }
        const surveyAnalysisRefreshContext = buildSurveyAnalysisRefreshContext({
            conversationId,
            slugId: data.conversationSlugId,
            conversationType: conversationTypeConfig.conversationType,
            rankingMode:
                conversationTypeConfig.conversationType === "prioritizing" &&
                conversationTypeConfig.prioritizationType === "comparisons"
                    ? conversationTypeConfig.comparisonMethod
                    : null,
            prioritizationType:
                conversationTypeConfig.conversationType === "prioritizing"
                    ? conversationTypeConfig.prioritizationType
                    : null,
        });
        const effectiveSurveyConfig =
            surveyConfig === undefined
                ? ((await getSurveyConfigForConversation({
                      db: tx,
                      conversationId,
                  })) ?? null)
                : surveyConfig;
        const requestedTranslation: ConversationTranslationSelection =
            languageSettingsSource === "project_inherited"
                ? {
                      source: "project_inherited",
                      projectLanguageSettings: await getProjectLanguageSettings(
                          {
                              db: tx,
                              projectId: destinationProjectId,
                          },
                      ),
                  }
                : {
                      source: "conversation_override",
                      multilingualSetting,
                  };
        const subject = getPremiumEntitlementSubjectForConversation({
            conversation: { projectId: destinationProjectId, userId },
        });
        const restrictedDynamicTranslationFeatures =
            await getRestrictedPremiumFeatures({
                db: tx,
                subject,
                features: ["dynamic_translation"],
                mode: "creation",
                now,
            });
        const canUseDynamicTranslation =
            restrictedDynamicTranslationFeatures.length === 0;
        if (projectChanged) {
            const resultingPremiumFeatures: PremiumFeature[] = [];
            if (effectiveSurveyConfig !== null)
                resultingPremiumFeatures.push("survey");
            const resultingPreferredGroupCount =
                preferredOpinionGroupCount === undefined
                    ? conversation.currentPreferredOpinionGroupCount
                    : preferredOpinionGroupCount;
            if (resultingPreferredGroupCount !== null)
                resultingPremiumFeatures.push("analysis_variants");
            const restrictedFeatures = await getRestrictedPremiumFeatures({
                db: tx,
                subject,
                features: resultingPremiumFeatures,
                mode: "creation",
                now,
            });
            if (restrictedFeatures.length > 0)
                return {
                    success: false,
                    reason: "premium_access_required",
                } satisfies UpdateConversationServiceResponse;
            if (
                projectChange?.target.kind === "no_project" &&
                languageSettingsSource === "project_inherited"
            )
                return {
                    success: false,
                    reason: "invalid_access_settings",
                } satisfies UpdateConversationServiceResponse;
        }
        let translationEdit = authorizeConversationTranslationEdit({
            access: canUseDynamicTranslation
                ? { kind: "configure" }
                : { kind: "disabled_only" },
            requested: requestedTranslation,
        });
        if (
            !translationEdit.success &&
            !projectChanged &&
            conversation.currentLanguageSettingsSource ===
                requestedTranslation.source
        ) {
            const currentTargets = await tx
                .select({
                    languageCode:
                        conversationTranslationTargetLanguageTable.languageCode,
                })
                .from(conversationTranslationTargetLanguageTable)
                .where(
                    and(
                        eq(
                            conversationTranslationTargetLanguageTable.conversationId,
                            conversationId,
                        ),
                        isNull(
                            conversationTranslationTargetLanguageTable.deletedAt,
                        ),
                    ),
                );
            const primaryLanguageCode =
                requestedTranslation.source === "project_inherited"
                    ? requestedTranslation.projectLanguageSettings
                          .defaultLanguageCode
                    : sourceLanguageToDisplayLanguage({
                          sourceLanguageCode:
                              conversation.currentSourceLanguageCode,
                      });
            translationEdit = authorizeConversationTranslationEdit({
                access: {
                    kind: "retain_existing",
                    current: {
                        source: conversation.currentLanguageSettingsSource,
                        dynamicTranslationEnabled:
                            conversation.currentDynamicTranslationEnabled,
                        effectiveTargetLanguageCodes: currentTargets.map(
                            (target) => target.languageCode,
                        ),
                        primaryLanguageCode,
                    },
                },
                requested: requestedTranslation,
            });
        }
        if (!translationEdit.success) return translationEdit;
        const { translationWorkEnabled } = translationEdit;
        const currentBody = toUnionUndefined(conversation.currentBody);
        const contentChanged =
            conversation.currentTitle !== conversationTitle ||
            currentBody !== sanitizedBody;
        let blockSourceLanguageMetadataPromise:
            | Promise<ContentLanguageMetadata>
            | undefined;
        const getBlockSourceLanguageMetadata =
            (): Promise<ContentLanguageMetadata> => {
                blockSourceLanguageMetadataPromise ??= resolveLanguageMetadata({
                    ...buildConversationEditLanguageInput({
                        title: conversationTitle,
                        bodyPlainText,
                        surveyConfig: effectiveSurveyConfig,
                    }),
                    useGoogleLanguageDetection: translationWorkEnabled,
                });
                return blockSourceLanguageMetadataPromise;
            };

        if (!projectChanged && (contentChanged || seedStatementsChanged)) {
            const premiumFeatures = await getPremiumFeaturesInConversation({
                db: tx,
                conversation: {
                    conversationId,
                },
            });
            const restrictedFeatures = await getRestrictedPremiumFeatures({
                db: tx,
                subject,
                features: premiumFeatures,
                mode: "edit",
                now,
            });
            if (restrictedFeatures.length > 0) {
                return {
                    success: false,
                    reason: "premium_access_expired",
                } as const;
            }
        }

        let existingSurveyConfig:
            | Awaited<ReturnType<typeof getActiveSurveyConfigRecord>>
            | undefined;
        if (surveyConfig !== undefined) {
            existingSurveyConfig = await getActiveSurveyConfigRecord({
                db: tx,
                conversationId,
            });
            if (surveyConfig !== null) {
                const restrictedFeatures = await getRestrictedPremiumFeatures({
                    db: tx,
                    subject,
                    features: ["survey"],
                    mode:
                        existingSurveyConfig === undefined
                            ? "creation"
                            : "edit",
                    now,
                });
                if (restrictedFeatures.length > 0) {
                    return {
                        success: false,
                        reason: "premium_access_expired",
                    } as const;
                }
            }
        }

        const updatedPreferredOpinionGroupCount =
            preferredOpinionGroupCount === undefined
                ? conversation.currentPreferredOpinionGroupCount
                : preferredOpinionGroupCount;
        const preferredOpinionGroupCountChanged =
            updatedPreferredOpinionGroupCount !==
            conversation.currentPreferredOpinionGroupCount;
        const updatedAiLabelingEnabled =
            aiLabelingEnabled ?? conversation.aiLabelingEnabled ?? true;
        if (
            conversation.conversationType === "polis" &&
            conversation.votingPresentation === null
        ) {
            throw new Error("Polis conversation has no voting configuration");
        }
        const currentVotingPresentation =
            conversation.votingPresentation ?? "list";
        const updatedVotingPresentation =
            conversationTypeConfig.conversationType === "polis"
                ? conversationTypeConfig.votingPresentation
                : "list";
        const participationModeSettingsSource =
            resolveEditedParticipationModeSettingsSource({
                requestedSource: data.participationModeSettingsSource,
                requestedMode: participationMode,
                currentSource: conversation.participationModeSettingsSource,
                currentEffectiveMode: conversation.participationMode,
            });
        const effectiveParticipationMode = resolveConversationParticipationMode(
            {
                source: participationModeSettingsSource,
                participationMode,
                projectParticipationMode:
                    lockedDestination?.participationMode ??
                    conversation.projectParticipationMode,
            },
        );
        const conversationSettingsChanged =
            participantStatementsChanged ||
            configChanged ||
            projectChanged ||
            isIndexed !== conversation.isIndexed ||
            effectiveParticipationMode !== conversation.participationMode ||
            participationModeSettingsSource !==
                conversation.participationModeSettingsSource ||
            updatedAiLabelingEnabled !==
                (conversation.aiLabelingEnabled ?? true) ||
            updatedVotingPresentation !== currentVotingPresentation ||
            preferredOpinionGroupCountChanged ||
            languageSettingsSource !==
                conversation.currentLanguageSettingsSource;

        if (
            preferredOpinionGroupCount !== undefined &&
            preferredOpinionGroupCount !== null &&
            (projectChanged || preferredOpinionGroupCountChanged)
        ) {
            const restrictedFeatures = await getRestrictedPremiumFeatures({
                db: tx,
                subject,
                features: ["analysis_variants"],
                mode: "creation",
                now,
            });
            if (restrictedFeatures.length > 0) {
                return {
                    success: false,
                    reason: "premium_access_required",
                } as const;
            }
        }

        if (projectChanged) {
            const emailUpdateResult =
                await validateConversationEmailUpdateProjectMove({
                    db: tx,
                    conversationSlugId,
                    projectId: destinationProjectId,
                    enabledOverride: conversationEmailUpdateEnabledOverride,
                    now,
                });
            if (!emailUpdateResult.success) return emailUpdateResult;
        }
        if (
            !projectChanged &&
            conversationEmailUpdateEnabledOverride !== undefined
        ) {
            const emailUpdateResult =
                await updateConversationEmailUpdateOverrideInTransaction({
                    db: tx,
                    userId,
                    conversationSlugId,
                    enabledOverride: conversationEmailUpdateEnabledOverride,
                    now,
                });
            if (!emailUpdateResult.success) {
                if (emailUpdateResult.reason === "target_not_found") {
                    return {
                        success: false,
                        reason: "not_found",
                    } as const;
                }
                return {
                    success: false,
                    reason: emailUpdateResult.reason,
                } as const;
            }
        }

        // Create new conversation content
        let newContentId: number | undefined;
        let newContentPublicId: string | undefined;
        if (contentChanged) {
            const sourceLanguageMetadata =
                await getBlockSourceLanguageMetadata();
            const newContentResult = await tx
                .insert(conversationContentTable)
                .values({
                    conversationId: conversationId,
                    title: conversationTitle,
                    body: sanitizedBody,
                    bodyPlainText,
                    ...contentLanguageMetadataUpdateValues(
                        sourceLanguageMetadata,
                    ),
                })
                .returning({
                    conversationContentId: conversationContentTable.id,
                    publicId: conversationContentTable.publicId,
                });

            newContentId = newContentResult[0].conversationContentId;
            newContentPublicId = newContentResult[0].publicId;
        }

        const emailOverrideUpdate =
            projectChanged &&
            conversationEmailUpdateEnabledOverride !== undefined
                ? {
                      conversationEmailUpdateEnabledOverride,
                      conversationEmailUpdateOverrideUpdatedAt: now,
                      conversationEmailUpdateOverrideUpdatedByUserId: userId,
                  }
                : undefined;
        // Both projects are locked. Even moving to an older or empty survey must
        // advance the participant form version (including when moving back).
        const formerSurveys = projectChanged
            ? await tx
                  .select({ revision: projectSurveyRevisionTable.revision })
                  .from(projectSurveyRevisionTable)
                  .where(
                      eq(
                          projectSurveyRevisionTable.projectId,
                          conversation.projectId,
                      ),
                  )
                  .orderBy(desc(projectSurveyRevisionTable.revision))
                  .limit(1)
            : [];
        const conversationUpdateValues = {
            surveyRevisionOffset: projectChanged
                ? conversation.surveyRevisionOffset +
                  (formerSurveys.at(0)?.revision ?? 0) +
                  1
                : undefined,
            projectId: projectChanged ? destinationProjectId : undefined,
            currentContentId: newContentId,
            isEdited: newContentId === undefined ? undefined : true,
            isIndexed,
            participationMode:
                participationModeSettingsSource === "project_inherited"
                    ? conversation.storedParticipationMode
                    : participationMode,
            participationModeSettingsSource,
            languageSettingsSource,
            updatedAt: now,
            ...emailOverrideUpdate,
        } satisfies Partial<typeof conversationTable.$inferInsert>;

        // Update conversation with new content and settings
        if (participantStatementsChanged) {
            if (
                conversation.conversationType === "polis" &&
                conversation.polisConfigId !== null
            )
                await tx
                    .update(polisConversationConfigTable)
                    .set({
                        allowParticipantStatements:
                            participantStatements.enabled,
                        updatedAt: now,
                    })
                    .where(
                        eq(
                            polisConversationConfigTable.id,
                            conversation.polisConfigId,
                        ),
                    );
            else
                await tx
                    .update(rankingConversationConfigTable)
                    .set({
                        allowParticipantStatements:
                            participantStatements.enabled,
                        updatedAt: now,
                    })
                    .from(conversationTable)
                    .where(
                        and(
                            eq(conversationTable.id, conversationId),
                            eq(
                                rankingConversationConfigTable.id,
                                conversationTable.rankingConfigId,
                            ),
                        ),
                    );
        }
        const updatedConversation = (
            await tx
                .update(conversationTable)
                .set(conversationUpdateValues)
                .where(eq(conversationTable.id, conversationId))
                .returning({
                    isIndexed:
                        effectiveConversationIndexingWithProjectLookup(tx),
                })
        ).at(0);
        if (updatedConversation === undefined) {
            throw httpErrors.notFound("Conversation not found");
        }

        if (
            conversation.conversationType === "polis" &&
            conversation.polisConfigId !== null &&
            (updatedAiLabelingEnabled !==
                (conversation.aiLabelingEnabled ?? true) ||
                updatedVotingPresentation !== currentVotingPresentation ||
                preferredOpinionGroupCountChanged)
        ) {
            await tx
                .update(polisConversationConfigTable)
                .set({
                    aiLabelingEnabled: updatedAiLabelingEnabled,
                    votingPresentation: updatedVotingPresentation,
                    preferredOpinionGroupCount:
                        updatedPreferredOpinionGroupCount,
                    facilitatorPreferenceRevision:
                        preferredOpinionGroupCountChanged
                            ? sql`${polisConversationConfigTable.facilitatorPreferenceRevision} + 1`
                            : undefined,
                    updatedAt: now,
                })
                .where(
                    eq(
                        polisConversationConfigTable.id,
                        conversation.polisConfigId,
                    ),
                );
        }

        const seedWrite = {
            db: tx,
            conversation: {
                id: conversationId,
                slugId: conversationSlugId,
                contentId: newContentId ?? conversation.currentContentId,
                conversationType: conversation.conversationType,
            },
            userId,
            now,
            resolveLanguageMetadata,
            useGoogleLanguageDetection: translationWorkEnabled,
        };
        const {
            addedSeedOpinions,
            addedOpinions,
            rankingItemSources: addedRankingSources,
        } = await appendConversationSeedOpinions({
            ...seedWrite,
            opinions: normalizedSeedOpinions,
        });
        const editedRankingSources = await applySeedOpinionChanges({
            ...seedWrite,
            changes: preparedChanges.changes,
        });
        const qvSources =
            preparedQv !== undefined &&
            conversation.creditVotingConfigId !== null
                ? await applyQvItemUpdate({
                      ...seedWrite,
                      prepared: preparedQv,
                      configId: conversation.creditVotingConfigId,
                  })
                : [];

        let surveySources: SurveyQuestionContentSource[] = [];
        let analysisRefreshScheduled = false;
        if (surveyConfig !== undefined) {
            const sourceLanguageMetadata =
                await getBlockSourceLanguageMetadata();
            const surveyUpdateEffect = await setSurveyConfigForConversation({
                db: tx,
                conversationSlugId: data.conversationSlugId,
                conversationId,
                surveyConfig: surveyConfig ?? null,
                now,
                useGoogleLanguageDetection: translationWorkEnabled,
                sourceLanguageMetadata,
            });
            surveySources = surveyUpdateEffect.currentQuestionSources;
            if (
                shouldRecomputeAnalysisForSurveyConfigChange(surveyUpdateEffect)
            ) {
                analysisRefreshScheduled =
                    await scheduleConversationAnalysisForSurveyChange({
                        db: tx,
                        conversation: surveyAnalysisRefreshContext,
                    });
            }
            await queueConversationSurveyUpdatedEvent({
                db: tx,
                conversationSlugId: data.conversationSlugId,
                configChanged: true,
            });
        }

        let refreshedSourceLanguageMetadata:
            | ContentLanguageMetadata
            | undefined;
        if (
            !contentChanged &&
            translationWorkEnabled &&
            (!conversation.currentDynamicTranslationEnabled ||
                surveyConfig !== undefined)
        ) {
            if (surveyConfig !== undefined) {
                refreshedSourceLanguageMetadata =
                    await getBlockSourceLanguageMetadata();
                await tx
                    .update(conversationContentTable)
                    .set(
                        contentLanguageMetadataUpdateValues(
                            refreshedSourceLanguageMetadata,
                        ),
                    )
                    .where(
                        eq(
                            conversationContentTable.id,
                            conversation.currentContentId,
                        ),
                    );
            } else {
                refreshedSourceLanguageMetadata =
                    await refreshCurrentConversationOwnedContentLanguageMetadata(
                        {
                            db: tx,
                            conversationId,
                            resolveLanguageMetadata,
                            useGoogleLanguageDetection: translationWorkEnabled,
                        },
                    );
            }
        }

        const updatedSourceLanguageMetadata =
            refreshedSourceLanguageMetadata ??
            (contentChanged || surveyConfig !== undefined
                ? await getBlockSourceLanguageMetadata()
                : {
                      sourceLanguageCode:
                          conversation.currentSourceLanguageCode,
                      sourceRawLanguageCode:
                          conversation.currentSourceRawLanguageCode,
                      sourceLanguageProvider:
                          conversation.currentSourceLanguageProvider,
                      sourceLanguageConfidence:
                          conversation.currentSourceLanguageConfidence,
                  });

        const targetLanguagePolicy =
            requestedTranslation.source === "conversation_override"
                ? getConversationOverrideTranslationTargetLanguagePolicy({
                      multilingualSettings:
                          requestedTranslation.multilingualSetting,
                      detectedTargetLanguageCode:
                          sourceLanguageToDisplayLanguage({
                              sourceLanguageCode:
                                  updatedSourceLanguageMetadata.sourceLanguageCode,
                          }),
                  })
                : getProjectTranslationTargetLanguagePolicy({
                      languageSettings:
                          requestedTranslation.projectLanguageSettings,
                  });
        await upsertConversationMultilingualSetting({
            db: tx,
            conversationId,
            setting: {
                dynamicTranslationEnabled:
                    targetLanguagePolicy.dynamicTranslationEnabled,
                additionalLanguageCodes:
                    targetLanguagePolicy.effectiveTargetLanguageCodes,
            },
            now,
        });

        if (
            conversation.conversationType !== "gathering" &&
            (contentChanged ||
                surveyConfig !== undefined ||
                seedStatementsChanged)
        ) {
            await createConversationViewSnapshotsFromCurrentState({
                db: tx,
                conversationId,
                viewReason:
                    contentChanged || seedStatementsChanged
                        ? "conversation_content_updated"
                        : "survey_refreshed",
                emitCommentStatsRealtimeEvent:
                    seedStatementsChanged &&
                    conversation.conversationType === "polis",
            });
        }
        if (seedStatementsChanged) {
            analysisRefreshScheduled =
                (await scheduleConversationAnalysisForSurveyChange({
                    db: tx,
                    conversation: surveyAnalysisRefreshContext,
                })) || analysisRefreshScheduled;
        }

        if (
            translationWorkEnabled &&
            targetLanguagePolicy.effectiveTargetLanguageCodes.length > 0
        ) {
            if (
                surveyConfig !== null &&
                (surveyConfig === undefined || surveySources.length === 0)
            ) {
                surveySources = await fetchCurrentSurveyQuestionSources({
                    db: tx,
                    conversationId,
                    conversationSlugId: data.conversationSlugId,
                });
            }
        }

        const conversationSource: ConversationContentSource = {
            conversationId,
            conversationSlugId: data.conversationSlugId,
            projectId: destinationProjectId,
            languageSettingsSource,
            dynamicTranslationEnabled:
                targetLanguagePolicy.dynamicTranslationEnabled,
            contentId: newContentId ?? conversation.currentContentId,
            publicId: newContentPublicId ?? conversation.currentContentPublicId,
            title: conversationTitle,
            body: sanitizedBody ?? null,
            sourceLanguageCode:
                updatedSourceLanguageMetadata.sourceLanguageCode,
            sourceRawLanguageCode:
                updatedSourceLanguageMetadata.sourceRawLanguageCode,
            sourceLanguageProvider:
                updatedSourceLanguageMetadata.sourceLanguageProvider,
            sourceLanguageConfidence:
                updatedSourceLanguageMetadata.sourceLanguageConfidence,
        };
        const seedOpinionSources =
            translationWorkEnabled &&
            targetLanguagePolicy.effectiveTargetLanguageCodes.length > 0
                ? await fetchSeedOpinionSources({
                      db: tx,
                      conversationId,
                      conversationSlugId: data.conversationSlugId,
                  })
                : [];
        const eagerContentTranslationWorkIds =
            await createEagerContentTranslationWorkForKnownConversation({
                db: tx,
                conversationSource,
                targetLanguagePolicy: {
                    ...targetLanguagePolicy,
                    dynamicTranslationEnabled: translationWorkEnabled,
                },
                surveySources,
                seedOpinionSources,
                rankingItemSources: addedRankingSources.concat(
                    editedRankingSources,
                    qvSources,
                ),
                now,
                log,
            });

        if (
            conversation.conversationType === "gathering" &&
            translationWorkEnabled
        ) {
            eagerContentTranslationWorkIds.push(
                ...(await createEagerGatheringTranslationWork({
                    tx,
                    conversationSlugId: data.conversationSlugId,
                    now,
                    scope: { kind: "conversation" },
                })),
            );
        }

        const projectAssignment: ConversationProjectAssignment | undefined =
            projectChanged &&
            lockedDestination !== undefined &&
            projectChange !== undefined
                ? {
                      previousProjectSlug: conversation.projectSlug,
                      projectSlug: lockedDestination.projectSlug,
                      projectTitle: lockedDestination.projectTitle,
                      target: projectChange.target,
                  }
                : undefined;
        const conversationSettings = {
            participantStatements,
            isIndexed: updatedConversation.isIndexed,
            participationMode: effectiveParticipationMode,
            aiLabelingEnabled: updatedAiLabelingEnabled,
            presentation: projectConversationTypeConfig(conversationTypeConfig),
            preferredOpinionGroupCount: updatedPreferredOpinionGroupCount,
            isClosed: conversation.isClosed,
            projectAssignment,
        };
        if (conversationSettingsChanged) {
            await queueConversationSettingsUpdatedEvent({
                db: tx,
                conversationSlugId,
                settings: conversationSettings,
            });
        }
        const updatedOpinions =
            displayContentViewerPreferences === undefined ||
            conversation.conversationType !== "polis"
                ? undefined
                : await fetchOpinionsByOpinionSlugIdList({
                      db: tx,
                      opinionSlugIdList: preparedChanges.changes
                          .filter((change) => change.action === "edit")
                          .map((change) => change.target.slugId),
                      displayContentViewerPreferences,
                  });
        await assertSeedOpinionEditsHaveNoVotes({
            db: tx,
            conversationId,
            changes: preparedChanges.changes,
        });
        return {
            success: true,
            conversationTypeConfig: configChanged
                ? projectConversationTypeConfig(conversationTypeConfig)
                : undefined,
            participantStatements,
            eagerContentTranslationWorkIds,
            qvStatements:
                conversation.creditVotingConfigId === null
                    ? undefined
                    : await fetchQvItems({
                          db: tx,
                          conversationId,
                          configId: conversation.creditVotingConfigId,
                          isClosed: conversation.isClosed,
                          canEdit: true,
                      }),
            projectAssignment,
            addedSeedOpinions,
            addedOpinions,
            updatedOpinions,
            analysisRefreshScheduled,
            surveyAnalysisRefreshContext,
        } as const;
    };
    const result = await withSeedOpinionChangeRollback({
        operation: () => primaryDb.transaction(updateInTransaction),
    });

    if (!result.success) {
        return result;
    }

    if (result.analysisRefreshScheduled) {
        await wakeScheduledConversationAnalysisForSurveyChange({
            conversation: result.surveyAnalysisRefreshContext,
            valkey,
        });
    }

    for (const opinion of result.addedOpinions) {
        realtimeSSEManager?.broadcastToConversationSubscribersExcept({
            conversationSlugId,
            id: undefined,
            event: "new_opinion",
            data: {
                conversationSlugId,
                opinionSlugId: opinion.opinionSlugId,
                timestamp: Date.now(),
            },
            excludeUserId: userId,
        });
    }

    return {
        success: true,
        conversationTypeConfig: result.conversationTypeConfig,
        eagerContentTranslationWorkIds: result.eagerContentTranslationWorkIds,
        qvStatements: result.qvStatements,
        projectAssignment: result.projectAssignment,
        participantStatements: result.participantStatements,
        addedSeedOpinions: result.addedSeedOpinions,
        addedOpinions: result.addedOpinions,
        updatedOpinions: result.updatedOpinions,
    };
}
