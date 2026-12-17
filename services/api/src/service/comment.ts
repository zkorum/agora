import { generateRandomSlugId } from "@/crypto.js";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import { getCommunityResultsRestriction } from "./communityResultsVisibility.js";
import { siteModeratorViewerCondition } from "./moderationVisibility.js";
import { matchesModerationText } from "./moderationSearch.js";
import {
    analysisSnapshotResultTable,
    analysisSnapshotTable,
    analysisSnapshotOpinionTable,
    contentTranslationWorkTable,
    opinionContentTable,
    opinionGroupDescriptionTable,
    opinionGroupDescriptionTranslationTable,
    opinionGroupCandidateAssessmentTable,
    opinionGroupCandidateTable,
    opinionGroupCandidateDescriptionLocaleRequestTable,
    opinionGroupCandidateOpinionMetricsTable,
    opinionGroupLineageTable,
    opinionGroupOpinionStatsTable,
    opinionGroupTable,
    opinionGroupUserTable,
    opinionGroupVariantTable,
    opinionTable,
    opinionSubmissionTable,
    opinionContentTranslationTable,
    conversationContentTable,
    conversationTable,
    conversationTranslationTargetLanguageTable,
    conversationViewSnapshotCheckpointReasonTable,
    conversationViewSnapshotTable,
    userTable,
    opinionModerationTable,
    polisAnalysisCloseGenerationTable,
    polisAnalysisCloseTable,
    polisConversationConfigTable,
    voteTable,
} from "@/shared-backend/schema.js";
import type { RealtimeSSEManager } from "./realtimeSSE.js";
import {
    createOpinionNotifications,
    getProjectNotificationRecipientIds,
} from "./notification.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import { createConversationViewSnapshotsFromCurrentState } from "./conversationViewSnapshot.js";
import {
    mappingDescriptionCursor,
    type parseMappingDescriptionCursor,
} from "./mappingDescriptionCursor.js";
import { mappingOutcomes } from "./mappingOutcomes.js";
import type {
    AnalysisFrameGroupLabels,
    AnalysisFrameContent,
    AnalysisFrameGroups,
    AnalysisFrameKey,
    AnalysisFrameManifest,
    AnalysisFrameOpinionList,
    AnalysisFrameOpinionListKind,
    CreateCommentResponse,
    FetchCommentStatsResponse,
    GetOpinionBySlugIdListResponse,
    OpinionPageCursor,
    OpinionListFilter,
} from "@/shared/types/dto.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PgSelect } from "drizzle-orm/pg-core";
import {
    desc,
    asc,
    eq,
    exists,
    sql,
    and,
    isNull,
    isNotNull,
    ne,
    or,
    SQL,
    inArray,
    notInArray,
    count,
    lt,
} from "drizzle-orm";
import type {
    AnalysisOpinionItem,
    DisplayedOpinionItem,
    ModerationReason,
    OpinionItem,
    OpinionModerationAction,
    SlugId,
    PolisKey,
    ClusterStats,
    AnalysisView,
} from "@/shared/types/zod.js";
import { httpErrors } from "@fastify/sensible";
import { useCommonComment } from "./common.js";
import { log } from "@/app.js";
import { logApiError } from "@/logging/privacy.js";
import { createCommentModerationPropertyObject } from "./moderation.js";
import {
    prepareParticipantStatement,
    withParticipantStatementAdmission,
} from "./participantStatementAdmission.js";
import { fetchCurrentConversationTypeSettings } from "./conversationTypeConfig.js";
import type { VoteBuffer } from "./voteBuffer.js";
import { queueOpinionRedactedEvent } from "./realtimeEventOutbox.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    getOpinionGroupAnalysisSelection,
    getSelectedOpinionGroupCandidate,
} from "./opinionGroupAnalysis.js";
import {
    normalizeUserRichTextInput,
    type NormalizedUserRichText,
} from "./richText.js";
import { alias } from "drizzle-orm/pg-core";
import {
    type SupportedDisplayLanguageCodes,
    type SupportedSpokenLanguageCodes,
    ZodSupportedDisplayLanguageCodes,
} from "@/shared/languages.js";
import type {
    LanguageDetectionProvider,
    LocalizedOpinionContent,
} from "@/shared/types/zod.js";
import type { GoogleCloudCredentials } from "@/shared-backend/googleCloudAuth.js";
import {
    contentLanguageMetadataUpdateValues,
    resolveContentLanguageMetadata,
    type ContentLanguageMetadata,
} from "./contentLanguageMetadata.js";
import { getConversationMultilingualSetting } from "./conversationMultilingual.js";
import {
    buildTranslationMetadata,
    type MissingContentTranslationStatus,
    toMissingContentTranslationStatus,
} from "./contentTranslationContent.js";
import type { OpinionContentSource } from "./contentTranslation.js";
import { translationSourceMatchesCurrentSource } from "@/shared-backend/translate.js";
import * as conversationContentService from "./conversationContent.js";
import { getProjectLanguageSettings } from "./projectAccess.js";
import { fetchConversationLink } from "./projectLinks.js";
import {
    canManageOpinion,
    getOpinionManagementCapabilities,
} from "./opinionPermissions.js";
import {
    getConversationOverrideTranslationTargetLanguagePolicy,
    getProjectTranslationTargetLanguagePolicy,
    isConfiguredTranslationTargetLanguage,
    sourceLanguageToDisplayLanguage,
    type TranslationTargetLanguagePolicy,
} from "./translationLanguageSetting.js";

interface LatestConversationOpinionCountSnapshot {
    participantCount: number;
    analysisSnapshotId: number | null;
}

interface OpinionDisplayCounts {
    numParticipants: number;
    numAgrees: number;
    numDisagrees: number;
    numPasses: number;
}

interface OpinionDisplayContentPreferences {
    displayLanguage: SupportedDisplayLanguageCodes;
    targetLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages: SupportedSpokenLanguageCodes[];
    translationAllowed: boolean;
    viewerUserId: string | undefined;
}

type AnalysisOpinionDisplayContentPreferences = Omit<
    OpinionDisplayContentPreferences,
    "viewerUserId"
>;
type AnalysisOpinionRedactionReason = Extract<
    AnalysisOpinionItem["content"],
    { status: "redacted" }
>["reason"];

export type ResolveOpinionDisplayContentPreferences = ({
    db,
}: {
    db: PostgresJsDatabase;
}) => Promise<AnalysisOpinionDisplayContentPreferences>;

export interface OpinionDisplayContentViewerPreferences {
    viewerUserId: string | undefined;
    displayLanguage: SupportedDisplayLanguageCodes;
    spokenLanguages: SupportedSpokenLanguageCodes[];
}

interface OpinionContentRow {
    opinionContentId: number;
    contentPublicId: string;
    comment: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
}

interface OpinionContentTranslationRow {
    translatedContent: string;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
}

type DisplayedOpinionItemPerSlugId = Map<string, DisplayedOpinionItem>;

function getSupportedDisplayLanguage(
    displayLanguage: string,
): SupportedDisplayLanguageCodes {
    const parsed = ZodSupportedDisplayLanguageCodes.safeParse(displayLanguage);
    return parsed.success ? parsed.data : "en";
}

function buildLocalizedOpinionContent({
    source,
    translation,
    targetLanguageCode,
    missingTranslationStatus,
    permitsNewTranslation,
}: {
    source: OpinionContentRow;
    translation: OpinionContentTranslationRow | undefined;
    targetLanguageCode: SupportedDisplayLanguageCodes;
    missingTranslationStatus: MissingContentTranslationStatus;
    permitsNewTranslation: boolean;
}): LocalizedOpinionContent {
    const freshTranslation =
        translation !== undefined &&
        translationSourceMatchesCurrentSource({
            translationSourceLanguageCode: translation.sourceLanguageCode,
            currentSourceLanguageCode: source.sourceLanguageCode,
        })
            ? translation
            : undefined;
    const original = { content: source.comment };

    if (freshTranslation !== undefined) {
        return {
            kind: "translatable",
            sourceVersion: source.contentPublicId,
            initialMode: "translated",
            translation: buildTranslationMetadata({
                targetLanguageCode,
                sourceMetadata: source,
                status: "completed",
            }),
            variants: {
                original,
                translated: { content: freshTranslation.translatedContent },
            },
        };
    }

    if (!permitsNewTranslation) {
        return {
            kind: "original_only",
            sourceVersion: source.contentPublicId,
            initialMode: "original",
            variants: { original },
        };
    }

    return {
        kind: "translatable",
        sourceVersion: source.contentPublicId,
        initialMode: "original",
        translation: buildTranslationMetadata({
            targetLanguageCode,
            sourceMetadata: source,
            status: missingTranslationStatus,
        }),
        variants: {
            original,
        },
    };
}

export function isPersonalNonSeedOpinionByViewer({
    opinionAuthorId,
    viewerUserId,
    isSeed,
}: {
    opinionAuthorId: string | null;
    viewerUserId: string | undefined;
    isSeed: boolean;
}): boolean {
    return !isSeed && opinionAuthorId === viewerUserId;
}

export async function isPersonalNonSeedOpinionAuthoredByUser({
    db,
    conversationSlugId,
    opinionSlugId,
    userId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    opinionSlugId: string;
    userId: string;
}): Promise<boolean> {
    const rows = await db
        .select({ isSeed: opinionTable.isSeed })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                eq(opinionTable.slugId, opinionSlugId),
                eq(opinionTable.authorId, userId),
            ),
        )
        .limit(1);
    const row = rows.at(0);
    return row !== undefined && !row.isSeed;
}

async function fetchLatestConversationOpinionCountSnapshot({
    db,
    conversationId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
}): Promise<LatestConversationOpinionCountSnapshot> {
    const snapshotRows = await getPrimaryDatabase(db)
        .select({
            visibility: conversationTable.communityResultsVisibility,
            isClosed: conversationTable.isClosed,
            participantCount: conversationViewSnapshotTable.participantCount,
            analysisSnapshotId:
                conversationViewSnapshotTable.analysisSnapshotId,
        })
        .from(conversationViewSnapshotTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationViewSnapshotTable.conversationId,
            ),
        )
        .where(
            and(
                eq(
                    conversationViewSnapshotTable.conversationId,
                    conversationId,
                ),
                isNotNull(conversationViewSnapshotTable.activatedAt),
            ),
        )
        .orderBy(
            desc(conversationViewSnapshotTable.createdAt),
            desc(conversationViewSnapshotTable.id),
        )
        .limit(1);

    if (snapshotRows.length === 0) {
        throw new Error(
            `Missing conversation view snapshot counts for conversation ${String(conversationId)}`,
        );
    }

    const snapshot = snapshotRows[0];
    // Legacy clients require numeric counts. Use the existing no-snapshot
    // representation for restricted results, including individual links.
    return {
        participantCount: snapshot.participantCount,
        analysisSnapshotId: getCommunityResultsRestriction(snapshot)
            ? null
            : snapshot.analysisSnapshotId,
    };
}

async function fetchOpinionDisplayCounts({
    db,
    conversationId,
    opinionId,
}: {
    db: PostgresJsDatabase;
    conversationId: number;
    opinionId: number;
}): Promise<OpinionDisplayCounts> {
    const snapshot = await fetchLatestConversationOpinionCountSnapshot({
        db,
        conversationId,
    });

    if (snapshot.analysisSnapshotId === null) {
        // Keep counts snapshot-only. Do not fall back to live opinion counters.
        return {
            numParticipants: snapshot.participantCount,
            numAgrees: 0,
            numDisagrees: 0,
            numPasses: 0,
        };
    }

    const countRows = await db
        .select({
            numAgrees: analysisSnapshotOpinionTable.numAgrees,
            numDisagrees: analysisSnapshotOpinionTable.numDisagrees,
            numPasses: analysisSnapshotOpinionTable.numPasses,
        })
        .from(analysisSnapshotOpinionTable)
        .where(
            and(
                eq(analysisSnapshotOpinionTable.opinionId, opinionId),
                eq(
                    analysisSnapshotOpinionTable.analysisSnapshotId,
                    snapshot.analysisSnapshotId,
                ),
            ),
        )
        .limit(1);

    if (countRows.length === 0) {
        return {
            numParticipants: snapshot.participantCount,
            numAgrees: 0,
            numDisagrees: 0,
            numPasses: 0,
        };
    }

    const counts = countRows[0];
    return {
        numParticipants: snapshot.participantCount,
        numAgrees: counts.numAgrees,
        numDisagrees: counts.numDisagrees,
        numPasses: counts.numPasses,
    };
}

interface GetCommentSlugIdLastCursorProps {
    lastSlugId: string | undefined;
    db: PostgresJsDatabase;
    authorId: string;
}

export async function getCommentSlugIdLastCursor({
    lastSlugId,
    db,
    authorId,
}: GetCommentSlugIdLastCursorProps): Promise<
    | {
          createdAt: Date;
          opinionId: number;
      }
    | undefined
> {
    let lastCursor;

    if (lastSlugId) {
        const selectResponse = await db
            .select({
                createdAt: opinionTable.createdAt,
                opinionId: opinionTable.id,
            })
            .from(opinionTable)
            .where(
                and(
                    eq(opinionTable.slugId, lastSlugId),
                    eq(opinionTable.authorId, authorId),
                ),
            );
        if (selectResponse.length == 1) {
            lastCursor = selectResponse[0];
        } else {
            // Ignore the slug ID if it cannot be found
        }
    }

    return lastCursor;
}

interface FetchOpinionsProps {
    db: PostgresJsDatabase;
    postSlugId: SlugId;
    personalizationUserId?: string;
    filterTarget: OpinionListFilter | "unanswered_discover" | "unanswered_new";
    limit: number;
    excludedOpinionSlugIds: string[];
    cursor: OpinionPageCursor | null;
    displayContentPreferences: OpinionDisplayContentPreferences;
}

interface FetchOpinionsByPostIdProps extends Omit<
    FetchOpinionsProps,
    "postSlugId"
> {
    postId: number;
    includeMoved?: boolean;
    moderationSearch?: string | number[];
    reportedOnly?: import("drizzle-orm").SQL;
}

export function opinionSearchCondition({
    search,
    translationAllowed,
}: {
    search?: string;
    translationAllowed?: boolean;
}) {
    if (!search) return undefined;
    return or(
        matchesModerationText({
            search,
            text: opinionContentTable.contentPlainText,
            html: opinionContentTable.content,
        }),
        and(
            eq(opinionTable.isSeed, false),
            eq(userTable.isDeleted, false),
            matchesModerationText({ search, text: userTable.username }),
        ),
        translationAllowed
            ? matchesModerationText({
                  search,
                  html: opinionContentTranslationTable.translatedContent,
              })
            : undefined,
    );
}

function getUnansweredOpinionFilter({
    personalizationUserId,
    excludedOpinionSlugIds,
}: {
    personalizationUserId: string | undefined;
    excludedOpinionSlugIds: string[];
}): SQL | undefined {
    return and(
        isNull(opinionModerationTable.id),
        personalizationUserId === undefined ? undefined : isNull(voteTable.id),
        excludedOpinionSlugIds.length === 0
            ? undefined
            : notInArray(opinionTable.slugId, excludedOpinionSlugIds),
    );
}

function getPersonalOpinionFilter({
    filter,
    userId,
}: {
    filter: FetchOpinionsProps["filterTarget"];
    userId: string | undefined;
}): SQL | undefined {
    if (filter !== "my_statements" && filter !== "my_votes") return undefined;
    if (userId === undefined)
        throw httpErrors.unauthorized(
            "Authentication required for personal statement filters",
        );
    return filter === "my_statements"
        ? eq(opinionTable.authorId, userId)
        : isNotNull(voteTable.currentContentId);
}

export async function fetchOpinionsByPostId({
    db,
    postId,
    includeMoved = false,
    moderationSearch,
    reportedOnly,
    personalizationUserId,
    filterTarget,
    limit,
    excludedOpinionSlugIds,
    cursor,
    displayContentPreferences,
}: FetchOpinionsByPostIdProps): Promise<{
    items: DisplayedOpinionItemPerSlugId;
    cursorsByOpinionSlugId: Map<string, OpinionPageCursor>;
}> {
    const personalOpinionFilter = getPersonalOpinionFilter({
        filter: filterTarget,
        userId: personalizationUserId,
    });

    const latestCountSnapshot =
        await fetchLatestConversationOpinionCountSnapshot({
            db,
            conversationId: postId,
        });
    const countAnalysisSnapshotOpinionTable = alias(
        analysisSnapshotOpinionTable,
        "countAnalysisSnapshotOpinion",
    );
    const routingAnalysisSnapshotOpinionTable = alias(
        analysisSnapshotOpinionTable,
        "routingAnalysisSnapshotOpinion",
    );

    let whereClause: SQL | undefined = and(
        eq(opinionTable.conversationId, postId),
        isNotNull(opinionTable.currentContentId),
        personalOpinionFilter,
    );
    let orderByClause = [desc(opinionTable.createdAt), desc(opinionTable.id)]; // default value, shouldn't be needed but ts doesn't understand how to terminate nested switch
    let shouldJoinVoteTable = false;
    let discoverAnalysisSnapshotId: number | undefined;

    switch (filterTarget) {
        case "moderated": {
            whereClause = and(
                whereClause,
                ne(opinionModerationTable.moderationAction, "hide"),
                isNotNull(opinionModerationTable.id),
            );
            break;
        }
        case "hidden": {
            if (personalizationUserId === undefined)
                throw httpErrors.unauthorized("Site moderator required");
            whereClause = and(
                whereClause,
                siteModeratorViewerCondition({
                    db,
                    userId: personalizationUserId,
                }),
                eq(opinionModerationTable.moderationAction, "hide"),
                isNotNull(opinionModerationTable.id),
            );
            break;
        }
        case "new": {
            whereClause = and(
                whereClause,
                or(
                    isNull(opinionModerationTable.id),
                    includeMoved
                        ? ne(opinionModerationTable.moderationAction, "hide")
                        : undefined,
                ),
            );
            break;
        }
        case "my_statements": {
            whereClause = and(
                whereClause,
                or(
                    isNull(opinionModerationTable.id),
                    ne(opinionModerationTable.moderationAction, "hide"),
                ),
            );
            break;
        }
        case "unanswered_new": {
            whereClause = and(
                whereClause,
                getUnansweredOpinionFilter({
                    personalizationUserId,
                    excludedOpinionSlugIds,
                }),
            );
            shouldJoinVoteTable = personalizationUserId !== undefined;
            break;
        }
        case "unanswered_discover":
        case "discover": {
            whereClause = and(
                whereClause,
                filterTarget === "discover"
                    ? isNull(opinionModerationTable.id)
                    : getUnansweredOpinionFilter({
                          personalizationUserId,
                          excludedOpinionSlugIds,
                      }),
            );
            if (cursor?.kind === "discover") {
                if (cursor.routingSnapshotId !== null) {
                    const snapshots = await db
                        .select({ id: analysisSnapshotTable.id })
                        .from(analysisSnapshotTable)
                        .where(
                            and(
                                eq(
                                    analysisSnapshotTable.id,
                                    cursor.routingSnapshotId,
                                ),
                                eq(
                                    analysisSnapshotTable.conversationId,
                                    postId,
                                ),
                            ),
                        )
                        .limit(1);
                    if (snapshots.length === 0) {
                        throw httpErrors.badRequest(
                            "Opinion page cursor references another conversation",
                        );
                    }
                }
                discoverAnalysisSnapshotId =
                    cursor.routingSnapshotId ?? undefined;
            } else {
                const selectedCandidate =
                    await getSelectedOpinionGroupCandidate({
                        db,
                        conversationId: postId,
                        displayLanguage: "en",
                    });
                discoverAnalysisSnapshotId = selectedCandidate?.snapshotId;
            }

            const discoverOrderClause =
                discoverAnalysisSnapshotId === undefined
                    ? [desc(opinionTable.createdAt), desc(opinionTable.id)]
                    : [
                          sql`${routingAnalysisSnapshotOpinionTable.routingPriority} DESC NULLS LAST`,
                          desc(opinionTable.createdAt),
                          desc(opinionTable.id),
                      ];

            // For authenticated users, sort unvoted opinions first, then by routing priority.
            if (personalizationUserId) {
                shouldJoinVoteTable = true;
                orderByClause = [
                    ...(filterTarget === "discover"
                        ? [asc(isNotNull(voteTable.id))]
                        : []),
                    ...discoverOrderClause,
                ];
            } else {
                orderByClause = discoverOrderClause;
            }
            break;
        }
        case "my_votes": {
            shouldJoinVoteTable = true;
            // Show only visible voted opinions. Hidden opinions are moderator-only.
            // Filter by currentContentId to exclude cancelled votes (currentContentId = NULL when cancelled)
            whereClause = and(
                whereClause,
                or(
                    isNull(opinionModerationTable.id),
                    ne(opinionModerationTable.moderationAction, "hide"),
                ),
            );
            // Sort by most recent votes first
            orderByClause = [desc(voteTable.updatedAt), desc(voteTable.id)];
            break;
        }
    }
    if (cursor !== null) {
        if (
            (filterTarget === "discover" && cursor.kind !== "discover") ||
            (filterTarget === "my_votes" && cursor.kind !== "votes") ||
            (filterTarget !== "discover" &&
                filterTarget !== "my_votes" &&
                cursor.kind !== "created")
        ) {
            throw httpErrors.badRequest(
                "Opinion page cursor does not match its filter",
            );
        }
        if (cursor.kind === "discover" || cursor.kind === "created") {
            const olderOpinion = or(
                lt(opinionTable.createdAt, cursor.createdAt),
                and(
                    eq(opinionTable.createdAt, cursor.createdAt),
                    lt(opinionTable.id, cursor.opinionId),
                ),
            );
            if (cursor.kind === "created") {
                whereClause = and(whereClause, olderOpinion);
            } else {
                const voteOrder = shouldJoinVoteTable
                    ? sql<number>`case when ${voteTable.id} is null then 0 else 1 end`
                    : sql<number>`0`;
                const priority =
                    discoverAnalysisSnapshotId === undefined
                        ? sql<number>`0`
                        : sql<number>`coalesce(${routingAnalysisSnapshotOpinionTable.routingPriority}, '-Infinity'::real)`;
                const cursorPriority =
                    discoverAnalysisSnapshotId === undefined
                        ? sql<number>`0`
                        : sql<number>`coalesce(${cursor.routingPriority}, '-Infinity'::real)`;
                const belowPriority = or(
                    sql`${priority} < ${cursorPriority}`,
                    and(sql`${priority} = ${cursorPriority}`, olderOpinion),
                );
                const cursorVoteOrder = cursor.wasVoted ? 1 : 0;
                whereClause = and(
                    whereClause,
                    ne(opinionTable.id, cursor.opinionId),
                    or(
                        sql`${voteOrder} > ${cursorVoteOrder}`,
                        and(
                            sql`${voteOrder} = ${cursorVoteOrder}`,
                            belowPriority,
                        ),
                    ),
                );
            }
        } else {
            whereClause = and(
                whereClause,
                or(
                    lt(voteTable.updatedAt, cursor.voteUpdatedAt),
                    and(
                        eq(voteTable.updatedAt, cursor.voteUpdatedAt),
                        lt(voteTable.id, cursor.voteId),
                    ),
                ),
            );
        }
    }
    // Build query with conditional vote table join
    let query = db
        .select({
            // comment payload
            commentSlugId: opinionTable.slugId,
            opinionId: opinionTable.id,
            wasVoted: shouldJoinVoteTable
                ? sql<boolean>`${voteTable.id} is not null`
                : sql<boolean>`false`,
            voteId: shouldJoinVoteTable
                ? voteTable.id
                : sql<number | null>`null`,
            voteUpdatedAt: shouldJoinVoteTable
                ? voteTable.updatedAt
                : sql<Date | null>`null`,
            routingPriority:
                discoverAnalysisSnapshotId === undefined
                    ? sql<number | null>`null`
                    : routingAnalysisSnapshotOpinionTable.routingPriority,
            opinionContentId: opinionContentTable.id,
            contentPublicId: opinionContentTable.publicId,
            isEdited: opinionContentTable.isEdited,
            createdAt: opinionTable.createdAt,
            updatedAt: opinionTable.updatedAt,
            comment: opinionContentTable.content,
            sourceLanguageCode: opinionContentTable.sourceLanguageCode,
            sourceRawLanguageCode: opinionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: opinionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                opinionContentTable.sourceLanguageConfidence,
            translatedContent: opinionContentTranslationTable.translatedContent,
            translationSourceLanguageCode:
                opinionContentTranslationTable.sourceLanguageCode,
            translationWorkStatus: contentTranslationWorkTable.status,
            authorId: opinionTable.authorId,
            numAgrees: countAnalysisSnapshotOpinionTable.numAgrees,
            numDisagrees: countAnalysisSnapshotOpinionTable.numDisagrees,
            numPasses: countAnalysisSnapshotOpinionTable.numPasses,
            username:
                sql<string>`CASE WHEN ${userTable.isDeleted} = false THEN ${userTable.username} ELSE '' END`.as(
                    "username",
                ),
            isSeed: opinionTable.isSeed,
            moderationAction: opinionModerationTable.moderationAction,
            moderationExplanation: opinionModerationTable.moderationExplanation,
            moderationReason: opinionModerationTable.moderationReason,
            moderationCreatedAt: opinionModerationTable.createdAt,
            moderationUpdatedAt: opinionModerationTable.updatedAt,
        })
        .from(opinionTable)
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, opinionTable.currentContentId),
        )
        .leftJoin(
            opinionContentTranslationTable,
            and(
                eq(
                    opinionContentTranslationTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    opinionContentTranslationTable.displayLanguageCode,
                    displayContentPreferences.targetLanguage,
                ),
            ),
        )
        .leftJoin(
            contentTranslationWorkTable,
            and(
                eq(contentTranslationWorkTable.sourceKind, "opinion"),
                eq(
                    contentTranslationWorkTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    contentTranslationWorkTable.displayLanguageCode,
                    displayContentPreferences.targetLanguage,
                ),
            ),
        )
        .leftJoin(
            countAnalysisSnapshotOpinionTable,
            latestCountSnapshot.analysisSnapshotId === null
                ? sql`false`
                : and(
                      eq(
                          countAnalysisSnapshotOpinionTable.opinionId,
                          opinionTable.id,
                      ),
                      eq(
                          countAnalysisSnapshotOpinionTable.analysisSnapshotId,
                          latestCountSnapshot.analysisSnapshotId,
                      ),
                  ),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        );

    // Add vote table join for discover (authenticated) and my_votes filters
    if (shouldJoinVoteTable && personalizationUserId) {
        query = query.leftJoin(
            voteTable,
            and(
                eq(voteTable.opinionId, opinionTable.id),
                eq(voteTable.authorId, personalizationUserId),
                isNotNull(voteTable.currentContentId),
            ),
        );
    }

    if (discoverAnalysisSnapshotId !== undefined) {
        query = query.leftJoin(
            routingAnalysisSnapshotOpinionTable,
            and(
                eq(
                    routingAnalysisSnapshotOpinionTable.opinionId,
                    opinionTable.id,
                ),
                eq(
                    routingAnalysisSnapshotOpinionTable.analysisSnapshotId,
                    discoverAnalysisSnapshotId,
                ),
            ),
        );
    }

    const results = await query
        .orderBy(...orderByClause)
        .where(
            and(
                whereClause,
                currentOpinionSourceCondition(),
                reportedOnly,
                Array.isArray(moderationSearch)
                    ? inArray(opinionTable.id, moderationSearch)
                    : opinionSearchCondition({
                          search: moderationSearch,
                          translationAllowed:
                              displayContentPreferences.translationAllowed,
                      }),
            ),
        )
        .limit(limit);

    const opinionItemMap: DisplayedOpinionItemPerSlugId = new Map<
        string,
        DisplayedOpinionItem
    >();
    const cursorsByOpinionSlugId = new Map<string, OpinionPageCursor>();
    const managementBySlugId = await getOpinionManagementCapabilities({
        db,
        opinionSlugIds: results.map((opinion) => opinion.commentSlugId),
        userId: personalizationUserId,
    });
    for (const opinionResponse of results) {
        let cursorForOpinion: OpinionPageCursor;
        if (filterTarget === "my_votes") {
            if (
                opinionResponse.voteId === null ||
                opinionResponse.voteUpdatedAt === null
            ) {
                throw new Error("An active vote has no vote cursor");
            }
            cursorForOpinion = {
                kind: "votes",
                opinionSlugId: opinionResponse.commentSlugId,
                voteId: opinionResponse.voteId,
                voteUpdatedAt: opinionResponse.voteUpdatedAt,
            };
        } else if (
            filterTarget === "discover" ||
            filterTarget === "unanswered_discover"
        ) {
            cursorForOpinion = {
                kind: "discover",
                opinionSlugId: opinionResponse.commentSlugId,
                opinionId: opinionResponse.opinionId,
                createdAt: opinionResponse.createdAt,
                wasVoted: opinionResponse.wasVoted,
                routingPriority: opinionResponse.routingPriority,
                routingSnapshotId: discoverAnalysisSnapshotId ?? null,
            };
        } else {
            cursorForOpinion = {
                kind: "created",
                opinionSlugId: opinionResponse.commentSlugId,
                opinionId: opinionResponse.opinionId,
                createdAt: opinionResponse.createdAt,
            };
        }
        cursorsByOpinionSlugId.set(
            opinionResponse.commentSlugId,
            cursorForOpinion,
        );
        const moderationProperties = createCommentModerationPropertyObject(
            opinionResponse.moderationAction,
            opinionResponse.moderationExplanation,
            opinionResponse.moderationReason,
            opinionResponse.moderationCreatedAt,
            opinionResponse.moderationUpdatedAt,
        );

        const item: DisplayedOpinionItem = {
            opinion: opinionResponse.comment,
            sourceLanguageCode: opinionResponse.sourceLanguageCode,
            opinionSlugId: opinionResponse.commentSlugId,
            createdAt: opinionResponse.createdAt,
            numParticipants: latestCountSnapshot.participantCount,
            numDisagrees: opinionResponse.numDisagrees ?? 0,
            numAgrees: opinionResponse.numAgrees ?? 0,
            numPasses: opinionResponse.numPasses ?? 0,
            updatedAt: opinionResponse.updatedAt,
            username: opinionResponse.username,
            moderation: moderationProperties,
            isSeed: opinionResponse.isSeed,
            isEdited: opinionResponse.isEdited,
            management: managementBySlugId.get(opinionResponse.commentSlugId),
            displayContent: conversationContentService.toOpinionDisplayContent({
                content: buildLocalizedOpinionContent({
                    source: {
                        opinionContentId: opinionResponse.opinionContentId,
                        contentPublicId: opinionResponse.contentPublicId,
                        comment: opinionResponse.comment,
                        sourceLanguageCode: opinionResponse.sourceLanguageCode,
                        sourceRawLanguageCode:
                            opinionResponse.sourceRawLanguageCode,
                        sourceLanguageProvider:
                            opinionResponse.sourceLanguageProvider,
                        sourceLanguageConfidence:
                            opinionResponse.sourceLanguageConfidence,
                    },
                    translation:
                        opinionResponse.translatedContent === null
                            ? undefined
                            : {
                                  translatedContent:
                                      opinionResponse.translatedContent,
                                  sourceLanguageCode:
                                      opinionResponse.translationSourceLanguageCode,
                              },
                    targetLanguageCode:
                        displayContentPreferences.targetLanguage,
                    // Hidden opinions are read-only even for site moderators.
                    permitsNewTranslation:
                        opinionResponse.moderationAction !== "hide",
                    missingTranslationStatus: toMissingContentTranslationStatus(
                        opinionResponse.translationWorkStatus ??
                            "not_requested",
                    ),
                }),
                translationAllowed:
                    displayContentPreferences.translationAllowed &&
                    !isPersonalNonSeedOpinionByViewer({
                        opinionAuthorId: opinionResponse.authorId,
                        viewerUserId: displayContentPreferences.viewerUserId,
                        isSeed: opinionResponse.isSeed,
                    }),
                displayLanguage: displayContentPreferences.displayLanguage,
                spokenLanguages: displayContentPreferences.spokenLanguages,
            }),
        };
        opinionItemMap.set(opinionResponse.commentSlugId, item);
    }

    return {
        items: opinionItemMap,
        cursorsByOpinionSlugId,
    };
}

export async function fetchOpinionsByPostSlugId({
    db,
    postSlugId,
    personalizationUserId,
    filterTarget,
    limit,
    excludedOpinionSlugIds,
    cursor,
    displayContentPreferences,
}: FetchOpinionsProps): Promise<{
    items: DisplayedOpinionItemPerSlugId;
    cursorsByOpinionSlugId: Map<string, OpinionPageCursor>;
}> {
    const postId = await getPostIdFromPostSlugId(db, postSlugId);
    return await fetchOpinionsByPostId({
        db,
        postId,
        personalizationUserId,
        filterTarget,
        limit,
        excludedOpinionSlugIds,
        cursor,
        displayContentPreferences,
    });
}

export async function countUnansweredOpinions({
    db,
    conversationSlugId,
    personalizationUserId,
    excludedOpinionSlugIds,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    personalizationUserId: string | undefined;
    excludedOpinionSlugIds: string[];
}): Promise<number> {
    const result = await db
        .select({ remainingCount: count() })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .leftJoin(
            voteTable,
            personalizationUserId === undefined
                ? sql`false`
                : and(
                      eq(voteTable.opinionId, opinionTable.id),
                      eq(voteTable.authorId, personalizationUserId),
                      isNotNull(voteTable.currentContentId),
                  ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.conversationType, "polis"),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNotNull(opinionTable.currentContentId),
                currentOpinionSourceCondition(),
                getUnansweredOpinionFilter({
                    personalizationUserId,
                    excludedOpinionSlugIds,
                }),
            ),
        );

    return result[0]?.remainingCount ?? 0;
}

export async function requirePolisConversation({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<number> {
    const conversation = await fetchConversationLink({
        db,
        conversationSlugId,
    });
    if (conversation === undefined) {
        throw httpErrors.notFound("Conversation not found");
    }
    if (conversation.conversationType !== "polis") {
        throw httpErrors.badRequest(
            "Opinion voting requires a Polis conversation",
        );
    }
    return conversation.conversationId;
}

export async function fetchCommentStatsByConversationSlugId({
    db,
    conversationSlugId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
}): Promise<FetchCommentStatsResponse> {
    const rows = await db
        .select({
            conversationViewSnapshotId: conversationViewSnapshotTable.id,
            opinionCount: conversationViewSnapshotTable.opinionCount,
            voteCount: conversationViewSnapshotTable.voteCount,
            participantCount: conversationViewSnapshotTable.participantCount,
            totalOpinionCount: conversationViewSnapshotTable.totalOpinionCount,
            totalVoteCount: conversationViewSnapshotTable.totalVoteCount,
            totalParticipantCount:
                conversationViewSnapshotTable.totalParticipantCount,
            moderatedOpinionCount:
                conversationViewSnapshotTable.moderatedOpinionCount,
            hiddenOpinionCount:
                conversationViewSnapshotTable.hiddenOpinionCount,
            isClosed: conversationViewSnapshotTable.isClosed,
        })
        .from(conversationViewSnapshotTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationViewSnapshotTable.conversationId,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        )
        .orderBy(
            desc(conversationViewSnapshotTable.createdAt),
            desc(conversationViewSnapshotTable.id),
        )
        .limit(1);

    const stats = rows.at(0);
    if (stats === undefined) {
        throw httpErrors.notFound(
            `Missing comment stats for conversation ${conversationSlugId}`,
        );
    }

    return stats;
}

interface FetchOpinionsByOpinionSlugIdListProps {
    db: PostgresJsDatabase;
    opinionSlugIdList: SlugId[];
    displayContentViewerPreferences: OpinionDisplayContentViewerPreferences;
}

export async function fetchOpinionsByOpinionSlugIdList({
    db,
    opinionSlugIdList,
    displayContentViewerPreferences,
}: FetchOpinionsByOpinionSlugIdListProps): Promise<DisplayedOpinionItem[]> {
    const targets = await fetchOpinionTargetsBySlugIdList({
        db,
        opinionSlugIdList,
        displayContentViewerPreferences,
    });
    return targets.map((target) => target.opinion);
}

export async function fetchOpinionTargetsBySlugIdList({
    db,
    opinionSlugIdList,
    displayContentViewerPreferences,
}: FetchOpinionsByOpinionSlugIdListProps): Promise<GetOpinionBySlugIdListResponse> {
    if (opinionSlugIdList.length === 0) {
        return [];
    }

    const results = await db
        .select({
            opinionId: opinionTable.id,
            conversationId: opinionTable.conversationId,
            conversationSlugId: conversationTable.slugId,
            projectId: conversationTable.projectId,
            languageSettingsSource: conversationTable.languageSettingsSource,
            dynamicTranslationEnabled:
                conversationTable.dynamicTranslationEnabled,
            authorId: opinionTable.authorId,
            conversationSourceLanguageCode:
                conversationContentTable.sourceLanguageCode,
            configuredTargetLanguageCode:
                conversationTranslationTargetLanguageTable.languageCode,
            opinionContentId: opinionContentTable.id,
            contentPublicId: opinionContentTable.publicId,
            commentSlugId: opinionTable.slugId,
            createdAt: opinionTable.createdAt,
            isEdited: opinionContentTable.isEdited,
            updatedAt: opinionTable.updatedAt,
            comment: opinionContentTable.content,
            sourceLanguageCode: opinionContentTable.sourceLanguageCode,
            sourceRawLanguageCode: opinionContentTable.sourceRawLanguageCode,
            sourceLanguageProvider: opinionContentTable.sourceLanguageProvider,
            sourceLanguageConfidence:
                opinionContentTable.sourceLanguageConfidence,
            translatedContent: opinionContentTranslationTable.translatedContent,
            translationSourceLanguageCode:
                opinionContentTranslationTable.sourceLanguageCode,
            translationWorkStatus: contentTranslationWorkTable.status,
            username:
                sql<string>`CASE WHEN ${userTable.isDeleted} = false THEN ${userTable.username} ELSE '' END`.as(
                    "username",
                ),
            isSeed: opinionTable.isSeed,
            moderationAction: opinionModerationTable.moderationAction,
            moderationExplanation: opinionModerationTable.moderationExplanation,
            moderationReason: opinionModerationTable.moderationReason,
            moderationCreatedAt: opinionModerationTable.createdAt,
            moderationUpdatedAt: opinionModerationTable.updatedAt,
        })
        .from(opinionTable)
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .innerJoin(
            conversationContentTable,
            eq(conversationContentTable.id, conversationTable.currentContentId),
        )
        .innerJoin(
            opinionContentTable,
            eq(opinionContentTable.id, opinionTable.currentContentId),
        )
        .leftJoin(
            conversationTranslationTargetLanguageTable,
            and(
                eq(
                    conversationTranslationTargetLanguageTable.conversationId,
                    conversationTable.id,
                ),
                eq(
                    conversationTranslationTargetLanguageTable.languageCode,
                    displayContentViewerPreferences.displayLanguage,
                ),
                isNull(conversationTranslationTargetLanguageTable.deletedAt),
            ),
        )
        .leftJoin(
            opinionContentTranslationTable,
            and(
                eq(
                    opinionContentTranslationTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    opinionContentTranslationTable.displayLanguageCode,
                    displayContentViewerPreferences.displayLanguage,
                ),
            ),
        )
        .leftJoin(
            contentTranslationWorkTable,
            and(
                eq(contentTranslationWorkTable.sourceKind, "opinion"),
                eq(
                    contentTranslationWorkTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    contentTranslationWorkTable.displayLanguageCode,
                    displayContentViewerPreferences.displayLanguage,
                ),
            ),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .orderBy(desc(opinionTable.createdAt))
        .where(
            and(
                inArray(opinionTable.slugId, opinionSlugIdList),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                currentOpinionSourceCondition(),
                or(
                    isNull(opinionModerationTable.id),
                    ne(opinionModerationTable.moderationAction, "hide"),
                ),
            ),
        );

    const targets: GetOpinionBySlugIdListResponse = [];
    const managementBySlugId = await getOpinionManagementCapabilities({
        db,
        opinionSlugIds: results.map((opinion) => opinion.commentSlugId),
        userId: displayContentViewerPreferences.viewerUserId,
    });
    const inheritedPolicyByProjectId = new Map<
        number,
        TranslationTargetLanguagePolicy
    >();
    for (const commentResponse of results) {
        const counts = await fetchOpinionDisplayCounts({
            db,
            conversationId: commentResponse.conversationId,
            opinionId: commentResponse.opinionId,
        });
        const moderationProperties = createCommentModerationPropertyObject(
            commentResponse.moderationAction,
            commentResponse.moderationExplanation,
            commentResponse.moderationReason,
            commentResponse.moderationCreatedAt,
            commentResponse.moderationUpdatedAt,
        );
        let targetLanguagePolicy: TranslationTargetLanguagePolicy;
        if (commentResponse.languageSettingsSource === "project_inherited") {
            let inheritedPolicy = inheritedPolicyByProjectId.get(
                commentResponse.projectId,
            );
            if (inheritedPolicy === undefined) {
                inheritedPolicy = getProjectTranslationTargetLanguagePolicy({
                    languageSettings: await getProjectLanguageSettings({
                        db,
                        projectId: commentResponse.projectId,
                    }),
                });
                inheritedPolicyByProjectId.set(
                    commentResponse.projectId,
                    inheritedPolicy,
                );
            }
            targetLanguagePolicy = inheritedPolicy;
        } else {
            targetLanguagePolicy =
                getConversationOverrideTranslationTargetLanguagePolicy({
                    multilingualSettings: {
                        dynamicTranslationEnabled:
                            commentResponse.dynamicTranslationEnabled,
                        additionalLanguageCodes:
                            commentResponse.configuredTargetLanguageCode ===
                            null
                                ? []
                                : [
                                      commentResponse.configuredTargetLanguageCode,
                                  ],
                    },
                    detectedTargetLanguageCode: sourceLanguageToDisplayLanguage(
                        {
                            sourceLanguageCode:
                                commentResponse.conversationSourceLanguageCode,
                        },
                    ),
                });
        }
        const translationAllowed =
            targetLanguagePolicy.dynamicTranslationEnabled &&
            isConfiguredTranslationTargetLanguage({
                policy: targetLanguagePolicy,
                targetLanguageCode:
                    displayContentViewerPreferences.displayLanguage,
            });

        const opinion: DisplayedOpinionItem = {
            opinion: commentResponse.comment,
            sourceLanguageCode: commentResponse.sourceLanguageCode,
            opinionSlugId: commentResponse.commentSlugId,
            createdAt: commentResponse.createdAt,
            updatedAt: commentResponse.updatedAt,
            numParticipants: counts.numParticipants,
            numDisagrees: counts.numDisagrees,
            numAgrees: counts.numAgrees,
            numPasses: counts.numPasses,
            username: commentResponse.username,
            moderation: moderationProperties,
            isSeed: commentResponse.isSeed,
            isEdited: commentResponse.isEdited,
            management: managementBySlugId.get(commentResponse.commentSlugId),
            displayContent: conversationContentService.toOpinionDisplayContent({
                content: buildLocalizedOpinionContent({
                    source: {
                        opinionContentId: commentResponse.opinionContentId,
                        contentPublicId: commentResponse.contentPublicId,
                        comment: commentResponse.comment,
                        sourceLanguageCode: commentResponse.sourceLanguageCode,
                        sourceRawLanguageCode:
                            commentResponse.sourceRawLanguageCode,
                        sourceLanguageProvider:
                            commentResponse.sourceLanguageProvider,
                        sourceLanguageConfidence:
                            commentResponse.sourceLanguageConfidence,
                    },
                    translation:
                        commentResponse.translatedContent === null
                            ? undefined
                            : {
                                  translatedContent:
                                      commentResponse.translatedContent,
                                  sourceLanguageCode:
                                      commentResponse.translationSourceLanguageCode,
                              },
                    targetLanguageCode:
                        displayContentViewerPreferences.displayLanguage,
                    permitsNewTranslation: true,
                    missingTranslationStatus: toMissingContentTranslationStatus(
                        commentResponse.translationWorkStatus ??
                            "not_requested",
                    ),
                }),
                translationAllowed:
                    translationAllowed &&
                    !isPersonalNonSeedOpinionByViewer({
                        opinionAuthorId: commentResponse.authorId,
                        viewerUserId:
                            displayContentViewerPreferences.viewerUserId,
                        isSeed: commentResponse.isSeed,
                    }),
                displayLanguage:
                    displayContentViewerPreferences.displayLanguage,
                spokenLanguages:
                    displayContentViewerPreferences.spokenLanguages,
            }),
        };
        targets.push({
            opinion,
            conversationSlugId: commentResponse.conversationSlugId,
            isOwn:
                commentResponse.authorId ===
                displayContentViewerPreferences.viewerUserId,
        });
    }

    return targets;
}

const LEGACY_ANALYSIS_OPINION_LIMIT = 3000;
const REPRESENTATIVE_OPINION_LIMIT = 50;
const POLIS_KEY_SET: ReadonlySet<string> = new Set([
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
]);

function isPolisKey(value: string): value is PolisKey {
    return POLIS_KEY_SET.has(value);
}

interface SnapshotGroupMetadata {
    id: number;
    key: PolisKey;
    numUsers: number;
    systemDescriptionId: number | null;
    isUserInCluster: boolean;
}

interface AnalysisOpinionSource {
    opinionId: number;
    opinionContentId: number | null;
    contentPublicId: string | null;
    opinionSlugId: string;
    createdAt: Date;
    updatedAt: Date | null;
    opinion: string | null;
    isEdited: boolean | null;
    sourceLanguageCode: SupportedSpokenLanguageCodes | null;
    sourceRawLanguageCode: string | null;
    sourceLanguageProvider: LanguageDetectionProvider | null;
    sourceLanguageConfidence: number | null;
    translatedContent: string | null;
    translationSourceLanguageCode: SupportedSpokenLanguageCodes | null;
    translationWorkStatus:
        | "pending"
        | "running"
        | "completed"
        | "failed"
        | null;
    authorId: string | null;
    username: string | null;
    authorIsDeleted: boolean | null;
    isSeed: boolean;
    currentContentId: number | null;
    deletedAt: Date | null;
    accountHiddenAt: Date | null;
    accountHiddenContentRetained: boolean;
    moderationAction: OpinionModerationAction | null;
    moderationExplanation: string | null;
    moderationReason: ModerationReason | null;
    moderationCreatedAt: Date | null;
    moderationUpdatedAt: Date | null;
}

interface SnapshotOpinionSource extends AnalysisOpinionSource {
    analysisSnapshotOpinionId: number;
    numAgrees: number;
    numDisagrees: number;
    numPasses: number;
}

interface SnapshotAnalysisOpinionRow extends SnapshotOpinionSource {
    groupAwareConsensusAgree: number | null;
    groupAwareConsensusDisagree: number | null;
    divisiveScore: number | null;
}

interface GroupOpinionStatsRow {
    groupId: number;
    analysisSnapshotOpinionId: number;
    numAgrees: number;
    numDisagrees: number;
    numPasses: number;
}

interface RepresentativeOpinionRow {
    groupId: number;
    analysisSnapshotOpinionId: number;
    opinionId: number;
    representativeProbabilityAgreement: number;
}

interface SelectedAnalysisFrameCandidate {
    conversationId: number;
    viewSnapshotId: number;
    viewCreatedAt: Date;
    participantCount: number;
    snapshotId: number;
    resultId: number;
    candidateId: number;
    groupCount: number;
    aiLabelingEnabled: boolean;
}

interface AnalysisFrameKeySource {
    viewSnapshotId: number;
    snapshotId: number;
    candidateId: number;
}

async function fetchSnapshotGroups({
    db,
    candidateId,
    personalizationUserId,
}: {
    db: PostgresJsDatabase;
    candidateId: number;
    personalizationUserId?: string;
}): Promise<SnapshotGroupMetadata[]> {
    const groupRows = await db
        .select({
            id: opinionGroupTable.id,
            key: opinionGroupTable.key,
            numUsers: opinionGroupTable.numUsers,
            systemDescriptionId: opinionGroupLineageTable.systemDescriptionId,
        })
        .from(opinionGroupTable)
        .leftJoin(
            opinionGroupLineageTable,
            eq(opinionGroupLineageTable.id, opinionGroupTable.lineageId),
        )
        .where(eq(opinionGroupTable.candidateId, candidateId))
        .orderBy(asc(opinionGroupTable.key));

    const currentUserGroupIds = new Set<number>();
    if (personalizationUserId !== undefined) {
        const currentUserGroupRows = await db
            .select({ groupId: opinionGroupUserTable.groupId })
            .from(opinionGroupUserTable)
            .where(
                and(
                    eq(opinionGroupUserTable.candidateId, candidateId),
                    eq(opinionGroupUserTable.userId, personalizationUserId),
                ),
            );
        for (const row of currentUserGroupRows) {
            currentUserGroupIds.add(row.groupId);
        }
    }

    const groups: SnapshotGroupMetadata[] = [];
    for (const row of groupRows) {
        if (!isPolisKey(row.key)) {
            log.warn(
                `[Analysis] Skipping opinion group with unsupported legacy key=${row.key} for candidateId=${String(candidateId)}`,
            );
            continue;
        }

        groups.push({
            id: row.id,
            key: row.key,
            numUsers: row.numUsers,
            systemDescriptionId: row.systemDescriptionId,
            isUserInCluster: currentUserGroupIds.has(row.id),
        });
    }

    return groups;
}

function analysisOpinionSourceFields() {
    return {
        opinionId: opinionTable.id,
        opinionContentId: opinionContentTable.id,
        contentPublicId: opinionContentTable.publicId,
        opinionSlugId: opinionTable.slugId,
        createdAt: opinionTable.createdAt,
        updatedAt: opinionContentTable.createdAt,
        opinion: opinionContentTable.content,
        isEdited: opinionContentTable.isEdited,
        sourceLanguageCode: opinionContentTable.sourceLanguageCode,
        sourceRawLanguageCode: opinionContentTable.sourceRawLanguageCode,
        sourceLanguageProvider: opinionContentTable.sourceLanguageProvider,
        sourceLanguageConfidence: opinionContentTable.sourceLanguageConfidence,
        translatedContent: opinionContentTranslationTable.translatedContent,
        translationSourceLanguageCode:
            opinionContentTranslationTable.sourceLanguageCode,
        translationWorkStatus: contentTranslationWorkTable.status,
        authorId: opinionTable.authorId,
        username: userTable.username,
        authorIsDeleted: userTable.isDeleted,
        isSeed: opinionTable.isSeed,
        currentContentId: opinionTable.currentContentId,
        deletedAt: opinionTable.deletedAt,
        accountHiddenAt: opinionTable.accountHiddenAt,
        accountHiddenContentRetained: opinionTable.accountHiddenContentRetained,
        moderationAction: opinionModerationTable.moderationAction,
        moderationExplanation: opinionModerationTable.moderationExplanation,
        moderationReason: opinionModerationTable.moderationReason,
        moderationCreatedAt: opinionModerationTable.createdAt,
        moderationUpdatedAt: opinionModerationTable.updatedAt,
    };
}

function getSnapshotAnalysisOpinionSelectFields() {
    return {
        ...analysisOpinionSourceFields(),
        analysisSnapshotOpinionId: analysisSnapshotOpinionTable.id,
        numAgrees: analysisSnapshotOpinionTable.numAgrees,
        numDisagrees: analysisSnapshotOpinionTable.numDisagrees,
        numPasses: analysisSnapshotOpinionTable.numPasses,
    };
}

function getAnalysisOpinionCurrentVisibilityFilter({
    frameMode,
}: {
    frameMode: AnalysisFrameKey["mode"];
}): SQL | undefined {
    // Checkpoint membership is frozen by analysis_snapshot_opinion. Live frames
    // additionally enforce current visibility so refresh latency cannot leak a
    // statement that was deleted or moderated after the snapshot was computed.
    return frameMode === "checkpoint"
        ? undefined
        : and(
              isNull(opinionModerationTable.id),
              currentOpinionSourceCondition(),
          );
}

function getAnalysisFrameOpinionListMetricSql(
    kind: AnalysisFrameOpinionListKind,
): SQL<number> {
    switch (kind) {
        case "agreements": {
            return sql<number>`coalesce(${opinionGroupCandidateOpinionMetricsTable.groupAwareConsensusAgree}, 0)`;
        }
        case "disagreements": {
            return sql<number>`coalesce(${opinionGroupCandidateOpinionMetricsTable.groupAwareConsensusDisagree}, 0)`;
        }
        case "divisive": {
            return sql<number>`coalesce(${opinionGroupCandidateOpinionMetricsTable.divisiveness}, 0)`;
        }
    }
}

function getAnalysisFrameOpinionListScoreSql({
    kind,
    conversationParticipantCount,
}: {
    kind: AnalysisFrameOpinionListKind;
    conversationParticipantCount: number;
}): SQL<number> {
    const metricSql = getAnalysisFrameOpinionListMetricSql(kind);
    const totalVotesSql = sql<number>`(${analysisSnapshotOpinionTable.numAgrees} + ${analysisSnapshotOpinionTable.numDisagrees} + ${analysisSnapshotOpinionTable.numPasses})`;
    const participantSmoothing = conversationParticipantCount * 0.1;
    return sql<number>`(${metricSql}) * ((${totalVotesSql})::double precision / greatest((${totalVotesSql})::double precision + ${participantSmoothing}, 1.0))`;
}

interface AnalysisOpinionQueryOptions {
    db: PostgresJsDatabase;
    candidateId: number;
    snapshotId: number;
    frameMode: AnalysisFrameKey["mode"];
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}

function buildAnalysisOpinionQuery({
    db,
    candidateId,
    analysisSnapshotOpinionIds,
    ...scope
}: AnalysisOpinionQueryOptions & {
    analysisSnapshotOpinionIds: number[] | undefined;
}) {
    const metrics = opinionGroupCandidateOpinionMetricsTable;
    return withAnalysisOpinionSources({
        ...scope,
        query: db
            .select({
                ...getSnapshotAnalysisOpinionSelectFields(),
                groupAwareConsensusAgree: metrics.groupAwareConsensusAgree,
                groupAwareConsensusDisagree:
                    metrics.groupAwareConsensusDisagree,
                divisiveScore: metrics.divisiveness,
            })
            .from(analysisSnapshotOpinionTable)
            .innerJoin(
                metrics,
                and(
                    eq(
                        metrics.analysisSnapshotOpinionId,
                        analysisSnapshotOpinionTable.id,
                    ),
                    eq(metrics.candidateId, candidateId),
                    analysisSnapshotOpinionIds === undefined
                        ? undefined
                        : inArray(
                              metrics.analysisSnapshotOpinionId,
                              analysisSnapshotOpinionIds,
                          ),
                ),
            )
            .$dynamic(),
    });
}

function withAnalysisOpinionSources<T extends PgSelect>({
    query,
    snapshotId,
    frameMode,
    displayContentPreferences,
}: Omit<AnalysisOpinionQueryOptions, "db" | "candidateId"> & {
    query: T;
}) {
    return withOpinionContent({
        query: query.innerJoin(
            opinionTable,
            eq(opinionTable.id, analysisSnapshotOpinionTable.opinionId),
        ),
        contentId: analysisSnapshotOpinionTable.opinionContentId,
        displayContentPreferences,
    }).where(
        and(
            eq(analysisSnapshotOpinionTable.analysisSnapshotId, snapshotId),
            getAnalysisOpinionCurrentVisibilityFilter({ frameMode }),
        ),
    );
}

function withOpinionContent<T extends PgSelect>({
    query,
    contentId,
    displayContentPreferences,
}: {
    query: T;
    contentId:
        | typeof analysisSnapshotOpinionTable.opinionContentId
        | typeof opinionTable.currentContentId;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}) {
    return query
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(opinionContentTable, eq(opinionContentTable.id, contentId))
        .leftJoin(
            opinionContentTranslationTable,
            and(
                eq(
                    opinionContentTranslationTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    opinionContentTranslationTable.displayLanguageCode,
                    displayContentPreferences.targetLanguage,
                ),
            ),
        )
        .leftJoin(
            contentTranslationWorkTable,
            and(
                eq(contentTranslationWorkTable.sourceKind, "opinion"),
                eq(
                    contentTranslationWorkTable.opinionContentId,
                    opinionContentTable.id,
                ),
                eq(
                    contentTranslationWorkTable.displayLanguageCode,
                    displayContentPreferences.targetLanguage,
                ),
            ),
        )
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        );
}

function mappingSnapshotOpinion({
    row,
    ...preferences
}: {
    row: SnapshotOpinionSource;
    frameMode: AnalysisFrameKey["mode"];
    viewerUserId: string | undefined;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}) {
    return {
        ...describeOpinionSource({ row, ...preferences }).opinion,
        votes: {
            numAgrees: row.numAgrees,
            numDisagrees: row.numDisagrees,
            numPasses: row.numPasses,
        },
    };
}

// Before the first analysis only current, visible text is available. Even an
// insufficient-data snapshot, however, has a fixed set of statements and votes.
export async function readUnrankedMappingOpinions({
    db,
    source,
    viewerUserId,
    displayContentPreferences,
}: {
    db: PostgresTransaction;
    source:
        | { conversationId: number }
        | {
              snapshotId: number;
              frameMode: AnalysisFrameKey["mode"];
          };
    viewerUserId: string | undefined;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}) {
    const preferences = { displayContentPreferences, viewerUserId };
    if ("conversationId" in source) {
        const rows = await withOpinionContent({
            query: db
                .select(analysisOpinionSourceFields())
                .from(opinionTable)
                .$dynamic(),
            contentId: opinionTable.currentContentId,
            displayContentPreferences,
        })
            .where(
                and(
                    eq(opinionTable.conversationId, source.conversationId),
                    getAnalysisOpinionCurrentVisibilityFilter({
                        frameMode: "live",
                    }),
                ),
            )
            .orderBy(desc(opinionTable.createdAt), desc(opinionTable.id));
        return rows.map(
            (row) =>
                describeOpinionSource({
                    ...preferences,
                    row,
                    frameMode: "live",
                }).opinion,
        );
    }
    const rows = await withAnalysisOpinionSources({
        ...source,
        query: db
            .select(getSnapshotAnalysisOpinionSelectFields())
            .from(analysisSnapshotOpinionTable)
            .$dynamic(),
        displayContentPreferences,
    }).orderBy(desc(opinionTable.createdAt), desc(opinionTable.id));
    return rows.map((row) =>
        mappingSnapshotOpinion({
            ...preferences,
            row,
            frameMode: source.frameMode,
        }),
    );
}

async function fetchAnalysisOpinionRowsByIds({
    analysisSnapshotOpinionIds,
    ...options
}: AnalysisOpinionQueryOptions & {
    analysisSnapshotOpinionIds: number[];
}): Promise<SnapshotAnalysisOpinionRow[]> {
    if (analysisSnapshotOpinionIds.length === 0) {
        return [];
    }

    return await buildAnalysisOpinionQuery({
        ...options,
        analysisSnapshotOpinionIds: [...new Set(analysisSnapshotOpinionIds)],
    });
}

async function fetchAnalysisOpinionRowsForList({
    conversationParticipantCount,
    kind,
    ...options
}: AnalysisOpinionQueryOptions & {
    conversationParticipantCount: number;
    kind: AnalysisFrameOpinionListKind;
}): Promise<SnapshotAnalysisOpinionRow[]> {
    const scoreSql = getAnalysisFrameOpinionListScoreSql({
        kind,
        conversationParticipantCount,
    });

    return await buildAnalysisOpinionQuery({
        ...options,
        analysisSnapshotOpinionIds: undefined,
    })
        .orderBy(
            desc(scoreSql),
            desc(opinionTable.createdAt),
            desc(opinionTable.id),
        )
        .limit(LEGACY_ANALYSIS_OPINION_LIMIT);
}

async function fetchGroupOpinionStatsRows({
    db,
    groups,
    analysisSnapshotOpinionIds,
}: {
    db: PostgresJsDatabase;
    groups: SnapshotGroupMetadata[];
    analysisSnapshotOpinionIds?: number[];
}): Promise<GroupOpinionStatsRow[]> {
    if (groups.length === 0 || analysisSnapshotOpinionIds?.length === 0) {
        return [];
    }

    return await db
        .select({
            groupId: opinionGroupOpinionStatsTable.groupId,
            analysisSnapshotOpinionId:
                opinionGroupOpinionStatsTable.analysisSnapshotOpinionId,
            numAgrees: opinionGroupOpinionStatsTable.numAgrees,
            numDisagrees: opinionGroupOpinionStatsTable.numDisagrees,
            numPasses: opinionGroupOpinionStatsTable.numPasses,
        })
        .from(opinionGroupOpinionStatsTable)
        .innerJoin(
            opinionGroupTable,
            eq(opinionGroupTable.id, opinionGroupOpinionStatsTable.groupId),
        )
        .where(
            and(
                inArray(
                    opinionGroupOpinionStatsTable.groupId,
                    groups.map((group) => group.id),
                ),
                analysisSnapshotOpinionIds &&
                    inArray(
                        opinionGroupOpinionStatsTable.analysisSnapshotOpinionId,
                        [...new Set(analysisSnapshotOpinionIds)],
                    ),
            ),
        )
        .orderBy(asc(opinionGroupTable.key));
}

function getOpinionRedactionReason({
    currentContentId,
    moderationAction,
    authorIsDeleted,
    isSeed,
    deletedAt,
    accountHiddenAt,
    frameMode,
    accountHiddenContentRetained,
}: {
    currentContentId: number | null;
    moderationAction: OpinionModerationAction | null;
    authorIsDeleted: boolean | null;
    isSeed: boolean;
    deletedAt: Date | null;
    accountHiddenAt: Date | null;
    frameMode: AnalysisFrameKey["mode"];
    accountHiddenContentRetained: boolean;
}): AnalysisOpinionRedactionReason | undefined {
    // Account hiding excludes live sources, not permitted text in a retained
    // checkpoint. Explicit content deletion and moderation apply in both modes.
    if (
        deletedAt !== null ||
        currentContentId === null ||
        ((frameMode === "live" || !accountHiddenContentRetained) &&
            (accountHiddenAt !== null ||
                (!isSeed && authorIsDeleted !== false)))
    ) {
        return "statement_deleted";
    }
    if (moderationAction === "hide") {
        return "hidden_by_moderation";
    }
    return undefined;
}

export function buildAnalysisOpinionContent({
    row,
    displayContentPreferences,
    viewerUserId,
    frameMode,
}: {
    row: AnalysisOpinionSource;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
    viewerUserId: string | undefined;
    frameMode: AnalysisFrameKey["mode"];
}): AnalysisOpinionItem["content"] {
    const redactionReason = getOpinionRedactionReason({ ...row, frameMode });
    if (redactionReason !== undefined) {
        return {
            status: "redacted",
            reason: redactionReason,
        };
    }

    if (
        row.opinion === null ||
        row.opinionContentId === null ||
        row.contentPublicId === null
    ) {
        return { status: "redacted", reason: "statement_deleted" };
    }

    const permitsNewTranslation =
        row.accountHiddenAt === null &&
        (row.isSeed || row.authorIsDeleted === false);
    const displayContent = conversationContentService.toOpinionDisplayContent({
        content: buildLocalizedOpinionContent({
            source: {
                opinionContentId: row.opinionContentId,
                contentPublicId: row.contentPublicId,
                comment: row.opinion,
                sourceLanguageCode: row.sourceLanguageCode,
                sourceRawLanguageCode: row.sourceRawLanguageCode,
                sourceLanguageProvider: row.sourceLanguageProvider,
                sourceLanguageConfidence: row.sourceLanguageConfidence,
            },
            translation:
                row.translatedContent === null
                    ? undefined
                    : {
                          translatedContent: row.translatedContent,
                          sourceLanguageCode: row.translationSourceLanguageCode,
                      },
            targetLanguageCode: displayContentPreferences.targetLanguage,
            permitsNewTranslation,
            missingTranslationStatus: toMissingContentTranslationStatus(
                row.translationWorkStatus ?? "not_requested",
            ),
        }),
        translationAllowed:
            displayContentPreferences.translationAllowed &&
            !isPersonalNonSeedOpinionByViewer({
                opinionAuthorId: row.authorId,
                viewerUserId,
                isSeed: row.isSeed,
            }),
        displayLanguage: displayContentPreferences.displayLanguage,
        spokenLanguages: displayContentPreferences.spokenLanguages,
    });
    return {
        status: "visible",
        html: row.opinion,
        sourceLanguageCode: row.sourceLanguageCode,
        moderation: createCommentModerationPropertyObject(
            row.moderationAction,
            row.moderationExplanation,
            row.moderationReason,
            row.moderationCreatedAt,
            row.moderationUpdatedAt,
        ),
        displayContent: permitsNewTranslation
            ? displayContent
            : { ...displayContent, translationControl: null },
    };
}

async function buildAnalysisOpinionsByIdFromRows({
    db,
    candidateId,
    conversationParticipantCount,
    groups,
    opinionRows,
    displayContentPreferences,
    viewerUserId,
    frameMode,
}: {
    db: PostgresJsDatabase;
    candidateId: number;
    conversationParticipantCount: number;
    groups: SnapshotGroupMetadata[];
    opinionRows: SnapshotAnalysisOpinionRow[];
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
    viewerUserId: string | undefined;
    frameMode: AnalysisFrameKey["mode"];
}): Promise<Map<number, AnalysisOpinionItem>> {
    const groupOpinionRows = await fetchGroupOpinionStatsRows({
        db,
        groups,
        analysisSnapshotOpinionIds: opinionRows.map(
            (opinionRow) => opinionRow.analysisSnapshotOpinionId,
        ),
    });

    const groupsById = new Map<number, SnapshotGroupMetadata>();
    for (const group of groups) {
        groupsById.set(group.id, group);
    }

    const authorIds = Array.from(
        new Set(
            opinionRows.flatMap((row) =>
                row.authorId === null || row.authorIsDeleted !== false
                    ? []
                    : [row.authorId],
            ),
        ),
    );
    const authorGroupRows =
        authorIds.length === 0
            ? []
            : await db
                  .select({
                      userId: opinionGroupUserTable.userId,
                      groupId: opinionGroupUserTable.groupId,
                  })
                  .from(opinionGroupUserTable)
                  .where(
                      and(
                          eq(opinionGroupUserTable.candidateId, candidateId),
                          inArray(opinionGroupUserTable.userId, authorIds),
                      ),
                  );

    const groupIdByAuthorId = new Map<string, number>();
    for (const row of authorGroupRows) {
        if (row.userId !== null) groupIdByAuthorId.set(row.userId, row.groupId);
    }

    const authorIdByOpinionId = new Map<number, string | null>();
    const opinionIdByAnalysisSnapshotOpinionId = new Map<number, number>();
    for (const row of opinionRows) {
        authorIdByOpinionId.set(row.opinionId, row.authorId);
        opinionIdByAnalysisSnapshotOpinionId.set(
            row.analysisSnapshotOpinionId,
            row.opinionId,
        );
    }

    const clustersStatsByOpinionId = new Map<number, ClusterStats[]>();
    for (const row of groupOpinionRows) {
        const group = groupsById.get(row.groupId);
        const opinionId = opinionIdByAnalysisSnapshotOpinionId.get(
            row.analysisSnapshotOpinionId,
        );
        if (opinionId === undefined) {
            continue;
        }
        const authorId = authorIdByOpinionId.get(opinionId);
        if (group === undefined || authorId === undefined) {
            continue;
        }

        const clusterStats = clustersStatsByOpinionId.get(opinionId) ?? [];
        clusterStats.push({
            key: group.key,
            isAuthorInCluster:
                authorId !== null &&
                groupIdByAuthorId.get(authorId) === row.groupId,
            numUsers: group.numUsers,
            numAgrees: row.numAgrees,
            numDisagrees: row.numDisagrees,
            numPasses: row.numPasses,
        });
        clustersStatsByOpinionId.set(opinionId, clusterStats);
    }

    return new Map(
        opinionRows.map((row) => [
            row.opinionId,
            buildAnalysisOpinionItem({
                row,
                conversationParticipantCount,
                clustersStats:
                    clustersStatsByOpinionId.get(row.opinionId) ?? [],
                displayContentPreferences,
                viewerUserId,
                frameMode,
            }),
        ]),
    );
}

export function buildAnalysisOpinionItem({
    row,
    conversationParticipantCount,
    clustersStats,
    displayContentPreferences,
    viewerUserId,
    frameMode,
}: {
    row: SnapshotAnalysisOpinionRow;
    conversationParticipantCount: number;
    clustersStats: ClusterStats[];
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
    viewerUserId: string | undefined;
    frameMode: AnalysisFrameKey["mode"];
}): AnalysisOpinionItem {
    const { opinion, attributionVisible } = describeOpinionSource({
        row,
        displayContentPreferences,
        viewerUserId,
        frameMode,
    });
    return {
        ...opinion,
        numParticipants: conversationParticipantCount,
        numDisagrees: row.numDisagrees,
        numAgrees: row.numAgrees,
        numPasses: row.numPasses,
        clustersStats: clustersStats.map(({ isAuthorInCluster, ...stats }) => ({
            ...stats,
            isAuthorInCluster: attributionVisible
                ? isAuthorInCluster
                : undefined,
        })),
        groupAwareConsensusAgree: row.groupAwareConsensusAgree ?? 0,
        groupAwareConsensusDisagree: row.groupAwareConsensusDisagree ?? 0,
        divisiveScore: row.divisiveScore ?? 0,
    };
}

function describeOpinionSource({
    row,
    displayContentPreferences,
    viewerUserId,
    frameMode,
}: Parameters<typeof buildAnalysisOpinionContent>[0]) {
    const content = buildAnalysisOpinionContent({
        row,
        displayContentPreferences,
        viewerUserId,
        frameMode,
    });
    const attributionVisible =
        content.status === "visible" &&
        row.authorIsDeleted === false &&
        row.accountHiddenAt === null;
    const opinion = {
        opinionSlugId: row.opinionSlugId,
        createdAt: attributionVisible ? row.createdAt : undefined,
        updatedAt: attributionVisible
            ? (row.updatedAt ?? undefined)
            : undefined,
        username: attributionVisible ? (row.username ?? undefined) : undefined,
        isSeed: row.isSeed,
        isEdited:
            content.status === "visible"
                ? (row.isEdited ?? undefined)
                : undefined,
        content,
    };
    return { opinion, attributionVisible };
}

async function fetchRepresentativeOpinionRows({
    db,
    groups,
}: {
    db: PostgresJsDatabase;
    groups: SnapshotGroupMetadata[];
}): Promise<RepresentativeOpinionRow[]> {
    if (groups.length === 0) {
        return [];
    }

    const rows = await db
        .select({
            groupId: opinionGroupOpinionStatsTable.groupId,
            analysisSnapshotOpinionId:
                opinionGroupOpinionStatsTable.analysisSnapshotOpinionId,
            opinionId: analysisSnapshotOpinionTable.opinionId,
            representativeProbabilityAgreement:
                opinionGroupOpinionStatsTable.representativeProbabilityAgreement,
        })
        .from(opinionGroupOpinionStatsTable)
        .innerJoin(
            analysisSnapshotOpinionTable,
            eq(
                analysisSnapshotOpinionTable.id,
                opinionGroupOpinionStatsTable.analysisSnapshotOpinionId,
            ),
        )
        .innerJoin(
            opinionGroupTable,
            eq(opinionGroupTable.id, opinionGroupOpinionStatsTable.groupId),
        )
        .where(
            and(
                inArray(
                    opinionGroupOpinionStatsTable.groupId,
                    groups.map((group) => group.id),
                ),
                isNotNull(
                    opinionGroupOpinionStatsTable.representativeAgreementType,
                ),
                isNotNull(
                    opinionGroupOpinionStatsTable.representativeProbabilityAgreement,
                ),
            ),
        )
        .orderBy(
            asc(opinionGroupTable.key),
            desc(
                opinionGroupOpinionStatsTable.representativeProbabilityAgreement,
            ),
        );

    const representativeRows: RepresentativeOpinionRow[] = [];
    for (const row of rows) {
        if (row.representativeProbabilityAgreement === null) {
            continue;
        }
        representativeRows.push({
            groupId: row.groupId,
            analysisSnapshotOpinionId: row.analysisSnapshotOpinionId,
            opinionId: row.opinionId,
            representativeProbabilityAgreement:
                row.representativeProbabilityAgreement,
        });
    }

    return representativeRows;
}

function buildRepresentativeOpinionIdsByGroupKey({
    groups,
    representativeRows,
    opinionsById,
}: {
    groups: SnapshotGroupMetadata[];
    representativeRows: RepresentativeOpinionRow[];
    opinionsById: ReadonlyMap<number, unknown>;
}): Map<PolisKey, number[]> {
    const groupsById = new Map<number, SnapshotGroupMetadata>();
    for (const group of groups) {
        groupsById.set(group.id, group);
    }

    const representativeRowsByGroupKey = new Map<
        PolisKey,
        { opinionId: number; probabilityAgreement: number }[]
    >();
    for (const row of representativeRows) {
        const group = groupsById.get(row.groupId);
        if (group === undefined || !opinionsById.has(row.opinionId)) {
            continue;
        }

        const representativeRows =
            representativeRowsByGroupKey.get(group.key) ?? [];
        representativeRows.push({
            opinionId: row.opinionId,
            probabilityAgreement: row.representativeProbabilityAgreement,
        });
        representativeRowsByGroupKey.set(group.key, representativeRows);
    }

    const representativeOpinionIdsByGroupKey = new Map<PolisKey, number[]>();
    for (const [groupKey, representativeRows] of representativeRowsByGroupKey) {
        representativeOpinionIdsByGroupKey.set(
            groupKey,
            representativeRows
                .sort((a, b) => b.probabilityAgreement - a.probabilityAgreement)
                .slice(0, REPRESENTATIVE_OPINION_LIMIT)
                .map((row) => row.opinionId),
        );
    }

    return representativeOpinionIdsByGroupKey;
}

type FrameReference =
    | AnalysisFrameKey
    | ReturnType<typeof parseMappingDescriptionCursor>;

async function fetchSelectedFrameCandidateByKey({
    db,
    conversationSlugId,
    frameKey,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: FrameReference;
}): Promise<SelectedAnalysisFrameCandidate | undefined> {
    const view = conversationViewSnapshotTable;
    const frameMode = frameKey.mode;
    const generation = polisAnalysisCloseGenerationTable;
    const close = polisAnalysisCloseTable;
    const reason = conversationViewSnapshotCheckpointReasonTable;
    const publishedReplacement = db
        .select({ dataGeneration: generation.dataGeneration })
        .from(generation)
        .where(
            and(
                eq(generation.conversationId, view.conversationId),
                eq(generation.dataGeneration, view.closeReplacementGeneration),
                isNotNull(generation.publishedAt),
                frameMode === "checkpoint"
                    ? and(
                          exists(
                              db
                                  .select({ id: close.closeId })
                                  .from(close)
                                  .innerJoin(
                                      reason,
                                      and(
                                          eq(
                                              reason.conversationViewSnapshotId,
                                              close.originalViewSnapshotId,
                                          ),
                                          eq(
                                              reason.reason,
                                              "conversation_closed",
                                          ),
                                      ),
                                  )
                                  .where(
                                      and(
                                          eq(close.closeId, generation.closeId),
                                          eq(
                                              close.opinionGroupSpecId,
                                              view.opinionGroupSpecId,
                                          ),
                                      ),
                                  ),
                          ),
                      )
                    : undefined,
            ),
        );

    const rows = await db
        .select({
            conversationId: conversationTable.id,
            viewSnapshotId: conversationViewSnapshotTable.id,
            viewCreatedAt: view.createdAt,
            participantCount: conversationViewSnapshotTable.participantCount,
            snapshotId: conversationViewSnapshotTable.analysisSnapshotId,
            resultId: analysisSnapshotResultTable.id,
            candidateId: opinionGroupCandidateTable.id,
            groupCount: opinionGroupVariantTable.groupCount,
            aiLabelingEnabled: polisConversationConfigTable.aiLabelingEnabled,
        })
        .from(conversationTable)
        .innerJoin(
            polisConversationConfigTable,
            eq(
                polisConversationConfigTable.id,
                conversationTable.polisConfigId,
            ),
        )
        .innerJoin(
            conversationViewSnapshotTable,
            and(
                eq(
                    conversationViewSnapshotTable.conversationId,
                    conversationTable.id,
                ),
                "cursor" in frameKey
                    ? eq(view.createdAt, frameKey.createdAt)
                    : and(
                          eq(view.id, frameKey.conversationViewSnapshotId),
                          eq(
                              view.analysisSnapshotId,
                              frameKey.analysisSnapshotId,
                          ),
                      ),
            ),
        )
        .innerJoin(
            analysisSnapshotResultTable,
            and(
                eq(
                    analysisSnapshotResultTable.analysisSnapshotId,
                    conversationViewSnapshotTable.analysisSnapshotId,
                ),
                eq(
                    analysisSnapshotResultTable.opinionGroupSpecId,
                    conversationViewSnapshotTable.opinionGroupSpecId,
                ),
            ),
        )
        .innerJoin(
            opinionGroupCandidateTable,
            and(
                eq(
                    opinionGroupCandidateTable.snapshotResultId,
                    analysisSnapshotResultTable.id,
                ),
                "cursor" in frameKey
                    ? undefined
                    : eq(opinionGroupCandidateTable.id, frameKey.candidateId),
            ),
        )
        .innerJoin(
            opinionGroupVariantTable,
            eq(
                opinionGroupVariantTable.id,
                opinionGroupCandidateTable.opinionGroupVariantId,
            ),
        )
        .innerJoin(
            opinionGroupCandidateAssessmentTable,
            eq(
                opinionGroupCandidateAssessmentTable.candidateId,
                opinionGroupCandidateTable.id,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationTable.deletedAt),
                // An exact key remains valid after another result is selected
                // or the conversation reopens. Staged views are never public.
                or(
                    and(
                        isNull(view.closeReplacementGeneration),
                        isNotNull(view.activatedAt),
                        frameMode === "checkpoint"
                            ? exists(
                                  db
                                      .select({ id: reason.id })
                                      .from(reason)
                                      .where(
                                          and(
                                              eq(
                                                  reason.conversationViewSnapshotId,
                                                  view.id,
                                              ),
                                              eq(
                                                  reason.conversationId,
                                                  view.conversationId,
                                              ),
                                          ),
                                      ),
                              )
                            : undefined,
                    ),
                    exists(publishedReplacement),
                ),
                isNotNull(conversationViewSnapshotTable.analysisSnapshotId),
                eq(analysisSnapshotResultTable.outcome, "success"),
                eq(opinionGroupCandidateTable.outcome, "success"),
                isNull(opinionGroupCandidateAssessmentTable.hiddenReason),
                isNotNull(opinionGroupCandidateAssessmentTable.selectionScore),
            ),
        );

    for (const row of rows) {
        if (row.snapshotId === null) continue;
        const candidate = { ...row, snapshotId: row.snapshotId };
        if (
            "cursor" in frameKey &&
            mappingDescriptionCursor({
                conversationSlugId,
                frameKey: createAnalysisFrameKey({
                    candidate,
                    mode: frameMode,
                }),
                createdAt: candidate.viewCreatedAt,
            }) !== frameKey.cursor
        )
            continue;
        return candidate;
    }
    return undefined;
}

function createAnalysisFrameKey({
    candidate,
    mode,
}: {
    candidate: AnalysisFrameKeySource;
    mode: AnalysisFrameKey["mode"];
}): AnalysisFrameKey {
    return {
        mode,
        conversationViewSnapshotId: candidate.viewSnapshotId,
        analysisSnapshotId: candidate.snapshotId,
        candidateId: candidate.candidateId,
    };
}

function createAnalysisFrameCounters(
    snapshot: NonNullable<AnalysisFrameManifest["conversationViewSnapshot"]>,
): NonNullable<AnalysisFrameManifest["counters"]> {
    return {
        opinionCount: snapshot.opinionCount,
        voteCount: snapshot.voteCount,
        participantCount: snapshot.participantCount,
        totalOpinionCount: snapshot.totalOpinionCount,
        totalVoteCount: snapshot.totalVoteCount,
        totalParticipantCount: snapshot.totalParticipantCount,
        moderatedOpinionCount: snapshot.moderatedOpinionCount,
        hiddenOpinionCount: snapshot.hiddenOpinionCount,
        isClosed: snapshot.isClosed,
    };
}

function createAnalysisFrameManifest({
    selection,
    frameMode,
}: {
    selection: Awaited<ReturnType<typeof getOpinionGroupAnalysisSelection>>;
    frameMode: AnalysisFrameKey["mode"];
}) {
    const frameKey =
        selection.candidate === undefined
            ? undefined
            : createAnalysisFrameKey({
                  candidate: selection.candidate,
                  mode: frameMode,
              });
    const counters =
        selection.conversationViewSnapshot === undefined
            ? undefined
            : createAnalysisFrameCounters(selection.conversationViewSnapshot);

    return {
        frameKey,
        closedAnalysisSelection: selection.closedAnalysisSelection,
        conversationViewSnapshot: selection.conversationViewSnapshot,
        counters,
        emptyReason: selection.emptyReason,
        analysisViewResolution: selection.viewState,
        aiLabelsExpected: selection.candidate?.aiLabelingEnabled === true,
    };
}

export async function readAnalysisFrameManifest({
    db,
    conversationSlugId,
    displayLanguage = "en",
    analysisView,
    checkpointViewSnapshotId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    displayLanguage?: string;
    analysisView?: AnalysisView;
    checkpointViewSnapshotId?: number;
}) {
    // A close may legitimately select an older published frame. Read its
    // current pointer once on the primary, never compare frame IDs for freshness.
    const primaryDb = getPrimaryDatabase(db);
    const selection = await getOpinionGroupAnalysisSelection({
        db: primaryDb,
        conversationSlugId,
        displayLanguage,
        analysisView,
        checkpointViewSnapshotId,
    });
    return {
        manifest: createAnalysisFrameManifest({
            selection,
            frameMode:
                checkpointViewSnapshotId === undefined ? "live" : "checkpoint",
        }),
        surveySource: selection.surveySource,
    };
}

// Only Vue uses the legacy access flag.
export async function fetchAnalysisFrameManifestByConversationSlugId(
    request: Parameters<typeof readAnalysisFrameManifest>[0] & {
        personalizationUserId?: string;
    },
): Promise<AnalysisFrameManifest> {
    const { manifest } = await readAnalysisFrameManifest(request);
    return {
        ...manifest,
        hasVotedOnAllAvailableOpinions:
            request.checkpointViewSnapshotId === undefined &&
            request.personalizationUserId !== undefined &&
            manifest.conversationViewSnapshot?.isClosed !== true
                ? !(await hasUnansweredOpinions({
                      db: getPrimaryDatabase(request.db),
                      conversationSlugId: request.conversationSlugId,
                      personalizationUserId: request.personalizationUserId,
                  }))
                : undefined,
        analysisViewResolution: {
            ...manifest.analysisViewResolution,
            variantsEnabled: true,
        },
    };
}

function buildSnapshotAnalysisFrameGroups({
    groups,
    opinionsById,
    representativeOpinionIdsByGroupKey,
}: {
    groups: SnapshotGroupMetadata[];
    opinionsById: Map<number, AnalysisOpinionItem>;
    representativeOpinionIdsByGroupKey: Map<PolisKey, number[]>;
}): AnalysisFrameGroups["clusters"] {
    const clusters: AnalysisFrameGroups["clusters"] = {};

    for (const group of groups) {
        const representative: AnalysisOpinionItem[] = [];
        for (const opinionId of representativeOpinionIdsByGroupKey.get(
            group.key,
        ) ?? []) {
            const opinion = opinionsById.get(opinionId);
            if (opinion !== undefined) {
                representative.push(opinion);
            }
        }

        clusters[group.key] = {
            key: group.key,
            numUsers: group.numUsers,
            isUserInCluster: group.isUserInCluster,
            representative,
        };
    }

    return clusters;
}

export async function fetchAnalysisFrameGroupsByFrameKey({
    db,
    conversationSlugId,
    frameKey,
    personalizationUserId,
    resolveDisplayContentPreferences,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    personalizationUserId?: string;
    resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences;
}): Promise<AnalysisFrameGroups> {
    // Frozen frame keys do not freeze opinion visibility or viewer eligibility.
    const primary = getPrimaryDatabase(db);
    const groups = await fetchAnalysisFrameGroupsByFrameKeyFromDb({
        db: primary,
        conversationSlugId,
        frameKey,
        personalizationUserId,
        displayContentPreferences: await resolveDisplayContentPreferences({
            db: primary,
        }),
    });
    if (groups !== undefined) {
        return groups;
    }

    throw httpErrors.notFound("Analysis frame groups are not available.");
}

async function fetchAnalysisFrameGroupsByFrameKeyFromDb({
    db,
    conversationSlugId,
    frameKey,
    personalizationUserId,
    displayContentPreferences,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    personalizationUserId?: string;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}): Promise<AnalysisFrameGroups | undefined> {
    const selectedCandidate = await fetchSelectedFrameCandidateByKey({
        db,
        conversationSlugId,
        frameKey,
    });
    if (selectedCandidate === undefined) {
        return undefined;
    }

    const groups = await fetchSnapshotGroups({
        db,
        candidateId: selectedCandidate.candidateId,
        personalizationUserId,
    });
    const representativeRows = await fetchRepresentativeOpinionRows({
        db,
        groups,
    });
    const opinionRows = await fetchAnalysisOpinionRowsByIds({
        db,
        candidateId: selectedCandidate.candidateId,
        snapshotId: selectedCandidate.snapshotId,
        analysisSnapshotOpinionIds: representativeRows.map(
            (row) => row.analysisSnapshotOpinionId,
        ),
        frameMode: frameKey.mode,
        displayContentPreferences,
    });
    const opinionsById = await buildAnalysisOpinionsByIdFromRows({
        db,
        candidateId: selectedCandidate.candidateId,
        conversationParticipantCount: selectedCandidate.participantCount,
        groups,
        opinionRows,
        displayContentPreferences,
        viewerUserId: personalizationUserId,
        frameMode: frameKey.mode,
    });
    const representativeOpinionIdsByGroupKey =
        buildRepresentativeOpinionIdsByGroupKey({
            groups,
            representativeRows,
            opinionsById,
        });

    return {
        frameKey,
        clusters: buildSnapshotAnalysisFrameGroups({
            groups,
            opinionsById,
            representativeOpinionIdsByGroupKey,
        }),
    };
}

function getUniqueDescriptionIds(
    groups: SnapshotGroupMetadata[],
): number[] | undefined {
    const descriptionIds: number[] = [];
    for (const group of groups) {
        if (group.systemDescriptionId === null) {
            return undefined;
        }
        descriptionIds.push(group.systemDescriptionId);
    }

    return Array.from(new Set(descriptionIds));
}

function buildCompleteGroupLabels({
    groups,
    descriptionById,
}: {
    groups: SnapshotGroupMetadata[];
    descriptionById: Map<number, { label: string; summary: string }>;
}): AnalysisFrameGroupLabels["labels"] | undefined {
    const labels: AnalysisFrameGroupLabels["labels"] = {};

    for (const group of groups) {
        if (group.systemDescriptionId === null) {
            return undefined;
        }

        const description = descriptionById.get(group.systemDescriptionId);
        if (description === undefined) {
            return undefined;
        }

        labels[group.key] = {
            key: group.key,
            aiLabel: description.label,
            aiSummary: description.summary,
        };
    }

    return labels;
}

async function fetchEnglishGroupLabels({
    db,
    groups,
}: {
    db: PostgresJsDatabase;
    groups: SnapshotGroupMetadata[];
}): Promise<AnalysisFrameGroupLabels["labels"] | undefined> {
    const descriptionIds = getUniqueDescriptionIds(groups);
    if (descriptionIds === undefined || descriptionIds.length === 0) {
        return undefined;
    }

    const descriptionRows = await db
        .select({
            id: opinionGroupDescriptionTable.id,
            label: opinionGroupDescriptionTable.label,
            summary: opinionGroupDescriptionTable.summary,
        })
        .from(opinionGroupDescriptionTable)
        .where(
            and(
                inArray(opinionGroupDescriptionTable.id, descriptionIds),
                eq(opinionGroupDescriptionTable.locale, "en"),
            ),
        );
    return buildCompleteGroupLabels({
        groups,
        descriptionById: new Map(
            descriptionRows.map((row) => [
                row.id,
                { label: row.label, summary: row.summary },
            ]),
        ),
    });
}

async function fetchTranslatedGroupLabels({
    db,
    groups,
    requestedLocale,
}: {
    db: PostgresJsDatabase;
    groups: SnapshotGroupMetadata[];
    requestedLocale: SupportedDisplayLanguageCodes;
}): Promise<AnalysisFrameGroupLabels["labels"] | undefined> {
    const descriptionIds = getUniqueDescriptionIds(groups);
    if (descriptionIds === undefined || descriptionIds.length === 0) {
        return undefined;
    }

    const translationRows = await db
        .select({
            descriptionId:
                opinionGroupDescriptionTranslationTable.descriptionId,
            label: opinionGroupDescriptionTranslationTable.label,
            summary: opinionGroupDescriptionTranslationTable.summary,
        })
        .from(opinionGroupDescriptionTranslationTable)
        .where(
            and(
                inArray(
                    opinionGroupDescriptionTranslationTable.descriptionId,
                    descriptionIds,
                ),
                eq(
                    opinionGroupDescriptionTranslationTable.locale,
                    requestedLocale,
                ),
            ),
        );
    return buildCompleteGroupLabels({
        groups,
        descriptionById: new Map(
            translationRows.map((row) => [
                row.descriptionId,
                { label: row.label, summary: row.summary },
            ]),
        ),
    });
}

async function fetchFrameLabels({
    db,
    groups,
    frameKey,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    groups: SnapshotGroupMetadata[];
    frameKey: AnalysisFrameKey;
    displayLanguage: string;
}): Promise<{
    groupLabels: AnalysisFrameGroupLabels;
    needsDescriptionRequest: boolean;
}> {
    const requestedLocale = getSupportedDisplayLanguage(displayLanguage);
    if (groups.length === 0) {
        return {
            groupLabels: {
                frameKey,
                groupDescriptionDisplay: { displayedLocale: null },
                labels: {},
            },
            needsDescriptionRequest: false,
        };
    }

    const requestedLabels =
        requestedLocale === "en"
            ? await fetchEnglishGroupLabels({ db, groups })
            : await fetchTranslatedGroupLabels({
                  db,
                  groups,
                  requestedLocale,
              });
    if (requestedLabels !== undefined) {
        return {
            groupLabels: {
                frameKey,
                groupDescriptionDisplay: { displayedLocale: requestedLocale },
                labels: requestedLabels,
            },
            needsDescriptionRequest: false,
        };
    }

    const englishLabels =
        requestedLocale === "en"
            ? undefined
            : await fetchEnglishGroupLabels({ db, groups });
    if (englishLabels !== undefined) {
        return {
            groupLabels: {
                frameKey,
                groupDescriptionDisplay: { displayedLocale: "en" },
                labels: englishLabels,
            },
            needsDescriptionRequest: true,
        };
    }

    return {
        groupLabels: {
            frameKey,
            groupDescriptionDisplay: { displayedLocale: null },
            labels: {},
        },
        needsDescriptionRequest: true,
    };
}

export async function readAnalysisFrameDescriptions({
    db,
    conversationSlugId,
    frameKey: reference,
    displayLanguage = "en",
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: FrameReference;
    displayLanguage?: string;
}) {
    const primary = getPrimaryDatabase(db);
    const selectedCandidate = await fetchSelectedFrameCandidateByKey({
        db: primary,
        conversationSlugId,
        frameKey: reference,
    });
    if (selectedCandidate === undefined) {
        throw httpErrors.notFound(
            "Analysis frame group labels are not available.",
        );
    }
    return await describeFrame({
        db: primary,
        candidate: selectedCandidate,
        reference,
        displayLanguage,
    });
}

async function describeFrame({
    db,
    candidate,
    groups: loadedGroups,
    reference,
    displayLanguage,
}: {
    db: PostgresJsDatabase;
    candidate: SelectedAnalysisFrameCandidate;
    groups?: SnapshotGroupMetadata[];
    reference: FrameReference;
    displayLanguage: string;
}) {
    const frameKey = createAnalysisFrameKey({
        candidate,
        mode: reference.mode,
    });
    const groups = candidate.aiLabelingEnabled
        ? (loadedGroups ??
          (await fetchSnapshotGroups({
              db,
              candidateId: candidate.candidateId,
          })))
        : [];
    const result = await fetchFrameLabels({
        db,
        groups,
        frameKey,
        displayLanguage,
    });
    // A held-frame refresh only reads existing output, never creates demand.
    if (!("cursor" in reference) && result.needsDescriptionRequest) {
        // Workers materialize both English and translated work from durable
        // demand. Readers never compete for worker-owned execution records.
        await db
            .insert(opinionGroupCandidateDescriptionLocaleRequestTable)
            .values({
                candidateId: frameKey.candidateId,
                locale: getSupportedDisplayLanguage(displayLanguage),
            })
            .onConflictDoNothing();
    }
    return {
        groupLabels: result.groupLabels,
        viewCreatedAt: candidate.viewCreatedAt,
    };
}

export async function fetchAnalysisFrameGroupLabelsByFrameKey(input: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    displayLanguage?: string;
}): Promise<AnalysisFrameGroupLabels> {
    return (await readAnalysisFrameDescriptions(input)).groupLabels;
}

async function fetchAnalysisFrameOpinionListByFrameKeyFromDb({
    db,
    conversationSlugId,
    frameKey,
    personalizationUserId,
    kind,
    displayContentPreferences,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    personalizationUserId?: string;
    kind: AnalysisFrameOpinionListKind;
    displayContentPreferences: AnalysisOpinionDisplayContentPreferences;
}): Promise<AnalysisFrameOpinionList | undefined> {
    const selectedCandidate = await fetchSelectedFrameCandidateByKey({
        db,
        conversationSlugId,
        frameKey,
    });
    if (selectedCandidate === undefined) {
        return undefined;
    }

    const groups = await fetchSnapshotGroups({
        db,
        candidateId: selectedCandidate.candidateId,
    });
    const opinionRows = await fetchAnalysisOpinionRowsForList({
        db,
        candidateId: selectedCandidate.candidateId,
        snapshotId: selectedCandidate.snapshotId,
        conversationParticipantCount: selectedCandidate.participantCount,
        frameMode: frameKey.mode,
        kind,
        displayContentPreferences,
    });
    const opinionsById = await buildAnalysisOpinionsByIdFromRows({
        db,
        candidateId: selectedCandidate.candidateId,
        conversationParticipantCount: selectedCandidate.participantCount,
        groups,
        opinionRows,
        displayContentPreferences,
        viewerUserId: personalizationUserId,
        frameMode: frameKey.mode,
    });
    const items: AnalysisOpinionItem[] = [];
    for (const row of opinionRows) {
        const opinion = opinionsById.get(row.opinionId);
        if (opinion !== undefined) {
            items.push(opinion);
        }
    }

    return {
        frameKey,
        kind,
        items,
    };
}

export async function fetchAnalysisFrameOpinionListByFrameKey({
    db,
    conversationSlugId,
    frameKey,
    personalizationUserId,
    kind,
    resolveDisplayContentPreferences,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    frameKey: AnalysisFrameKey;
    personalizationUserId?: string;
    kind: AnalysisFrameOpinionListKind;
    resolveDisplayContentPreferences: ResolveOpinionDisplayContentPreferences;
}): Promise<AnalysisFrameOpinionList> {
    const primary = getPrimaryDatabase(db);
    const opinionList = await fetchAnalysisFrameOpinionListByFrameKeyFromDb({
        db: primary,
        conversationSlugId,
        frameKey,
        personalizationUserId,
        kind,
        displayContentPreferences: await resolveDisplayContentPreferences({
            db: primary,
        }),
    });
    if (opinionList !== undefined) {
        return opinionList;
    }

    throw httpErrors.notFound("Analysis frame opinion list is not available.");
}

/** All personalized sections of one cold frame share its authorization, groups
 * and per-opinion projections. Locale demand stays independently refreshable. */
type FrameContentRequest = Omit<
    Parameters<typeof fetchAnalysisFrameOpinionListByFrameKey>[0],
    "kind"
>;

export async function fetchAnalysisFrameContentByFrameKey(
    request: FrameContentRequest,
): Promise<AnalysisFrameContent> {
    return await getPrimaryDatabase(request.db).transaction(
        async (tx) => await readFrameContent({ ...request, db: tx }),
        { isolationLevel: "repeatable read" },
    );
}

// The grouped report reads the snapshot once, including statements that never
// entered the vote matrix. All rankings and representatives refer to this same
// catalogue by slug. Only the legacy frame endpoint needs three bounded lists.
export async function readMappingFrame(
    request: FrameContentRequest & {
        db: PostgresTransaction;
        displayLanguage: string;
    },
) {
    const { candidate, groups, displayContentPreferences } =
        await resolveFrameContent(request);
    const { db, frameKey } = request;
    const descriptions = await describeFrame({
        db,
        candidate,
        groups,
        reference: frameKey,
        displayLanguage: request.displayLanguage,
    });
    const metrics = opinionGroupCandidateOpinionMetricsTable;
    const score = (kind: AnalysisFrameOpinionListKind) =>
        getAnalysisFrameOpinionListScoreSql({
            kind,
            conversationParticipantCount: candidate.participantCount,
        }).mapWith(Number);
    const rows = await withAnalysisOpinionSources({
        snapshotId: candidate.snapshotId,
        frameMode: frameKey.mode,
        displayContentPreferences,
        query: db
            .select({
                ...getSnapshotAnalysisOpinionSelectFields(),
                metricId: metrics.analysisSnapshotOpinionId,
                agree: metrics.groupAwareConsensusAgree,
                disagree: metrics.groupAwareConsensusDisagree,
                divisiveness: metrics.divisiveness,
                approved: score("agreements"),
                rejected: score("disagreements"),
                divisive: score("divisive"),
            })
            .from(analysisSnapshotOpinionTable)
            .leftJoin(
                metrics,
                and(
                    eq(
                        metrics.analysisSnapshotOpinionId,
                        analysisSnapshotOpinionTable.id,
                    ),
                    eq(metrics.candidateId, candidate.candidateId),
                ),
            )
            .$dynamic(),
    }).orderBy(desc(opinionTable.createdAt), desc(opinionTable.id));

    // Query by the small set of group IDs, never a parameter per statement.
    const groupKeys = new Map(groups.map((group) => [group.id, group.key]));
    const votesById = new Map<
        number,
        Pick<ClusterStats, "key" | "numAgrees" | "numDisagrees" | "numPasses">[]
    >();
    for (const {
        groupId,
        analysisSnapshotOpinionId,
        ...votes
    } of await fetchGroupOpinionStatsRows({ db, groups })) {
        const key = groupKeys.get(groupId);
        if (key === undefined) continue;
        const groupVotes = votesById.get(analysisSnapshotOpinionId) ?? [];
        groupVotes.push({ key, ...votes });
        votesById.set(analysisSnapshotOpinionId, groupVotes);
    }
    const opinions = rows.map((row) => ({
        ...mappingSnapshotOpinion({
            row,
            viewerUserId: request.personalizationUserId,
            displayContentPreferences,
            frameMode: frameKey.mode,
        }),
        groupVotes: votesById.get(row.analysisSnapshotOpinionId),
    }));
    const opinionsById = new Map(
        rows.map((row) => [row.opinionId, row.opinionSlugId]),
    );
    const representatives = buildRepresentativeOpinionIdsByGroupKey({
        groups,
        opinionsById,
        representativeRows: await fetchRepresentativeOpinionRows({
            db,
            groups,
        }),
    });
    const clusters = Object.fromEntries(
        groups.map(({ key, numUsers, isUserInCluster }) => [
            key,
            {
                key,
                numUsers,
                isUserInCluster,
                representativeOpinionIds: (
                    representatives.get(key) ?? []
                ).flatMap((id) => opinionsById.get(id) ?? []),
            },
        ]),
    );
    return {
        descriptions,
        opinions,
        groups: clusters,
        outcomes: mappingOutcomes(rows),
    };
}

async function resolveFrameContent({
    db: tx,
    conversationSlugId,
    frameKey,
    personalizationUserId,
    resolveDisplayContentPreferences,
}: FrameContentRequest & { db: PostgresTransaction }) {
    const candidate = await fetchSelectedFrameCandidateByKey({
        db: tx,
        conversationSlugId,
        frameKey,
    });
    if (candidate === undefined)
        throw httpErrors.notFound("Analysis frame not available");
    const displayContentPreferences = await resolveDisplayContentPreferences({
        db: tx,
    });
    const groups = await fetchSnapshotGroups({
        db: tx,
        candidateId: candidate.candidateId,
        personalizationUserId,
    });
    return { candidate, groups, displayContentPreferences };
}

async function readFrameContent(
    request: FrameContentRequest & { db: PostgresTransaction },
) {
    const { db: tx, frameKey, personalizationUserId } = request;
    const { candidate, groups, displayContentPreferences } =
        await resolveFrameContent(request);
    const common = {
        db: tx,
        candidateId: candidate.candidateId,
        snapshotId: candidate.snapshotId,
        conversationParticipantCount: candidate.participantCount,
        frameMode: frameKey.mode,
        displayContentPreferences,
    };
    const representativeRows = await fetchRepresentativeOpinionRows({
        db: tx,
        groups,
    });
    const representatives = await fetchAnalysisOpinionRowsByIds({
        ...common,
        analysisSnapshotOpinionIds: representativeRows.map(
            (r) => r.analysisSnapshotOpinionId,
        ),
    });
    const readList = (kind: AnalysisFrameOpinionListKind) =>
        fetchAnalysisOpinionRowsForList({ ...common, kind });
    const agreements = await readList("agreements");
    const disagreements = await readList("disagreements");
    const divisive = await readList("divisive");
    const unique = new Map(
        [...representatives, ...agreements, ...disagreements, ...divisive].map(
            (row) => [row.opinionId, row],
        ),
    );
    const opinionsById = await buildAnalysisOpinionsByIdFromRows({
        ...common,
        groups,
        opinionRows: [...unique.values()],
        viewerUserId: personalizationUserId,
    });
    const representativeOpinionIdsByGroupKey =
        buildRepresentativeOpinionIdsByGroupKey({
            groups,
            representativeRows,
            opinionsById,
        });
    const items = (rows: SnapshotAnalysisOpinionRow[]) =>
        rows.flatMap((row) => {
            const item = opinionsById.get(row.opinionId);
            return item === undefined ? [] : [item];
        });
    const content: AnalysisFrameContent = {
        groups: {
            frameKey,
            clusters: buildSnapshotAnalysisFrameGroups({
                groups,
                opinionsById,
                representativeOpinionIdsByGroupKey,
            }),
        },
        agreements: {
            frameKey,
            kind: "agreements",
            items: items(agreements),
        },
        disagreements: {
            frameKey,
            kind: "disagreements",
            items: items(disagreements),
        },
        divisive: {
            frameKey,
            kind: "divisive",
            items: items(divisive),
        },
    };
    return content;
}

export async function hasUnansweredOpinions({
    db,
    conversationSlugId,
    personalizationUserId,
}: {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    personalizationUserId: string;
}): Promise<boolean> {
    const unvotedOpinions = await db
        .select({ opinionId: opinionTable.id })
        .from(opinionTable)
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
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
        .leftJoin(
            voteTable,
            and(
                eq(voteTable.opinionId, opinionTable.id),
                eq(voteTable.authorId, personalizationUserId),
                isNotNull(voteTable.currentContentId),
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, conversationSlugId),
                eq(conversationTable.isClosed, false),
                isNotNull(opinionTable.currentContentId),
                getUnansweredOpinionFilter({
                    personalizationUserId,
                    excludedOpinionSlugIds: [],
                }),
                currentOpinionSourceCondition(),
            ),
        )
        .limit(1);

    return unvotedOpinions.length > 0;
}

async function getPostIdFromPostSlugId(
    db: PostgresJsDatabase,
    postSlugId: string,
): Promise<number> {
    const postTableResponse = await db
        .select({
            id: conversationTable.id,
        })
        .from(conversationTable)
        .where(
            and(
                eq(conversationTable.slugId, postSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
            ),
        );
    if (postTableResponse.length != 1) {
        throw httpErrors.notFound(
            "Failed to locate post slug ID: " + postSlugId,
        );
    }

    const postId = postTableResponse[0].id;
    return postId;
}

type PostNewOpinionBaseProps = {
    db: PostgresJsDatabase;
    conversationSlugId: string;
    now: Date;
    googleCloudCredentials?: GoogleCloudCredentials;
    useGoogleLanguageDetection?: boolean;
    realtimeSSEManager?: RealtimeSSEManager;
    onCreatedOpinionSource?: (source: OpinionContentSource) => void;
} & (
    | { isSeed: true; tx?: PostgresJsDatabase; voteBuffer?: never }
    | { isSeed: false; tx?: never; voteBuffer: VoteBuffer }
    | {
          isSeed: false;
          tx: PostgresJsDatabase;
          voteBuffer: VoteBuffer;
          afterApproval: (effects: () => Promise<void>) => void;
          conversationMetadata: PostNewOpinionWithConversationMetadataProps["conversationMetadata"];
      }
);

type PostNewOpinionContentProps =
    | {
          normalizedContent: NormalizedUserRichText & {
              sourceLanguageMetadata?: ContentLanguageMetadata;
          };
          commentBody?: never;
      }
    | {
          normalizedContent?: never;
          commentBody: string;
      };

interface PostNewOpinionWithConversationMetadataProps {
    currentDisplayLanguage?: never;
    conversationMetadata: {
        conversationId: number;
        conversationContentId: number;
        conversationAuthorId: string;
    };
}

interface PostNewOpinionWithParticipationCheckProps {
    newSourceVersion?: string;
    didWrite: string;
    userAgent: string;
    currentDisplayLanguage: SupportedDisplayLanguageCodes;
    conversationMetadata?: undefined;
}

type PostNewOpinionProps = PostNewOpinionBaseProps &
    PostNewOpinionContentProps &
    (
        | PostNewOpinionWithConversationMetadataProps
        | PostNewOpinionWithParticipationCheckProps
    );

type CreatedOpinion = Omit<
    Extract<CreateCommentResponse, { success: true }>,
    "loginStatus"
>;
type InternalOpinionCreationResponse =
    | CreatedOpinion
    | Extract<CreateCommentResponse, { success: false }>;

export function postNewOpinion(
    props: PostNewOpinionBaseProps &
        PostNewOpinionWithConversationMetadataProps & {
            isSeed: true;
            normalizedContent: NormalizedUserRichText & {
                sourceLanguageMetadata?: ContentLanguageMetadata;
            };
            commentBody?: never;
        },
): Promise<CreatedOpinion>;
export function postNewOpinion(
    props: PostNewOpinionBaseProps &
        PostNewOpinionContentProps &
        PostNewOpinionWithConversationMetadataProps,
): Promise<InternalOpinionCreationResponse>;
export function postNewOpinion(
    props: PostNewOpinionBaseProps &
        PostNewOpinionContentProps &
        PostNewOpinionWithParticipationCheckProps,
): Promise<CreateCommentResponse>;
export async function postNewOpinion(
    props: PostNewOpinionProps,
): Promise<InternalOpinionCreationResponse | CreateCommentResponse> {
    const {
        db,
        tx,
        conversationSlugId,
        now,
        isSeed,
        googleCloudCredentials,
        useGoogleLanguageDetection,
        voteBuffer,
        realtimeSSEManager,
        onCreatedOpinionSource,
    } = props;
    interface ParticipationContext {
        conversationId: number;
        conversationContentId: number;
        participantId: string;
    }

    let commentBody: string;
    let contentPlainText: string;
    if (props.normalizedContent !== undefined) {
        commentBody = props.normalizedContent.html;
        contentPlainText = props.normalizedContent.plainText;
    } else {
        try {
            const normalizationResult = normalizeUserRichTextInput({
                html: props.commentBody,
                validationMode: "opinion",
            });
            if (!normalizationResult.success) {
                return {
                    success: false,
                    reason: normalizationResult.reason,
                };
            }
            commentBody = normalizationResult.content.html;
            contentPlainText = normalizationResult.content.plainText;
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
    const preparation =
        props.conversationMetadata === undefined
            ? await prepareParticipantStatement({
                  db,
                  conversationSlugId,
                  family: "polis",
                  didWrite: props.didWrite,
                  now,
              })
            : {
                  success: true as const,
                  conversationId: props.conversationMetadata.conversationId,
                  dynamicTranslationEnabled: undefined,
              };
    if (!preparation.success) return preparation;
    const languageMetadata =
        props.normalizedContent?.sourceLanguageMetadata ??
        (await resolveContentLanguageMetadata({
            text: contentPlainText,
            googleCloudCredentials,
            useGoogleLanguageDetection:
                useGoogleLanguageDetection ??
                preparation.dynamicTranslationEnabled ??
                (
                    await getConversationMultilingualSetting({
                        db,
                        conversationId: preparation.conversationId,
                    })
                ).dynamicTranslationEnabled,
        }));

    const opinionSlugId = generateRandomSlugId();

    const persistNewOpinion = async ({
        transactionDb,
        participationContext,
    }: {
        transactionDb: PostgresJsDatabase;
        participationContext: ParticipationContext;
    }): Promise<{
        opinionId: number;
        opinionContentId: number;
        opinionContentPublicId: string;
        opinionItem: OpinionItem;
        displayedOpinionItem: DisplayedOpinionItem;
        contributionRevision: number;
        participationContext: ParticipationContext;
    }> => {
        // Internal metadata callers bypass device admission, but not account, family or policy checks.
        if (!isSeed && props.conversationMetadata !== undefined) {
            const actors = await transactionDb
                .select({ id: userTable.id })
                .from(userTable)
                .where(
                    and(
                        eq(userTable.id, participationContext.participantId),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                    ),
                )
                .for("no key update");
            if (actors.length === 0)
                throw httpErrors.conflict(
                    "Account no longer accepts statements",
                );
            const admissionRows = await transactionDb
                .select({
                    isClosed: conversationTable.isClosed,
                    contentId: conversationTable.currentContentId,
                    isImporting: conversationTable.isImporting,
                })
                .from(conversationTable)
                .where(
                    eq(
                        conversationTable.id,
                        participationContext.conversationId,
                    ),
                )
                .for("share");
            const admission = admissionRows.at(0);
            if (
                admission?.contentId == null ||
                admission.isClosed ||
                admission.isImporting
            ) {
                throw httpErrors.conflict(
                    "Conversation no longer accepts statements",
                );
            }
            const settings = await fetchCurrentConversationTypeSettings({
                db: transactionDb,
                conversationId: participationContext.conversationId,
            });
            if (
                settings.presentation.conversationType !== "polis" ||
                !settings.participantStatements.supported ||
                !settings.participantStatements.enabled
            )
                throw httpErrors.conflict(
                    "Conversation no longer accepts statements",
                );
        }
        const insertCommentResponse = await transactionDb
            .insert(opinionTable)
            .values({
                slugId: opinionSlugId,
                authorId: participationContext.participantId,
                currentContentId: null,
                conversationId: participationContext.conversationId,
                isSeed: isSeed,
            })
            .returning({
                opinionId: opinionTable.id,
                createdAt: opinionTable.createdAt,
                updatedAt: opinionTable.updatedAt,
            });

        const insertedOpinion = insertCommentResponse.at(0);
        if (insertedOpinion === undefined)
            throw httpErrors.internalServerError("Statement insertion failed");
        const opinionId = insertedOpinion.opinionId;

        const commentContentTableResponse = await transactionDb
            .insert(opinionContentTable)
            .values({
                publicId:
                    props.conversationMetadata === undefined
                        ? props.newSourceVersion
                        : undefined,
                opinionId: opinionId,
                conversationContentId:
                    participationContext.conversationContentId,
                content: commentBody,
                contentPlainText,
                ...contentLanguageMetadataUpdateValues(languageMetadata),
            })
            .returning({
                commentContentTableId: opinionContentTable.id,
                publicId: opinionContentTable.publicId,
            });

        const insertedContent = commentContentTableResponse.at(0);
        if (insertedContent === undefined)
            throw httpErrors.internalServerError(
                "Statement content insertion failed",
            );
        const commentContentTableId = insertedContent.commentContentTableId;
        const opinionContentPublicId = insertedContent.publicId;

        await transactionDb
            .update(opinionTable)
            .set({
                currentContentId: commentContentTableId,
            })
            .where(eq(opinionTable.id, opinionId));

        // Update the user profile's comment count using atomic increment
        const authors = await transactionDb
            .update(userTable)
            .set({
                totalOpinionCount: sql`${userTable.totalOpinionCount} + 1`,
            })
            .where(eq(userTable.id, participationContext.participantId))
            .returning({
                contributionRevision: userTable.contributionRevision,
                username: userTable.username,
            });
        const author = authors.at(0);
        if (author === undefined)
            throw httpErrors.conflict("Account no longer accepts statements");

        const opinionItem: OpinionItem = {
            opinion: commentBody,
            sourceLanguageCode: languageMetadata.sourceLanguageCode,
            opinionSlugId,
            createdAt: insertedOpinion.createdAt,
            updatedAt: insertedOpinion.updatedAt,
            numParticipants: isSeed ? 0 : 1,
            numAgrees: isSeed ? 0 : 1,
            numDisagrees: 0,
            numPasses: 0,
            username: author.username,
            moderation: { status: "unmoderated" },
            isSeed,
            isEdited: false,
        };
        const displayedOpinionItem: DisplayedOpinionItem = {
            ...opinionItem,
            management: {
                editing: { allowed: true },
                canDelete: true,
                canModerate: false,
            },
            displayContent: {
                sourceVersion: opinionContentPublicId,
                status: "available",
                mode: "original",
                content: { content: commentBody },
                translationControl: null,
            },
        };

        return {
            opinionId,
            opinionContentId: commentContentTableId,
            opinionContentPublicId,
            opinionItem,
            displayedOpinionItem,
            contributionRevision: author.contributionRevision,
            participationContext,
        };
    };

    const persist = async () => {
        if (props.conversationMetadata !== undefined) {
            const participationContext: ParticipationContext = {
                conversationId: props.conversationMetadata.conversationId,
                conversationContentId:
                    props.conversationMetadata.conversationContentId,
                participantId: props.conversationMetadata.conversationAuthorId,
            };
            const value =
                tx !== undefined
                    ? await persistNewOpinion({
                          transactionDb: tx,
                          participationContext,
                      })
                    : await getPrimaryDatabase(db).transaction(
                          async (transactionDb) =>
                              await persistNewOpinion({
                                  transactionDb,
                                  participationContext,
                              }),
                      );
            return { success: true, value, loginStatus: undefined } as const;
        }
        return await withParticipantStatementAdmission({
            db,
            conversationSlugId,
            family: "polis",
            didWrite: props.didWrite,
            userAgent: props.userAgent,
            now,
            currentDisplayLanguage: props.currentDisplayLanguage,
            persist: async ({ tx: transactionDb, ...context }) =>
                await persistNewOpinion({
                    transactionDb,
                    participationContext: context,
                }),
        });
    };
    const persisted = await persist();
    if (!persisted.success) return persisted;
    const {
        opinionId,
        opinionContentId,
        opinionContentPublicId,
        opinionItem,
        displayedOpinionItem,
        contributionRevision,
        participationContext,
    } = persisted.value;

    onCreatedOpinionSource?.({
        conversationId: participationContext.conversationId,
        conversationSlugId,
        opinionSlugId,
        contentId: opinionContentId,
        publicId: opinionContentPublicId,
        content: commentBody,
        sourceLanguageCode: languageMetadata.sourceLanguageCode,
        sourceRawLanguageCode: languageMetadata.sourceRawLanguageCode,
        sourceLanguageProvider: languageMetadata.sourceLanguageProvider,
        sourceLanguageConfidence: languageMetadata.sourceLanguageConfidence,
    });

    const publishEffects = async () => {
        if (!isSeed) {
            try {
                await voteBuffer.add({
                    vote: {
                        userId: participationContext.participantId,
                        contributionRevision,
                        opinionId,
                        opinionContentId,
                        conversationId: participationContext.conversationId,
                        vote: "agree",
                        timestamp: now,
                    },
                });
            } catch (error) {
                // Statement creation has committed. An optional automatic agreement
                // must not turn success into an error that prompts duplicate creation.
                logApiError({
                    logger: log,
                    level: "error",
                    event: {
                        event: "vote_buffer",
                        voteBufferOperation: "enqueue",
                    },
                    error,
                });
            }
        }

        // Notify members of the project's owning organizations after statement creation.
        if (!isSeed) {
            try {
                const recipientUserIds =
                    await getProjectNotificationRecipientIds({
                        db,
                        conversationId: participationContext.conversationId,
                        excludeUserId: participationContext.participantId,
                    });
                if (recipientUserIds.length > 0) {
                    await createOpinionNotifications({
                        db,
                        recipientUserIds,
                        opinionAuthorId: participationContext.participantId,
                        opinionId,
                        conversationId: participationContext.conversationId,
                        conversationSlugId,
                        opinionSlugId,
                        opinionContent: commentBody,
                        username: opinionItem.username,
                        realtimeSSEManager,
                    });
                }
            } catch (error) {
                // Notification delivery must not turn an already committed statement into a retryable failure.
                logApiError({
                    logger: log,
                    level: "error",
                    event: { event: "application_error" },
                    error,
                });
            }
            realtimeSSEManager?.broadcastToConversationSubscribersExcept({
                conversationSlugId,
                id: undefined,
                event: "new_opinion",
                data: {
                    conversationSlugId,
                    opinionSlugId,
                    timestamp: Date.now(),
                },
                excludeUserId: participationContext.participantId,
            });
        }
    };
    if ("afterApproval" in props) props.afterApproval(publishEffects);
    else await publishEffects();

    const created: CreatedOpinion = {
        success: true,
        opinionSlugId: opinionSlugId,
        opinionItem,
        displayedOpinionItem,
    };
    return persisted.loginStatus === undefined
        ? created
        : { ...created, loginStatus: persisted.loginStatus };
}

interface DeleteCommentBySlugIdProps {
    reviewed?: { conversationSlugId: string; sourceVersion: string };
    db: PostgresJsDatabase;
    opinionSlugId: string;
    userId: string;
}

export async function deleteOpinionBySlugId({
    db,
    userId,
    reviewed,
    opinionSlugId,
}: DeleteCommentBySlugIdProps): Promise<void> {
    const { conversationId: targetConversationId } =
        await useCommonComment().getOpinionMetadataFromOpinionSlugId({
            db: getPrimaryDatabase(db),
            opinionSlugId,
        });
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const conversationRows = await tx
            .select({
                projectId: conversationTable.projectId,
                slugId: conversationTable.slugId,
                closedFinalizedAt: conversationTable.closedFinalizedAt,
            })
            .from(conversationTable)
            .where(eq(conversationTable.id, targetConversationId))
            .for("no key update")
            .limit(1);
        const conversation = conversationRows.at(0);
        if (conversation === undefined)
            throw httpErrors.notFound("Conversation not found");
        const opinionRows = await tx
            .select({
                opinionId: opinionTable.id,
                conversationId: opinionTable.conversationId,
                authorId: opinionTable.authorId,
                isSeed: opinionTable.isSeed,
                currentContentId: opinionTable.currentContentId,
            })
            .from(opinionTable)
            .where(and(eq(opinionTable.slugId, opinionSlugId)))
            .for("update")
            .limit(1);

        const opinion = opinionRows.at(0);
        if (opinion === undefined) {
            throw httpErrors.notFound("Opinion not found");
        }

        if (opinion.currentContentId === null)
            throw httpErrors.conflict("Opinion had already been deleted");
        if (
            !(await canManageOpinion({
                db: tx,
                userId,
                opinion: { ...opinion, projectId: conversation.projectId },
            }))
        )
            throw httpErrors.forbidden(
                "Missing statement management permission",
            );
        if (reviewed) {
            if (opinion.isSeed || opinion.authorId !== userId)
                throw httpErrors.forbidden();
            const sources = await tx
                .select({ version: opinionContentTable.publicId })
                .from(opinionContentTable)
                .where(eq(opinionContentTable.id, opinion.currentContentId));
            if (
                conversation.slugId !== reviewed.conversationSlugId ||
                sources.at(0)?.version !== reviewed.sourceVersion
            )
                throw httpErrors.conflict("Statement changed");
        }
        const moderationRows = await tx
            .select({ moderationId: opinionModerationTable.id })
            .from(opinionModerationTable)
            .where(
                and(
                    eq(opinionModerationTable.opinionId, opinion.opinionId),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .limit(1);
        const activeVoteRows = await tx
            .select({ voteId: voteTable.id })
            .from(voteTable)
            .where(
                and(
                    eq(voteTable.opinionId, opinion.opinionId),
                    isNotNull(voteTable.currentContentId),
                ),
            )
            .limit(1);

        // A pending revision belongs to this exact published version. Resolve
        // it in the same conversation lock as approval and source deletion.
        if (!opinion.isSeed) {
            const now = new Date();
            await tx
                .update(opinionSubmissionTable)
                .set({ status: "withdrawn", resolvedAt: now, updatedAt: now })
                .where(
                    and(
                        eq(
                            opinionSubmissionTable.conversationId,
                            opinion.conversationId,
                        ),
                        eq(opinionSubmissionTable.opinionId, opinion.opinionId),
                        eq(opinionSubmissionTable.status, "pending"),
                    ),
                );
        }
        await tx
            .update(opinionTable)
            .set({
                currentContentId: null,
                deletedAt: sql`clock_timestamp()`,
            })
            .where(eq(opinionTable.id, opinion.opinionId));

        const conversationId = opinion.conversationId;
        await queueOpinionRedactedEvent({
            db: tx,
            conversationSlugId: conversation.slugId,
            opinions: [{ opinionSlugId, action: "redact" }],
        });

        await createConversationViewSnapshotsFromCurrentState({
            db: tx,
            conversationId,
            viewReason: "conversation_content_updated",
            emitCommentStatsRealtimeEvent: true,
        });

        if (
            conversation.closedFinalizedAt !== null ||
            (moderationRows.length === 0 && activeVoteRows.length > 0)
        ) {
            await scheduleConversationAnalysisRefresh({
                db: tx,
                conversationId,
                log,
            });
        }

        // Decrement user's total opinion count
        if (opinion.authorId !== null)
            await tx
                .update(userTable)
                .set({
                    totalOpinionCount: sql`total_opinion_count - 1`,
                })
                .where(eq(userTable.id, opinion.authorId));
    });
}
