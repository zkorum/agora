import { and, desc, eq, exists, isNotNull, isNull } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { log } from "@/app.js";
import type { Dto } from "@/shared/types/dto.js";
import { projectSurveySchema } from "@/shared/projectSurvey.js";
import { getPrimaryDatabase, type PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationModerationTable,
    conversationTable,
    gatheringConfigTable,
    projectContentTable,
    projectSurveyQuestionIdentityTable as questionIdentity,
    projectSurveyRevisionTable as surveyRevision,
    projectTable,
    qvConfigTable,
    rankingConversationConfigTable,
    rankingItemTable,
} from "@/shared-backend/schema.js";
import { organizationRolesWithCapability } from "@/shared/organizationAccess.js";
import { fetchConversationSeedOpinions } from "./conversationSeedOpinions.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import { readPublishedMappingTitleTarget } from "./publishedMappingTitle.js";
import { readGatheringFormat } from "./gatheringAccess.js";
import { applyQvItemUpdate, fetchQvItems, normalizeQvItemUpdate, prepareQvItemUpdate, type NormalizedQvItemUpdate } from "./qvItems.js";
import { resolveContentLanguageMetadata } from "./contentLanguageMetadata.js";
import { createEagerContentTranslationWorkForKnownConversation, resolveConversationTranslationTargetLanguagePolicy } from "./contentTranslation.js";
import { getSurveyConfigForConversation } from "./survey.js";
import {
    canAccessProject,
    eligibleOwners,
    projectManagementMembership,
    publishedSource,
} from "./draftManagementAccess.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
}

export async function savePublishedQvItems({
    db,
    userId,
    request,
}: AccountScope & { request: z.infer<typeof Dto.savePublishedQvItems> }) {
    const { conversationSlugId, ...changes } = request;
    const update = await normalizeQvItemUpdate(changes);
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        const result = await applyPublishedQvItems({
            db: tx,
            userId,
            conversationSlugId,
            update,
        });
        if (result.kind === "rejected") return result;
        return {
            kind: "saved",
            itemSet: await fetchQvItems({
                db: tx,
                ...result.target,
                canEdit: true,
            }),
        } as const;
    });
}

export async function applyPublishedQvItems({
    db: tx,
    userId,
    conversationSlugId,
    update,
}: {
    db: PostgresTransaction;
    userId: string;
    conversationSlugId: string;
    update: NormalizedQvItemUpdate;
}) {
    const scope = and(
        eq(conversationTable.slugId, conversationSlugId),
        eq(conversationTable.prioritizationType, "qv"),
        publishedSource,
        canAccessProject({
            db: tx,
            userId,
            roles: organizationRolesWithCapability("conversation_edit"),
        }),
    );
    const locked = (
        await tx
            .select({ id: conversationTable.id })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(scope)
            .for("update", { of: conversationTable })
    ).at(0);
    if (!locked) throw httpErrors.notFound();
    const current = (
        await tx
            .select({
                conversationId: conversationTable.id,
                projectId: projectTable.id,
                configId: conversationTable.creditVotingConfigId,
                isClosed: conversationTable.isClosed,
                languageSettingsSource:
                    conversationTable.languageSettingsSource,
                dynamicTranslationEnabled:
                    conversationTable.dynamicTranslationEnabled,
                contentId: conversationContentTable.id,
                publicId: conversationContentTable.publicId,
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                sourceRawLanguageCode:
                    conversationContentTable.sourceRawLanguageCode,
                sourceLanguageProvider:
                    conversationContentTable.sourceLanguageProvider,
                sourceLanguageConfidence:
                    conversationContentTable.sourceLanguageConfidence,
                moderationAction: conversationModerationTable.moderationAction,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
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
            .where(scope)
    ).at(0);
    if (current?.configId == null) throw httpErrors.notFound();
    const { configId, isClosed, moderationAction, ...source } = current;
    const now = new Date();
    if (moderationAction === "lock")
        return { kind: "rejected", reason: "not_allowed" } as const;
    const prepared = await prepareQvItemUpdate({
        db: tx,
        conversationId: source.conversationId,
        configId,
        isClosed,
        update,
        lockConfig: true,
    });
    if (!prepared.success)
        return { kind: "rejected", reason: prepared.changeFailure } as const;
    const rankingItemSources = await applyQvItemUpdate({
        db: tx,
        prepared,
        conversation: {
            id: source.conversationId,
            slugId: conversationSlugId,
            contentId: source.contentId,
        },
        configId,
        userId,
        now,
        resolveLanguageMetadata: (input) =>
            resolveContentLanguageMetadata({
                ...input,
                googleCloudCredentials: undefined,
            }),
        useGoogleLanguageDetection: false,
    });
    const conversationSource = { ...source, conversationSlugId };
    const workIds: number[] = [];
    if (rankingItemSources.length > 0) {
        const targetLanguagePolicy =
            await resolveConversationTranslationTargetLanguagePolicy({
                db: tx,
                source: conversationSource,
            });
        if (targetLanguagePolicy.dynamicTranslationEnabled)
            workIds.push(
                ...(await createEagerContentTranslationWorkForKnownConversation(
                    {
                        db: tx,
                        conversationSource,
                        targetLanguagePolicy,
                        rankingItemSources,
                        seedOpinionSources: [],
                        surveySources: [],
                        now,
                        log,
                    },
                )),
            );
    }
    return {
        kind: "saved",
        target: { conversationId: source.conversationId, configId, isClosed },
        workIds,
    } as const;
}

export async function readPublishedComparisonSetup({
    db,
    userId,
    conversationSlugId,
    checkRemovedItemSlugId,
}: AccountScope & z.infer<typeof Dto.publishedComparisonSetupRequest>) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const config = rankingConversationConfigTable;
            const row = (await tx.select({
                conversationId: conversationTable.id,
                projectManagementSlugId: projectTable.managementSlugId,
                conversationTitle: conversationContentTable.title,
                conversationBody: conversationContentTable.body,
                isClosed: conversationTable.isClosed,
                comparisonMethod: config.rankingMode,
                externalSourceConfig: config.externalSourceConfig,
            })
                .from(conversationTable)
                .innerJoin(projectTable, eq(projectTable.id, conversationTable.projectId))
                .innerJoin(conversationContentTable, eq(conversationContentTable.id, conversationTable.currentContentId))
                .leftJoin(config, eq(config.id, conversationTable.rankingConfigId))
                .where(and(
                    eq(conversationTable.slugId, conversationSlugId),
                    publishedSource,
                    canAccessProject({
                        db: tx,
                        userId,
                        roles: organizationRolesWithCapability("conversation_edit"),
                    }),
                ))).at(0);
            if (!row) return undefined;
            const { conversationId, conversationBody, comparisonMethod, externalSourceConfig, ...setup } = row;
            if (comparisonMethod === null)
                return { kind: "other" } as const;
            const [editTarget, items, { participantStatements }] = await Promise.all([
                readPublishedMappingTitleTarget({ db: tx, userId, conversationSlugId, method: "comparisons" }),
                fetchConversationSeedOpinions({ db: tx, conversationId, conversationType: "prioritizing" }),
                fetchCurrentConversationTypeSettings({ db: tx, conversationId }),
            ]);
            if (!editTarget) return undefined;
            // A hidden statement is also absent from Setup. Only a scoped
            // deletion marker confirms an interrupted removal.
            const removedItem = checkRemovedItemSlugId === undefined ? undefined : (
                await tx.select({ slugId: rankingItemTable.slugId })
                    .from(rankingItemTable)
                    .where(and(
                        eq(rankingItemTable.conversationId, conversationId),
                        eq(rankingItemTable.slugId, checkRemovedItemSlugId),
                        eq(rankingItemTable.isSeed, true),
                        isNotNull(rankingItemTable.deletedAt),
                    ))
            ).at(0);
            return {
                kind: "comparisons" as const,
                ...setup,
                conversationBody: conversationBody ?? undefined,
                sourceVersion: editTarget.sourceVersion,
                titleEditing: editTarget.titleEditing,
                comparisonMethod,
                participantStatements,
                canChangeParticipantStatements: participantStatements.supported && editTarget.titleEditing !== "locked",
                canManageSeedItems: externalSourceConfig === null && editTarget.titleEditing === "allowed",
                removedItemSlugId: removedItem?.slugId,
                seedItems: items.map(({ slugId, content, sourceVersion, editing }) => ({
                    itemSlugId: slugId,
                    content,
                    sourceVersion,
                    wordingRanked: !editing.allowed && editing.reason === "has_votes",
                })),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readPublishedQvSetup({
    db,
    userId,
    conversationSlugId,
}: AccountScope & { conversationSlugId: string }) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const row = (await tx
                .select({
                    conversationId: conversationTable.id,
                    projectManagementSlugId: projectTable.managementSlugId,
                    conversationTitle: conversationContentTable.title,
                    conversationBody: conversationContentTable.body,
                    isClosed: conversationTable.isClosed,
                    configId: qvConfigTable.id,
                    allowOpposition: qvConfigTable.allowOpposition,
                    sourceVersion: conversationContentTable.publicId,
                    moderationAction: conversationModerationTable.moderationAction,
                })
                .from(conversationTable)
                .innerJoin(projectTable, eq(projectTable.id, conversationTable.projectId))
                .innerJoin(conversationContentTable, eq(conversationContentTable.id, conversationTable.currentContentId))
                .leftJoin(qvConfigTable, eq(qvConfigTable.id, conversationTable.creditVotingConfigId))
                .leftJoin(conversationModerationTable, and(
                    eq(conversationModerationTable.conversationId, conversationTable.id),
                    isNull(conversationModerationTable.deletedAt),
                ))
                .where(and(
                    eq(conversationTable.slugId, conversationSlugId),
                    publishedSource,
                    canAccessProject({ db: tx, userId, roles: organizationRolesWithCapability("conversation_edit") }),
                ))).at(0);
            if (!row) return undefined;
            const {
                conversationId, configId, allowOpposition,
                conversationBody, moderationAction, ...setup
            } = row;
            if (configId === null || allowOpposition === null) return "other" as const;
            return {
                ...setup,
                conversationSlugId,
                conversationBody: conversationBody ?? undefined,
                allowOpposition,
                surveyConfig: (await getSurveyConfigForConversation({ db: tx, conversationId })) ?? null,
                itemSet: await fetchQvItems({
                    db: tx, conversationId, configId, isClosed: setup.isClosed,
                    canEdit: moderationAction !== "lock",
                }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readPublishedGatheringSetup({
    db,
    userId,
    conversationSlugId,
}: AccountScope & { conversationSlugId: string }) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const row = (
                await tx
                    .select({
                        configId: gatheringConfigTable.id,
                        gatheringMode: gatheringConfigTable.gatheringMode,
                        allowNewResponses: gatheringConfigTable.allowNewResponses,
                        responseVisibility: gatheringConfigTable.responseVisibility,
                        isClosed: conversationTable.isClosed,
                        projectManagementSlugId: projectTable.managementSlugId,
                        conversationTitle: conversationContentTable.title,
                        conversationBody: conversationContentTable.body,
                        sourceVersion: conversationContentTable.publicId,
                    })
                    .from(conversationTable)
                    .innerJoin(projectTable, eq(projectTable.id, conversationTable.projectId))
                    .innerJoin(conversationContentTable, eq(conversationContentTable.id, conversationTable.currentContentId))
                    .leftJoin(gatheringConfigTable, eq(gatheringConfigTable.id, conversationTable.gatheringConfigId))
                    .where(and(
                        eq(conversationTable.slugId, conversationSlugId),
                        publishedSource,
                        canAccessProject({
                            db: tx,
                            userId,
                            roles: organizationRolesWithCapability("conversation_edit"),
                        }),
                    ))
            ).at(0);
            if (!row) return undefined;
            const { configId, gatheringMode, allowNewResponses, responseVisibility } = row;
            if (configId === null || gatheringMode === null ||
                allowNewResponses === null || responseVisibility === null)
                return { kind: "other" } as const;
            return {
                kind: "gathering" as const,
                gatheringMode,
                allowNewResponses,
                responseVisibility,
                isClosed: row.isClosed,
                projectManagementSlugId: row.projectManagementSlugId,
                conversationTitle: row.conversationTitle,
                conversationBody: row.conversationBody ?? undefined,
                sourceVersion: row.sourceVersion,
                responseFormat: await readGatheringFormat({ tx, configId }),
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function readPublishedMappingSetup({
    db,
    userId,
    conversationSlugId,
    seedSuggestionsEnabled = false,
}: AccountScope & {
    conversationSlugId: string;
    seedSuggestionsEnabled?: boolean;
}) {
    return await getPrimaryDatabase(db).transaction(
        async (tx) => {
            const row = await readPublishedMappingTitleTarget({
                db: tx,
                userId,
                conversationSlugId,
            });
            if (!row) return;
            const opinions = await fetchConversationSeedOpinions({
                db: tx,
                conversationId: row.conversationId,
                conversationType: "polis",
                mappingSeedScope: "published_setup",
            });
            const settings = await fetchCurrentConversationTypeSettings({
                db: tx,
                conversationId: row.conversationId,
            });
            if (settings.presentation.conversationType !== "polis") return;
            return {
                sourceVersion: row.sourceVersion,
                votingPresentation: settings.presentation.votingPresentation,
                participantStatements: settings.participantStatements,
                preferredOpinionGroupCount: settings.preferredOpinionGroupCount,
                aiLabelingEnabled: settings.aiLabelingEnabled,
                canRequestSeedSuggestions:
                    seedSuggestionsEnabled &&
                    !row.isClosed &&
                    row.titleEditing === "allowed",
                projectManagementSlugId: row.projectManagementSlugId,
                conversationTitle: row.conversationTitle,
                conversationBody: row.conversationBody ?? undefined,
                isClosed: row.isClosed,
                titleEditing: row.titleEditing,
                seedOpinions: opinions,
            };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
    );
}

export async function resolveManagementProject({
    db,
    userId,
    ...reference
}: AccountScope &
    (
        | { projectManagementSlugId: string }
        | { projectId: number }
        | { projectSlug: string }
    )) {
    const primary = getPrimaryDatabase(db);
    const rows = await primary
        .select({
            projectId: projectTable.id,
            projectManagementSlugId: projectTable.managementSlugId,
            projectSlug: projectTable.slug,
            projectTitle: projectTable.title,
            projectContentId: projectContentTable.id,
            sourceLanguageCode: projectContentTable.sourceLanguageCode,
            sourceRawLanguageCode: projectContentTable.sourceRawLanguageCode,
            dynamicTranslationEnabled: projectTable.dynamicTranslationEnabled,
            canReadDrafts: exists(
                eligibleOwners({ db: primary, userId }),
            ).mapWith(Boolean),
        })
        .from(projectTable)
        .leftJoin(
            projectContentTable,
            and(
                eq(projectContentTable.id, projectTable.currentContentId),
                isNull(projectContentTable.deletedAt),
            ),
        )
        .where(
            and(
                "projectManagementSlugId" in reference
                    ? eq(
                          projectTable.managementSlugId,
                          reference.projectManagementSlugId,
                      )
                    : "projectId" in reference
                      ? eq(projectTable.id, reference.projectId)
                      : eq(projectTable.slug, reference.projectSlug),
                isNull(projectTable.deletedAt),
                projectManagementMembership({ db: primary, userId }),
            ),
        );
    return rows.at(0);
}

export async function resolveProjectSurveyQuestionBookmark({
    db,
    userId,
    projectManagementSlugId,
    questionReference,
    version,
}: AccountScope & {
    projectManagementSlugId: string;
    questionReference: string;
    version: number;
}) {
    const primary = getPrimaryDatabase(db);
    const uuid = z.uuid().safeParse(questionReference);
    const rows = await primary
        .select({
            questionId: questionIdentity.questionId,
            questionSlugId: questionIdentity.slugId,
            definition: surveyRevision.definition,
        })
        .from(projectTable)
        .innerJoin(
            questionIdentity,
            eq(questionIdentity.projectId, projectTable.id),
        )
        .innerJoin(
            surveyRevision,
            eq(surveyRevision.projectId, projectTable.id),
        )
        .where(
            and(
                eq(projectTable.managementSlugId, projectManagementSlugId),
                isNull(projectTable.deletedAt),
                projectManagementMembership({ db: primary, userId }),
                uuid.success
                    ? eq(questionIdentity.questionId, uuid.data)
                    : eq(questionIdentity.slugId, questionReference),
            ),
        )
        .orderBy(desc(surveyRevision.revision))
        .limit(1);
    // Identities outlive removal. Only the current definition can authorize
    // opening a single-choice ranking source at this semantic version.
    const row = rows.at(0);
    if (!row?.definition) return;
    const question = projectSurveySchema
        .parse(row.definition)
        .questions.find((question) => question.id === row.questionId);
    if (
        question &&
        !question.multiple &&
        (question.semanticVersion ?? 1) === version
    )
        return { questionSlugId: row.questionSlugId, version };
}

export async function resolveManagementConversation({
    db,
    userId,
    conversationSlugId,
    section,
}: AccountScope & z.infer<typeof Dto.resolveManagementConversationRequest>) {
    const primary = getPrimaryDatabase(db);
    const capability =
        section === "moderation"
            ? "conversation_moderate"
            : section === "analysis"
              ? "conversation_view_restricted_survey"
              : "conversation_edit";
    const row = (
        await primary
            .select({
                projectManagementSlugId: projectTable.managementSlugId,
                conversationType: conversationTable.conversationType,
                prioritizationType: conversationTable.prioritizationType,
            })
            .from(conversationTable)
            .innerJoin(
                projectTable,
                eq(projectTable.id, conversationTable.projectId),
            )
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    publishedSource,
                    canAccessProject({
                        db: primary,
                        userId,
                        roles: organizationRolesWithCapability(capability),
                    }),
                ),
            )
    ).at(0);
    if (!row) return;
    const method = row.conversationType === "prioritizing"
        ? row.prioritizationType
        : row.conversationType;
    if (method === null) return;
    return { method, projectManagementSlugId: row.projectManagementSlugId };
}
