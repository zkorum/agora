import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { polisAndBwsCondition } from "./conversationMethodFilter.js";
import { getOpinionManagementCapabilities } from "./opinionPermissions.js";
import {
    getPrimaryDatabase,
    getReplicaDatabase,
    type ReplicaDatabase,
} from "@/shared-backend/db.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";
import {
    analysisSnapshotOpinionTable,
    conversationViewSnapshotTable,
    opinionContentTable,
    opinionTable,
    opinionModerationTable,
    conversationTable,
    organizationMembershipTable,
    projectOrganizationOwnershipTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { GetUserProfileResponse } from "@/shared/types/dto.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";
import type {
    OpinionItem,
    ExtendedOpinion,
    ExtendedConversationPerSlugId,
} from "@/shared/types/zod.js";
import { httpErrors } from "@fastify/sensible";
import {
    and,
    count,
    eq,
    lt,
    or,
    desc,
    inArray,
    isNotNull,
    isNull,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { useCommonPost } from "./common.js";
import { getPostSlugIdLastCursor } from "./feed.js";
import { getCommentSlugIdLastCursor } from "./comment.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { toModerationProperties } from "./moderationProperties.js";
import { getOrganizationMembershipsByUserId } from "./administrator/organization.js";
import { getProjectIdsWithCapability } from "./projectAccess.js";

interface GetUserCommentsProps {
    db: PostgresJsDatabase;
    userId: string;
    lastCommentSlugId?: string;
    baseImageServiceUrl: string;
    limit: number;
}

function fetchProfileOpinionCounts({
    db,
    opinionIds,
    viewIds,
}: {
    db: ReplicaDatabase;
    opinionIds: number[];
    viewIds: number[];
}) {
    const view = conversationViewSnapshotTable;
    const counts = analysisSnapshotOpinionTable;
    return db
        .select({
            opinionId: opinionTable.id,
            numParticipants: view.participantCount,
            numAgrees: counts.numAgrees,
            numDisagrees: counts.numDisagrees,
            numPasses: counts.numPasses,
        })
        .from(opinionTable)
        .innerJoin(
            view,
            and(
                eq(view.conversationId, opinionTable.conversationId),
                inArray(view.id, viewIds),
            ),
        )
        .leftJoin(
            counts,
            and(
                eq(counts.opinionId, opinionTable.id),
                eq(counts.analysisSnapshotId, view.analysisSnapshotId),
            ),
        )
        .where(inArray(opinionTable.id, opinionIds));
}

export async function getFilteredUserComments({
    db: database,
    userId,
    lastCommentSlugId,
    baseImageServiceUrl,
    limit,
}: GetUserCommentsProps): Promise<ExtendedOpinion[]> {
    const db = getPrimaryDatabase(database);
    try {
        const lastCursor = await getCommentSlugIdLastCursor({
            lastSlugId: lastCommentSlugId,
            db: db,
            authorId: userId,
        });

        const commentResponseList = await db
            .select({
                opinionId: opinionTable.id,
                commentSlugId: opinionTable.slugId,
                createdAt: opinionTable.createdAt,
                updatedAt: opinionTable.updatedAt,
                comment: opinionContentTable.content,
                isEdited: opinionContentTable.isEdited,
                sourceLanguageCode: opinionContentTable.sourceLanguageCode,
                username: userTable.username,
                postId: conversationTable.id,
                postSlugId: conversationTable.slugId,
                visibility: conversationTable.communityResultsVisibility,
                isClosed: conversationTable.isClosed,
                isSeed: opinionTable.isSeed,
                moderationAction: opinionModerationTable.moderationAction,
                moderationExplanation:
                    opinionModerationTable.moderationExplanation,
                moderationReason: opinionModerationTable.moderationReason,
                moderationCreatedAt: opinionModerationTable.createdAt,
                moderationUpdatedAt: opinionModerationTable.updatedAt,
            })
            .from(opinionTable)
            .innerJoin(
                opinionContentTable,
                eq(opinionContentTable.id, opinionTable.currentContentId),
            )
            .innerJoin(userTable, eq(userTable.id, opinionTable.authorId))
            .innerJoin(
                conversationTable,
                eq(conversationTable.id, opinionTable.conversationId),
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
                    eq(opinionTable.authorId, userId),
                    currentOpinionSourceCondition(),
                    readableAnalysisConversationCondition(db),
                    or(
                        isNull(opinionModerationTable.id),
                        eq(opinionModerationTable.moderationAction, "move"),
                    ),
                    lastCursor === undefined
                        ? undefined
                        : or(
                              lt(opinionTable.createdAt, lastCursor.createdAt),
                              and(
                                  eq(
                                      opinionTable.createdAt,
                                      lastCursor.createdAt,
                                  ),
                                  lt(opinionTable.id, lastCursor.opinionId),
                              ),
                          ),
                ),
            )
            .orderBy(desc(opinionTable.createdAt), desc(opinionTable.id))
            .limit(limit);

        if (commentResponseList.length === 0) return [];
        const { fetchPostItems } = useCommonPost();
        const conversations = await fetchPostItems({
            db,
            where: inArray(conversationTable.id, [
                ...new Set(commentResponseList.map((row) => row.postId)),
            ]),
            enableCompactBody: false,
            baseImageServiceUrl,
            currentDisplayLanguage: "en",
        });
        const viewIds = [...conversations.values()].flatMap(
            ({ conversationData }) =>
                conversationData.metadata.conversationViewSnapshotId ?? [],
        );
        const opinionIds = commentResponseList.map(
            ({ opinionId }) => opinionId,
        );
        const reader = getReplicaDatabase(database);
        const countRows = await fetchProfileOpinionCounts({
            db: reader,
            opinionIds,
            viewIds,
        });
        const countsByOpinion = new Map(
            countRows.map((row) => [row.opinionId, row]),
        );
        // A newly published view or opinion may not have reached the replica yet.
        if (reader !== db && countsByOpinion.size < opinionIds.length) {
            const missing = opinionIds.filter((id) => !countsByOpinion.has(id));
            for (const row of await fetchProfileOpinionCounts({
                db,
                opinionIds: missing,
                viewIds,
            })) {
                countsByOpinion.set(row.opinionId, row);
            }
        }
        const extendedCommentList: ExtendedOpinion[] = [];
        const managementBySlugId = await getOpinionManagementCapabilities({
            db,
            opinionSlugIds: commentResponseList.map(
                (opinion) => opinion.commentSlugId,
            ),
            userId,
        });

        for (const opinionResponse of commentResponseList) {
            const post = conversations.get(opinionResponse.postSlugId);
            if (post === undefined) continue;
            const counts = countsByOpinion.get(opinionResponse.opinionId);
            if (counts === undefined)
                throw new Error("Missing profile opinion count snapshot");
            // Policy comes from the primary, even when counts came from a replica.
            const restricted = getCommunityResultsRestriction(opinionResponse);
            const moderationProperties = toModerationProperties(opinionResponse);

            const commentItem: OpinionItem = {
                opinion: opinionResponse.comment,
                sourceLanguageCode: opinionResponse.sourceLanguageCode,
                opinionSlugId: opinionResponse.commentSlugId,
                createdAt: opinionResponse.createdAt,
                updatedAt: opinionResponse.updatedAt,
                numParticipants: counts.numParticipants,
                numDisagrees: restricted ? 0 : (counts.numDisagrees ?? 0),
                numAgrees: restricted ? 0 : (counts.numAgrees ?? 0),
                numPasses: restricted ? 0 : (counts.numPasses ?? 0),
                username: opinionResponse.username,
                moderation: moderationProperties,
                isSeed: opinionResponse.isSeed,
                isEdited: opinionResponse.isEdited,
                management: managementBySlugId.get(
                    opinionResponse.commentSlugId,
                ),
            };

            extendedCommentList.push({
                opinionItem: commentItem,
                conversationData: post.conversationData,
            });
        }

        return extendedCommentList;
    } catch (err: unknown) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error", failure: "userOpinions" },
            error: err,
        });
        throw httpErrors.internalServerError(
            "Database error while fetching user comments",
        );
    }
}

interface GetUserPostProps {
    polisAndBwsOnly?: boolean;
    db: PostgresJsDatabase;
    userId: string;
    lastPostSlugId?: string;
    baseImageServiceUrl: string;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    limit?: number;
}

async function getOwnedActiveConversationCount({
    db,
    userId,
}: {
    db: PostgresJsDatabase;
    userId: string;
}): Promise<number> {
    const countRows = await db
        .select({ count: count() })
        .from(conversationTable)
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
            organizationMembershipTable,
            eq(
                organizationMembershipTable.organizationId,
                projectOrganizationOwnershipTable.organizationId,
            ),
        )
        .where(
            and(
                eq(organizationMembershipTable.userId, userId),
                isNull(organizationMembershipTable.deletedAt),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        );

    return countRows[0].count;
}

export async function getUserPosts({
    db,
    polisAndBwsOnly,
    userId,
    lastPostSlugId,
    baseImageServiceUrl,
    currentDisplayLanguage,
    limit,
}: GetUserPostProps): Promise<ExtendedConversationPerSlugId> {
    try {
        const { fetchPostItems } = useCommonPost();

        const lastCursor = await getPostSlugIdLastCursor({
            lastSlugId: lastPostSlugId,
            db: db,
        });
        const projectIds = await getProjectIdsWithCapability({
            db,
            userId,
            capability: "conversation_edit",
        });
        if (projectIds.length === 0) {
            return new Map();
        }

        const whereClause =
            lastCursor !== undefined
                ? and(
                      inArray(conversationTable.projectId, projectIds),
                      eq(conversationTable.isImporting, false),
                      isNotNull(conversationTable.currentContentId),
                      or(
                          lt(conversationTable.createdAt, lastCursor.createdAt),
                          and(
                              eq(
                                  conversationTable.createdAt,
                                  lastCursor.createdAt,
                              ),
                              lt(
                                  conversationTable.id,
                                  lastCursor.conversationId,
                              ),
                          ),
                      ),
                  )
                : and(
                      inArray(conversationTable.projectId, projectIds),
                      eq(conversationTable.isImporting, false),
                      isNotNull(conversationTable.currentContentId),
                  );

        const postItems = await fetchPostItems({
            db: db,
            limit: limit,
            where: and(
                whereClause,
                polisAndBwsOnly ? polisAndBwsCondition(db) : undefined,
            ),
            enableCompactBody: true,
            personalizedUserId: userId,
            baseImageServiceUrl,
            currentDisplayLanguage,
        });

        return new Map(
            Array.from(postItems, ([conversationSlugId, postItem]) => [
                conversationSlugId,
                postItem.conversationData,
            ]),
        );
    } catch (err: unknown) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error", failure: "userConversations" },
            error: err,
        });
        throw httpErrors.internalServerError(
            "Database error while fetching user posts",
        );
    }
}

interface GetUserProfileProps {
    db: PostgresJsDatabase;
    userId: string;
    baseImageServiceUrl: string;
}

export async function getUserProfile({
    db,
    userId,
    baseImageServiceUrl,
}: GetUserProfileProps): Promise<GetUserProfileResponse> {
    try {
        const userTableResponse = await db
            .select({
                createdAt: userTable.createdAt,
                username: userTable.username,
                isSiteModerator: userTable.isSiteModerator,
                isSiteOrgAdmin: userTable.isSiteOrgAdmin,
            })
            .from(userTable)
            .where(eq(userTable.id, userId));

        if (userTableResponse.length == 0) {
            throw httpErrors.notFound("Failed to locate user profile");
        } else {
            const organizationMemberships =
                await getOrganizationMembershipsByUserId({
                    db: db,
                    userId,
                    baseImageServiceUrl,
                });
            const activePostCount = await getOwnedActiveConversationCount({
                db,
                userId,
            });

            return {
                activePostCount,
                createdAt: userTableResponse[0].createdAt,
                username: userTableResponse[0].username,
                isSiteModerator: userTableResponse[0].isSiteModerator,
                isSiteOrgAdmin: userTableResponse[0].isSiteOrgAdmin,
                organizationList: organizationMemberships.map(
                    (membership) => membership.organization,
                ),
            };
        }
    } catch (err: unknown) {
        logApiError({
            logger: log,
            level: "error",
            event: { event: "application_error", failure: "userProfile" },
            error: err,
        });
        throw httpErrors.internalServerError(
            "Database error while fetching user profile",
        );
    }
}
