import { log } from "@/app.js";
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
    voteTable,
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
import { createCommentModerationPropertyObject } from "./moderation.js";
import { getOrganizationMembershipsByUserId } from "./administrator/organization.js";
import { getProjectIdsWithCapability } from "./projectAccess.js";
import type { ImportPolisResults } from "@/shared/types/polis.js";
import { generateUUID } from "@/crypto.js";
import type { UserIdPerParticipantId } from "@/utils/dataStructure.js";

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
            const moderationProperties = createCommentModerationPropertyObject(
                opinionResponse.moderationAction,
                opinionResponse.moderationExplanation,
                opinionResponse.moderationReason,
                opinionResponse.moderationCreatedAt,
                opinionResponse.moderationUpdatedAt,
            );

            const commentItem: OpinionItem = {
                opinion: opinionResponse.comment,
                sourceLanguageCode: opinionResponse.sourceLanguageCode,
                opinionSlugId: opinionResponse.commentSlugId,
                createdAt: opinionResponse.createdAt,
                updatedAt: opinionResponse.updatedAt,
                numParticipants: counts.numParticipants,
                numDisagrees: counts.numDisagrees ?? 0,
                numAgrees: counts.numAgrees ?? 0,
                numPasses: counts.numPasses ?? 0,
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
        log.error(err);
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
        log.error(err);
        throw httpErrors.internalServerError(
            "Database error while fetching user posts",
        );
    }
}

export async function getUserVotes({
    db,
    userId,
    limit,
}: {
    db: PostgresJsDatabase;
    userId: string;
    limit?: number;
}): Promise<
    {
        opinionSlugId: string;
        voteId: number;
        conversationId: number;
        conversationSlugId: string;
    }[]
> {
    // What's the point of deleting only an arbitrary subset of votes?
    const preparedQuery = db
        .select({
            opinionSlugId: opinionTable.slugId,
            voteId: voteTable.id,
            conversationId: conversationTable.id,
            conversationSlugId: conversationTable.slugId,
        })
        .from(voteTable)
        .innerJoin(userTable, eq(userTable.id, voteTable.authorId))
        .innerJoin(opinionTable, eq(voteTable.opinionId, opinionTable.id))
        .innerJoin(
            conversationTable,
            eq(opinionTable.conversationId, conversationTable.id),
        )
        .where(
            and(
                eq(voteTable.authorId, userId),
                isNotNull(voteTable.currentContentId), // already deleted votes don't need to be re-deleted, nor should they be displayed
                // votes that were cast on deleted opinions will be deleted via cascade delete later
                // and they are already ignored for counts, so we don't cancel them
                isNotNull(opinionTable.currentContentId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        )
        .orderBy(desc(voteTable.updatedAt), desc(voteTable.id));
    const results =
        limit !== undefined
            ? await preparedQuery.$dynamic().limit(limit)
            : await preparedQuery;
    return results;
}

interface GetUserProfileProps {
    db: PostgresJsDatabase;
    userId: string;
    baseImageServiceUrl: string;
}

interface GetUserIdByPolisParticipantIdsProps {
    db: PostgresJsDatabase;
    polisParticipantIds: number[];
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
        log.error(err);
        throw httpErrors.internalServerError(
            "Database error while fetching user profile",
        );
    }
}

export async function getUserIdByPolisParticipantIds({
    db,
    polisParticipantIds,
}: GetUserIdByPolisParticipantIdsProps): Promise<Record<number, string>> {
    // key == polisUid, value == userId
    const results = await db
        .select({
            userId: userTable.id,
            polisParticipantId: userTable.polisParticipantId,
        })
        .from(userTable)
        .where(inArray(userTable.polisParticipantId, polisParticipantIds));

    const userIdMap: Record<number, string> = {};
    for (const row of results) {
        userIdMap[row.polisParticipantId] = row.userId;
    }

    return userIdMap;
}

interface ParticipantData {
    userIdPerParticipantId: UserIdPerParticipantId;
    participantCount: number;
    voteCount: number;
    opinionCount: number;
}

export async function bulkInsertUsersFromExternalPolisConvo({
    db,
    importedPolisConversation,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    importedPolisConversation: ImportPolisResults;
    conversationSlugId: string;
}): Promise<ParticipantData> {
    const participantIdsFromComments =
        importedPolisConversation.comments_data.map(
            (comment) => comment.participant_id,
        );
    const participantIdsFromVotes = importedPolisConversation.votes_data.map(
        (vote) => vote.participant_id,
    );
    const participantIds = Array.from(
        new Set([...participantIdsFromComments, ...participantIdsFromVotes]),
    );

    const userIdPerParticipantId: Record<number, string> = {};

    const users = participantIds.map((participantId) => {
        const userId = generateUUID();
        userIdPerParticipantId[participantId] = userId;
        return {
            id: userId,
            username: `ext_${conversationSlugId}_${String(participantId)}`,
            isImported: true,
        };
    });
    await db.insert(userTable).values(users);

    const moderatedStatementIds = importedPolisConversation.comments_data
        .filter((comment) => comment.moderated === -1)
        .map((comment) => comment.statement_id);
    const participantIdsFromVotesToUnmoderatedComments =
        importedPolisConversation.votes_data
            .filter(
                (vote) => !moderatedStatementIds.includes(vote.statement_id),
            )
            .map((vote) => vote.participant_id);

    // we assume there are not duplicate votes (edits)
    const voteCount = participantIdsFromVotesToUnmoderatedComments.length;
    const opinionCount =
        importedPolisConversation.comments_data.length -
        moderatedStatementIds.length;
    const participantCount = new Set(
        participantIdsFromVotesToUnmoderatedComments,
    ).size;
    if (
        participantCount !==
        importedPolisConversation.conversation_data.participant_count
    ) {
        const participantIdsFromAllVotes =
            importedPolisConversation.votes_data.map(
                (vote) => vote.participant_id,
            );

        const participantCountForAllVotes = new Set(participantIdsFromAllVotes)
            .size;
        log.warn(
            `[Import] Calculated participantCount=${String(participantCount)} but Polis returned ${String(importedPolisConversation.conversation_data.participant_count)}. ParticipantCountIncludingModerated=${String(participantCountForAllVotes)}`,
        );
    }
    return {
        userIdPerParticipantId,
        participantCount: participantCount,
        voteCount: voteCount,
        opinionCount: opinionCount,
    };
}
