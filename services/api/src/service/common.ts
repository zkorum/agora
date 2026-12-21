import {
    legacyPostingOwnerOrder,
    notAutoProvisioned,
} from "./organizationProvisioning.js";
import {
    effectiveConversationIndexing,
    effectiveConversationIndexingWithProjectLookup,
} from "./conversationDiscovery.js";
import {
    getEffectiveConversationParticipationMode,
    getEffectiveConversationParticipationModeWithProjectLookup,
} from "./conversationParticipationMode.js";
import {
    conversationContentTable,
    conversationLinkTable,
    conversationTable,
    userTable,
    opinionTable,
    conversationModerationTable,
    organizationTable,
    polisConversationConfigTable,
    rankingConversationConfigTable,
    qvConfigTable,
    conversationImportSourceTable,
    projectOrganizationOwnershipTable,
    projectTable,
} from "@/shared-backend/schema.js";
import { getProjectCapabilitiesById } from "./projectAccess.js";
import {
    parseStoredConversationTypeConfig,
    parseStoredParticipantStatements,
} from "./conversationTypeConfig.js";
import { toUnionUndefined } from "@/shared/shared.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    ConversationMetadata,
    ExtendedConversationPayload,
    ExtendedConversation,
    ConversationType,
    RankingMode,
    ParticipationMode,
    ConversationCapabilities,
} from "@/shared/types/zod.js";
import type { AllProjectCapability } from "./projectAccessLogic.js";
import {
    zodExternalSourceConfig,
    zodConversationMetadata,
} from "@/shared/types/zod.js";
import { httpErrors } from "@fastify/sensible";
import { eq, desc, SQL, and, isNotNull, isNull, or } from "drizzle-orm";
import {
    ParticipantRestricted,
    restrictedParticipation,
    type ParticipationAction,
} from "./participationRestriction.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { getPrimaryDatabase, getReplicaDatabase } from "@/shared-backend/db.js";
import sanitizeHtml from "sanitize-html";
import { toModerationProperties } from "./moderationProperties.js";
import { imagePathToUrl } from "@/utils/organizationLogic.js";
import { optionalHttpsUrl } from "@/utils/url.js";
import { log } from "@/app.js";
import { alias } from "drizzle-orm/pg-core";
import {
    conversationContentSourceMetadataToContentLanguageMetadataOutput,
    conversationContentSourceMetadataToLanguageSettingOutput,
} from "./conversationLanguage.js";
import {
    DEFAULT_CONVERSATION_MULTILINGUAL_SETTING,
    getConversationMultilingualSettingsByConversationId,
} from "./conversationMultilingual.js";
import { fetchConversationProjectContexts } from "./projectPage.js";
import {
    fetchConversationDisplayCountsByConversationId,
    type ConversationDisplayCounts,
} from "./conversationDisplayCounts.js";

interface FetchedPostItem {
    conversationId: number;
    conversationData: ExtendedConversation;
    conversationContentId: number;
}

type FetchedPostItemPerSlugId = Map<string, FetchedPostItem>;

function getConversationCapabilities({
    projectCapabilities,
    isClosed,
    isImporting,
    isLocked,
}: {
    projectCapabilities: ReadonlySet<AllProjectCapability> | undefined;
    isClosed: boolean;
    isImporting: boolean;
    isLocked: boolean;
}): ConversationCapabilities {
    const canManage = projectCapabilities?.has("conversation_edit") ?? false;
    return {
        canEdit: canManage && !isImporting && !isLocked,
        canDelete: projectCapabilities?.has("conversation_delete") ?? false,
        canModerate: projectCapabilities?.has("conversation_moderate") ?? false,
        canClose: canManage && !isClosed && !isImporting,
        canReopen: canManage && isClosed && !isImporting,
    };
}

function requireJoinedRankingMode({
    conversationId,
    rankingMode,
}: {
    conversationId: number;
    rankingMode: RankingMode | null;
}): RankingMode {
    if (rankingMode !== null) {
        return rankingMode;
    }

    log.error(
        `[CommonPost] Ranking conversation ${String(conversationId)} is missing ranking config`,
    );
    throw httpErrors.internalServerError("Invalid conversation configuration");
}

function requireJoinedPolisConfig({
    aiLabelingEnabled,
    conversationId,
}: {
    aiLabelingEnabled: boolean | null;
    conversationId: number;
}): boolean {
    if (aiLabelingEnabled !== null) {
        return aiLabelingEnabled;
    }

    log.error(
        `[CommonPost] Polis conversation ${String(conversationId)} is missing Polis config`,
    );
    throw httpErrors.internalServerError("Invalid conversation configuration");
}

export function useCommonUser() {
    interface GetUserIdFromUsernameProps {
        db: PostgresJsDatabase;
        username: string;
    }

    async function getUserIdFromUsername({
        db,
        username,
    }: GetUserIdFromUsernameProps) {
        const userTableResponse = await db
            .select({ userId: userTable.id })
            .from(userTable)
            .where(eq(userTable.username, username));

        if (userTableResponse.length == 1) {
            return userTableResponse[0].userId;
        } else {
            throw httpErrors.notFound(
                "Failed to locate user by username: " + username,
            );
        }
    }

    return { getUserIdFromUsername };
}

export function useCommonPost() {
    function requireConversationDisplayCounts({
        countsByConversationId,
        conversationId,
    }: {
        countsByConversationId: Map<number, ConversationDisplayCounts>;
        conversationId: number;
    }): ConversationDisplayCounts {
        const counts = countsByConversationId.get(conversationId);
        if (counts === undefined) {
            throw new Error(
                `Missing conversation view snapshot counts for conversation ${String(conversationId)}`,
            );
        }
        return counts;
    }

    interface IsConversationIdLockedProps {
        db: PostgresJsDatabase;
        conversationId: number;
    }

    async function isConversationIdLocked({
        db,
        conversationId,
    }: IsConversationIdLockedProps): Promise<boolean> {
        const moderationPostsTableResponse = await db
            .select({
                moderationAction: conversationModerationTable.moderationAction,
            })
            .from(conversationModerationTable)
            .where(
                and(
                    eq(
                        conversationModerationTable.conversationId,
                        conversationId,
                    ),
                    eq(conversationModerationTable.moderationAction, "lock"),
                    isNull(conversationModerationTable.deletedAt),
                ),
            )
            .limit(1);

        return moderationPostsTableResponse.length > 0;
    }

    interface FetchPostItemsProps {
        db: PostgresJsDatabase;
        requireCurrentComparisonLifecycle?: boolean;
        limit?: number;
        where: SQL | undefined;
        enableCompactBody: boolean;
        personalizedUserId?: string;
        baseImageServiceUrl: string;
        currentDisplayLanguage: SupportedDisplayLanguageCodes;
    }

    async function fetchPostItems({
        db,
        requireCurrentComparisonLifecycle = false,
        limit,
        where,
        enableCompactBody,
        personalizedUserId,
        baseImageServiceUrl,
        currentDisplayLanguage,
    }: FetchPostItemsProps): Promise<FetchedPostItemPerSlugId> {
        let postItems;

        const personalOrganizationUserTable = alias(
            userTable,
            "personalOrganizationUser",
        );

        // Deduplicate owners before LIMIT, or the feed cursor skips activities.
        const activityKey = [conversationTable.createdAt, conversationTable.id];
        const postItemsQuery = getReplicaDatabase(db)
            .selectDistinctOn(activityKey, {
                title: conversationContentTable.title,
                body: conversationContentTable.body,
                conversationContentId: conversationContentTable.id,
                // metadata
                conversationId: conversationTable.id,
                projectId: conversationTable.projectId,
                currentProjectSlug: projectTable.slug,
                slugId: conversationTable.slugId,
                createdAt: conversationTable.createdAt,
                updatedAt: conversationTable.updatedAt,
                lastReactedAt: conversationTable.lastReactedAt,
                authorName: personalOrganizationUserTable.username,
                organizationName: organizationTable.displayName,
                organizationSlug: organizationTable.slug,
                organizationImagePath: organizationTable.imagePath,
                organizationWebsiteUrl: organizationTable.websiteUrl,
                organizationIsFullImagePath: organizationTable.isFullImagePath,
                organizationDescription: organizationTable.description,
                isIndexed: effectiveConversationIndexing(),
                aiLabelingEnabled:
                    polisConversationConfigTable.aiLabelingEnabled,
                votingPresentation:
                    polisConversationConfigTable.votingPresentation,
                preferredOpinionGroupCount:
                    polisConversationConfigTable.preferredOpinionGroupCount,
                participationMode: getEffectiveConversationParticipationMode(
                    projectTable.participationMode,
                ),
                conversationType: conversationTable.conversationType,
                linkedSourceType: conversationLinkTable.sourceTypeAtPublish,
                rankingMode: rankingConversationConfigTable.rankingMode,
                prioritizationType: conversationTable.prioritizationType,
                allowOpposition: qvConfigTable.allowOpposition,
                polisAllowParticipantStatements:
                    polisConversationConfigTable.allowParticipantStatements,
                comparisonAllowParticipantStatements:
                    rankingConversationConfigTable.allowParticipantStatements,
                isClosed: conversationTable.isClosed,
                isImporting: conversationTable.isImporting,
                closedFinalizedAt: conversationTable.closedFinalizedAt,
                isEdited: conversationTable.isEdited,
                externalSourceConfig:
                    rankingConversationConfigTable.externalSourceConfig,
                sourceLanguageCode: conversationContentTable.sourceLanguageCode,
                sourceRawLanguageCode:
                    conversationContentTable.sourceRawLanguageCode,
                sourceLanguageConfidence:
                    conversationContentTable.sourceLanguageConfidence,
                // import metadata
                importUrl: conversationImportSourceTable.importUrl,
                importConversationUrl:
                    conversationImportSourceTable.importConversationUrl,
                importExportUrl: conversationImportSourceTable.importExportUrl,
                importCreatedAt: conversationImportSourceTable.importCreatedAt,
                importAuthor: conversationImportSourceTable.importAuthor,
                importMethod: conversationImportSourceTable.importMethod,
                // moderation
                moderationAction: conversationModerationTable.moderationAction,
                moderationExplanation:
                    conversationModerationTable.moderationExplanation,
                moderationReason: conversationModerationTable.moderationReason,
                moderationCreatedAt: conversationModerationTable.createdAt,
                moderationUpdatedAt: conversationModerationTable.updatedAt,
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
            .innerJoin(
                conversationContentTable,
                eq(
                    conversationContentTable.id,
                    conversationTable.currentContentId,
                ),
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
                    organizationTable.id,
                    projectOrganizationOwnershipTable.organizationId,
                ),
            )
            .leftJoin(
                personalOrganizationUserTable,
                eq(
                    personalOrganizationUserTable.id,
                    organizationTable.autoProvisionedForUserId,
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
                conversationImportSourceTable,
                eq(
                    conversationImportSourceTable.conversationId,
                    conversationTable.id,
                ),
            )
            .leftJoin(
                qvConfigTable,
                eq(qvConfigTable.id, conversationTable.creditVotingConfigId),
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
                    where,
                    isNull(projectTable.deletedAt),
                    isNull(organizationTable.deletedAt),
                    or(
                        notAutoProvisioned(),
                        eq(personalOrganizationUserTable.isDeleted, false),
                    ),
                ),
            )
            .orderBy(
                desc(conversationTable.createdAt),
                desc(conversationTable.id),
                ...legacyPostingOwnerOrder(),
            );
        if (limit !== undefined) {
            postItems = await postItemsQuery.$dynamic().limit(limit);
        } else {
            postItems = await postItemsQuery;
        }

        const conversationIds = postItems.map(
            (postItem) => postItem.conversationId,
        );
        const conversationSlugIds = postItems.map(
            (postItem) => postItem.slugId,
        );
        const [
            latestViewSnapshotCountsByConversationId,
            multilingualSettingsByConversationId,
            projectContextsBySlugId,
            capabilitiesByProjectId,
        ] = await Promise.all([
            fetchConversationDisplayCountsByConversationId({
                // A pending close has no selection version yet. The detail
                // page uses this read to start or stop finalization polling.
                db:
                    requireCurrentComparisonLifecycle &&
                    postItems.some(
                        (item) => item.prioritizationType === "comparisons",
                    )
                        ? getPrimaryDatabase(db)
                        : db,
                conversationIds,
                userId: personalizedUserId,
            }),
            getConversationMultilingualSettingsByConversationId({
                db,
                conversationIds,
            }),
            fetchConversationProjectContexts({
                db,
                conversationSlugIds,
                currentDisplayLanguage,
            }),
            getProjectCapabilitiesById({
                db,
                userId: personalizedUserId,
                projectIds: [
                    ...new Set(postItems.map((item) => item.projectId)),
                ],
                requestedCapabilities: [
                    "conversation_edit",
                    "conversation_delete",
                    "conversation_moderate",
                ],
            }),
        ]);

        const postItemMap: FetchedPostItemPerSlugId = new Map();

        for (const postItem of postItems) {
            if (enableCompactBody && postItem.body != null) {
                postItem.body = createCompactHtmlBody(postItem.body);
            }

            const moderationProperties = toModerationProperties(postItem);
            const displayCounts = requireConversationDisplayCounts({
                countsByConversationId:
                    latestViewSnapshotCountsByConversationId,
                conversationId: postItem.conversationId,
            });
            const projectContext = projectContextsBySlugId.get(postItem.slugId);
            const metadataBase = {
                participantStatements:
                    parseStoredParticipantStatements(postItem),
                conversationSlugId: postItem.slugId,
                currentProjectSlug: postItem.currentProjectSlug,
                conversationViewSnapshotId:
                    displayCounts.conversationViewSnapshotId,
                moderation: moderationProperties,
                createdAt: postItem.createdAt,
                updatedAt: postItem.isEdited ? postItem.updatedAt : undefined,
                lastReactedAt: postItem.lastReactedAt,
                opinionCount: displayCounts.opinionCount,
                voteCount: displayCounts.voteCount,
                participantCount: displayCounts.participantCount,
                totalOpinionCount: displayCounts.totalOpinionCount,
                totalVoteCount: displayCounts.totalVoteCount,
                totalParticipantCount: displayCounts.totalParticipantCount,
                moderatedOpinionCount: displayCounts.moderatedOpinionCount,
                hiddenOpinionCount: displayCounts.hiddenOpinionCount,
                authorUsername:
                    postItem.authorName ?? postItem.organizationName,
                isIndexed: postItem.isIndexed,
                contentLanguageMetadata:
                    conversationContentSourceMetadataToContentLanguageMetadataOutput(
                        {
                            sourceLanguageCode: postItem.sourceLanguageCode,
                            sourceRawLanguageCode:
                                postItem.sourceRawLanguageCode,
                            sourceLanguageConfidence:
                                postItem.sourceLanguageConfidence,
                        },
                    ),
                languageSetting:
                    conversationContentSourceMetadataToLanguageSettingOutput({
                        sourceLanguageCode: postItem.sourceLanguageCode,
                        sourceRawLanguageCode: postItem.sourceRawLanguageCode,
                        sourceLanguageConfidence:
                            postItem.sourceLanguageConfidence,
                    }),
                multilingualSetting:
                    multilingualSettingsByConversationId.get(
                        postItem.conversationId,
                    ) ?? DEFAULT_CONVERSATION_MULTILINGUAL_SETTING,
                participationMode: postItem.participationMode,
                isClosed:
                    postItem.prioritizationType === "qv" ||
                    postItem.prioritizationType === "comparisons"
                        ? displayCounts.isClosed
                        : postItem.isClosed,
                isFinalizing:
                    postItem.prioritizationType === "comparisons"
                        ? displayCounts.isClosed &&
                          !displayCounts.isClosingFinalized
                        : postItem.prioritizationType === "qv"
                          ? displayCounts.isClosed &&
                            !displayCounts.isClosingFinalized &&
                            (displayCounts.qvLifecycle?.calculationStatus ===
                                "queued" ||
                                displayCounts.qvLifecycle?.calculationStatus ===
                                    "running")
                          : postItem.isClosed &&
                            postItem.closedFinalizedAt === null,
                isEdited: postItem.isEdited,
                organization:
                    postItem.authorName === null
                        ? (() => {
                              const imageUrl = imagePathToUrl({
                                  imagePath: postItem.organizationImagePath,
                                  isFullImagePath:
                                      postItem.organizationIsFullImagePath,
                                  baseImageServiceUrl,
                              });
                              const websiteUrl = optionalHttpsUrl(
                                  postItem.organizationWebsiteUrl,
                              );

                              return {
                                  name: postItem.organizationName,
                                  slug: postItem.organizationSlug,
                                  description:
                                      postItem.organizationDescription ?? "",
                                  ...(websiteUrl === undefined
                                      ? {}
                                      : { websiteUrl }),
                                  ...(imageUrl === undefined
                                      ? {}
                                      : { imageUrl }),
                              };
                          })()
                        : undefined,
                externalSourceConfig: (() => {
                    const parsed = zodExternalSourceConfig.safeParse(
                        postItem.externalSourceConfig,
                    );
                    return parsed.success ? parsed.data : null;
                })(),
                projectContext:
                    projectContext?.projectSlug === postItem.currentProjectSlug
                        ? projectContext
                        : undefined,
                importInfo:
                    postItem.importUrl !== null ||
                    postItem.importConversationUrl !== null ||
                    postItem.importExportUrl !== null ||
                    postItem.importAuthor !== null ||
                    postItem.importCreatedAt !== null
                        ? {
                              method: postItem.importMethod ?? "url",
                              sourceUrl: toUnionUndefined(postItem.importUrl),
                              conversationUrl: toUnionUndefined(
                                  postItem.importConversationUrl,
                              ),
                              exportUrl: toUnionUndefined(
                                  postItem.importExportUrl,
                              ),
                              createdAt: toUnionUndefined(
                                  postItem.importCreatedAt,
                              ),
                              author: toUnionUndefined(postItem.importAuthor),
                          }
                        : undefined,
            };
            const metadata: ConversationMetadata = (() => {
                if (postItem.conversationType === "gathering") {
                    return zodConversationMetadata.parse({
                        ...metadataBase,
                        conversationType: "gathering",
                        responseCount:
                            displayCounts.gatheringResponseCount ?? 0,
                        aiLabelingEnabled: false,
                        preferredOpinionGroupCount: null,
                    });
                }
                if (postItem.conversationType === "prioritizing") {
                    const presentation =
                        parseStoredConversationTypeConfig(postItem);
                    return zodConversationMetadata.parse({
                        ...metadataBase,
                        ...presentation,
                        ...(presentation.conversationType === "prioritizing" &&
                        presentation.prioritizationType === "comparisons"
                            ? {
                                  rankingStatsSnapshotId:
                                      displayCounts.rankingStatsSnapshotId,
                                  comparisonCloseSelectionVersion:
                                      displayCounts.comparisonCloseSelectionVersion,
                              }
                            : {
                                  qvStatsRevision:
                                      displayCounts.qvStatsRevision,
                                  qvGeneration:
                                      displayCounts.qvLifecycle?.generation ??
                                      0,
                              }),
                        aiLabelingEnabled: false,
                        preferredOpinionGroupCount: null,
                    });
                }

                const aiLabelingEnabled = requireJoinedPolisConfig({
                    aiLabelingEnabled: postItem.aiLabelingEnabled,
                    conversationId: postItem.conversationId,
                });
                if (postItem.votingPresentation === null) {
                    throw new Error(
                        `Missing Polis voting presentation for conversation ${String(postItem.conversationId)}`,
                    );
                }

                return zodConversationMetadata.parse({
                    ...metadataBase,
                    conversationType: "polis",
                    votingPresentation: postItem.votingPresentation,
                    aiLabelingEnabled,
                    preferredOpinionGroupCount:
                        postItem.preferredOpinionGroupCount,
                });
            })();

            const payload: ExtendedConversationPayload = {
                title: postItem.title,
                body: toUnionUndefined(postItem.body),
            };

            postItemMap.set(postItem.slugId, {
                conversationId: postItem.conversationId,
                conversationContentId: postItem.conversationContentId,
                conversationData: {
                    metadata: metadata,
                    payload: payload,
                    interaction: {
                        hasVoted: false,
                        votedIndex: 0,
                        conversationCapabilities: getConversationCapabilities({
                            projectCapabilities: capabilitiesByProjectId.get(
                                postItem.projectId,
                            ),
                            isClosed: metadata.isClosed,
                            isImporting: postItem.isImporting,
                            isLocked: postItem.moderationAction === "lock",
                        }),
                    },
                },
            });
        }

        return postItemMap;
    }

    function createCompactHtmlBody(htmlString: string) {
        return sanitizeHtml(htmlString, {
            allowedTags: ["b", "i", "strike", "u"],
            allowedAttributes: {},
            textFilter: function (text) {
                // , tagName
                return text + " ";
            },
        });
    }

    interface PostMetadata {
        id: number;
        contentId: number | null;
        conversationType: ConversationType;
        prioritizationType: "comparisons" | "qv" | null;
        rankingMode: RankingMode | null;
        participantCount: number;
        opinionCount: number;
        voteCount: number;
        totalParticipantCount: number;
        totalOpinionCount: number;
        totalVoteCount: number;
        moderatedOpinionCount: number;
        hiddenOpinionCount: number;
        isIndexed: boolean;
        participationMode: ParticipationMode;
        isClosed: boolean;
    }

    interface GetPostMetadataFromSlugIdProps {
        admission?: { userId: string; action: ParticipationAction };
        db: PostgresJsDatabase;
        conversationSlugId: string;
        lastReactedAt?: Date;
    }

    async function getPostParticipationMetadataFromSlugId({
        db,
        conversationSlugId,
        admission,
    }: GetPostMetadataFromSlugIdProps) {
        const postTableResponse = await db
            .select({
                id: conversationTable.id,
                ...(admission && admission.action !== "withdraw"
                    ? {
                          restricted: restrictedParticipation({
                              db,
                              ...admission,
                          }),
                      }
                    : {}),
                currentContentId: conversationTable.currentContentId,
                isIndexed: effectiveConversationIndexingWithProjectLookup(db),
                participationMode:
                    getEffectiveConversationParticipationModeWithProjectLookup(
                        db,
                    ),
                conversationType: conversationTable.conversationType,
                prioritizationType: conversationTable.prioritizationType,
                rankingMode: rankingConversationConfigTable.rankingMode,
                isClosed: conversationTable.isClosed,
                isEdited: conversationTable.isEdited,
            })
            .from(conversationTable)
            .leftJoin(
                rankingConversationConfigTable,
                eq(
                    rankingConversationConfigTable.id,
                    conversationTable.rankingConfigId,
                ),
            )
            .where(
                and(
                    eq(conversationTable.slugId, conversationSlugId),
                    eq(conversationTable.isImporting, false),
                    isNotNull(conversationTable.currentContentId),
                ),
            )
            .limit(1);
        const post = postTableResponse.at(0);
        if (post === undefined) {
            throw httpErrors.notFound("Conversation slugId not found");
        }
        if (post.restricted) throw new ParticipantRestricted(post.restricted);
        const rankingMode =
            post.prioritizationType === "comparisons"
                ? requireJoinedRankingMode({
                      conversationId: post.id,
                      rankingMode: post.rankingMode,
                  })
                : null;
        return {
            contentId: post.currentContentId,
            id: post.id,
            isIndexed: post.isIndexed,
            participationMode: post.participationMode,
            conversationType: post.conversationType,
            prioritizationType: post.prioritizationType,
            rankingMode,
            isClosed: post.isClosed,
        };
    }

    async function getPostMetadataFromSlugId(
        params: GetPostMetadataFromSlugIdProps,
    ): Promise<PostMetadata> {
        const post = await getPostParticipationMetadataFromSlugId(params);
        const latestViewSnapshotCountsByConversationId =
            await fetchConversationDisplayCountsByConversationId({
                db: params.db,
                conversationIds: [post.id],
            });
        const displayCounts = requireConversationDisplayCounts({
            countsByConversationId: latestViewSnapshotCountsByConversationId,
            conversationId: post.id,
        });

        return {
            ...post,
            participantCount: displayCounts.participantCount,
            voteCount: displayCounts.voteCount,
            opinionCount: displayCounts.opinionCount,
            totalParticipantCount: displayCounts.totalParticipantCount,
            totalVoteCount: displayCounts.totalVoteCount,
            totalOpinionCount: displayCounts.totalOpinionCount,
            moderatedOpinionCount: displayCounts.moderatedOpinionCount,
            hiddenOpinionCount: displayCounts.hiddenOpinionCount,
        };
    }

    return {
        fetchPostItems,
        getPostMetadataFromSlugId,
        getPostParticipationMetadataFromSlugId,
        isConversationIdLocked,
        createCompactHtmlBody,
    };
}

export function useCommonComment() {
    interface GetCommentIdFromCommentSlugIdProps {
        db: PostgresJsDatabase;
        commentSlugId: string;
    }

    async function getCommentIdFromCommentSlugId({
        db,
        commentSlugId,
    }: GetCommentIdFromCommentSlugIdProps) {
        const commentTableResponse = await db
            .select({
                commentId: opinionTable.id,
            })
            .from(opinionTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, opinionTable.conversationId),
            )
            .where(
                and(
                    eq(opinionTable.slugId, commentSlugId),
                    isNotNull(opinionTable.currentContentId),
                    eq(conversationTable.isImporting, false),
                    isNotNull(conversationTable.currentContentId),
                ),
            );

        if (commentTableResponse.length != 1) {
            throw httpErrors.notFound(
                "Failed to locate comment ID from comment slug ID: " +
                    commentSlugId,
            );
        }

        return commentTableResponse[0].commentId;
    }

    interface GetOpinionMetadataFromOpinionSlugIdProps {
        db: PostgresJsDatabase;
        opinionSlugId: string;
    }

    async function getOpinionMetadataFromOpinionSlugId({
        db,
        opinionSlugId,
    }: GetOpinionMetadataFromOpinionSlugIdProps) {
        // Voting and newly created statements need a fresh source lookup.
        const opinionTableResponse = await getPrimaryDatabase(db)
            .select({
                opinionId: opinionTable.id,
                conversationSlugId: conversationTable.slugId,
                conversationId: conversationTable.id,
                opinionCurrentContentId: opinionTable.currentContentId,
            })
            .from(opinionTable)
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, opinionTable.conversationId),
            )
            .where(
                and(
                    eq(opinionTable.slugId, opinionSlugId),
                    eq(conversationTable.isImporting, false),
                    isNotNull(conversationTable.currentContentId),
                ),
            );

        if (opinionTableResponse.length === 0) {
            throw httpErrors.internalServerError(
                "Failed to locate conversation slug ID from opinion slug ID: " +
                    opinionSlugId,
            );
        }

        if (opinionTableResponse.length > 1) {
            log.warn(
                `Multiple opinions found with slug ID ${opinionSlugId}, using first result`,
            );
        }

        return {
            opinionId: opinionTableResponse[0].opinionId,
            conversationSlugId: opinionTableResponse[0].conversationSlugId,
            conversationId: opinionTableResponse[0].conversationId,
            isOpinionDeleted:
                opinionTableResponse[0].opinionCurrentContentId == null,
        };
    }

    return {
        getOpinionMetadataFromOpinionSlugId,
        getCommentIdFromCommentSlugId,
    };
}
