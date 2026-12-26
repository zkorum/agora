import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { httpErrors } from "@fastify/sensible";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";
import { log } from "@/app.js";
import type { Dto } from "@/shared/types/dto.js";
import { isSingleChoice } from "@/shared/surveyChoice.js";
import { zodSurveyQuestionConstraints } from "@/shared/types/zod.js";
import { getPrimaryDatabase, type PostgresTransaction } from "@/shared-backend/db.js";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationModerationTable,
    conversationTable,
    gatheringConfigTable,
    surveyQuestionTable as questionIdentity,
    surveyQuestionContentTable as content,
    surveyConfigTable as config,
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
import { applyQvItemUpdate, fetchQvItems, prepareQvItemUpdate, type NormalizedQvItemUpdate } from "./qvItems.js";
import { resolveContentLanguageMetadata } from "./contentLanguageMetadata.js";
import { createEagerContentTranslationWorkForKnownConversation, resolveConversationTranslationTargetLanguagePolicy } from "./contentTranslation.js";
import { getSurveyConfigForConversation } from "./survey.js";
import {
    canAccessProject,
    projectManagementMembership,
    publishedSource,
} from "./draftManagementAccess.js";

interface AccountScope {
    db: PostgresJsDatabase;
    userId: string;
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
                projectSlugId: projectTable.slugId,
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
                    projectSlugId: projectTable.slugId,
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
                        projectSlugId: projectTable.slugId,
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
                projectSlugId: row.projectSlugId,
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
                projectSlugId: row.projectSlugId,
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

export async function resolveProjectSurveyQuestionBookmark({
    db,
    userId,
    projectSlugId,
    questionReference,
    version,
}: AccountScope & {
    projectSlugId: string;
    questionReference: string;
    version: number;
}) {
    const primary = getPrimaryDatabase(db);
    const uuid = z.uuid().safeParse(questionReference);
    const rows = await primary
        .select({
            questionSlugId: questionIdentity.slugId,
            constraints: content.constraints,
        })
        .from(projectTable)
        .innerJoin(
            questionIdentity,
            eq(questionIdentity.projectId, projectTable.id),
        )
        .innerJoin(config, eq(config.id, questionIdentity.surveyConfigId))
        .innerJoin(content, eq(content.id, questionIdentity.currentContentId))
        .where(
            and(
                eq(projectTable.slugId, projectSlugId),
                isNull(projectTable.deletedAt),
                projectManagementMembership({ db: primary, userId }),
                isNull(config.deletedAt),
                eq(questionIdentity.currentSemanticVersion, version),
                uuid.success
                    ? eq(questionIdentity.projectQuestionId, uuid.data)
                    : eq(questionIdentity.slugId, questionReference),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    if (row && isSingleChoice(zodSurveyQuestionConstraints.parse(row.constraints)))
        return { questionSlugId: row.questionSlugId, version };
}

function linkedSources(db: PostgresJsDatabase) {
    return db
        .select({
            targetId: conversationLinkTable.targetConversationId,
            projectId: conversationTable.projectId,
            slugId: conversationTable.slugId,
            title: conversationContentTable.title,
            type: conversationTable.conversationType,
            closed: conversationTable.isClosed,
        })
        .from(conversationLinkTable)
        .innerJoin(conversationTable, and(
            eq(conversationTable.id, conversationLinkTable.sourceConversationId),
            eq(conversationTable.conversationType, conversationLinkTable.sourceTypeAtPublish),
            publishedSource,
        ))
        .innerJoin(conversationContentTable, eq(conversationContentTable.id, conversationTable.currentContentId));
}

export async function lockLinkedSourceForClose({
    tx,
    targetId,
    projectId,
    sourceSlugId,
}: {
    tx: PostgresTransaction;
    targetId: number;
    projectId: number;
    sourceSlugId: string;
}) {
    const sources = await linkedSources(tx)
        .where(and(
            eq(conversationLinkTable.targetConversationId, targetId),
            eq(conversationTable.projectId, projectId),
            eq(conversationTable.slugId, sourceSlugId),
        ))
        .for("update", { of: conversationTable });
    const source = sources.at(0);
    if (!source) throw httpErrors.conflict("Linked source changed");
    return source;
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
    const source = linkedSources(primary).as("linked_source");
    const row = (
        await primary
            .select({
                projectSlugId: projectTable.slugId,
                conversationType: conversationTable.conversationType,
                prioritizationType: conversationTable.prioritizationType,
                source: {
                    id: source.slugId,
                    title: source.title,
                    conversationType: source.type,
                },
            })
            .from(conversationTable)
            .leftJoin(source, and(
                eq(source.targetId, conversationTable.id),
                eq(source.projectId, conversationTable.projectId),
                eq(source.closed, false),
            ))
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
    const type = row.source?.conversationType;
    return {
        method,
        projectSlugId: row.projectSlugId,
        ...(section === "setup" && row.source && (type === "polis" || type === "gathering")
            ? { closableSource: { ...row.source, conversationType: type } }
            : {}),
    };
}
