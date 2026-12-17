import {
    opinionTable,
    opinionModerationTable,
    conversationModerationTable,
    conversationTable,
    userTable,
} from "@/shared-backend/schema.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import { scheduleConversationAnalysisRefresh } from "@/shared-backend/conversationCounters.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { useCommonPost } from "./common.js";
import type {
    OpinionModerationAction,
    ConversationModerationAction,
    OpinionModerationProperties,
    ConversationModerationProperties,
    ModerationReason,
} from "@/shared/types/zod.js";
import { and, eq, isNotNull, isNull, notExists, or } from "drizzle-orm";
import { getPrimaryDatabase } from "@/shared-backend/db.js";
import { nowZeroMs } from "@/shared/util.js";
import { httpErrors } from "@fastify/sensible";
import { log } from "@/app.js";
import { cancelPendingOpinionTranslationWorkForOpinion } from "@/shared-backend/contentTranslationWork.js";
import { queueSourceInvalidationEvent } from "./realtimeEventOutbox.js";
import { hasProjectCapability } from "./projectAccess.js";
import { siteModeratorViewerCondition } from "./moderationVisibility.js";
import { recordLocalAction } from "./abuseReport/facilitatorReview.js";
import { notifyContributionDecision } from "./contributionDecision.js";
import { readableAnalysisConversationCondition } from "./closedAnalysisQueries.js";

interface ModerateByPostSlugIdProps {
    postSlugId: string;
    db: PostgresJsDatabase;
    moderationAction: ConversationModerationAction;
    moderationReason: ModerationReason;
    moderationExplanation: string;
    userId: string;
}

export async function moderateByPostSlugId({
    postSlugId,
    db,
    moderationReason,
    userId,
    moderationExplanation,
    moderationAction,
}: ModerateByPostSlugIdProps) {
    const { getPostMetadataFromSlugId } = useCommonPost();
    const postDetails = await getPostMetadataFromSlugId({
        db: db,
        conversationSlugId: postSlugId,
    });

    const moderationStatus = await fetchModerationReportByPostSlugId({
        db: db,
        postSlugId: postSlugId,
    });

    if (moderationStatus.status == "moderated") {
        await db
            .update(conversationModerationTable)
            .set({
                authorId: userId,
                moderationAction: moderationAction,
                moderationReason: moderationReason,
                moderationExplanation: moderationExplanation,
                updatedAt: nowZeroMs(),
            })
            .where(
                and(
                    eq(
                        conversationModerationTable.conversationId,
                        postDetails.id,
                    ),
                    isNull(conversationModerationTable.deletedAt),
                ),
            );
    } else {
        await db.insert(conversationModerationTable).values({
            conversationId: postDetails.id,
            authorId: userId,
            moderationAction: moderationAction,
            moderationReason: moderationReason,
            moderationExplanation: moderationExplanation,
        });
    }
}

interface ModerateByCommentSlugIdProps {
    commentSlugId: string;
    db: PostgresJsDatabase;
    moderationAction: OpinionModerationAction;
    moderationReason: ModerationReason;
    moderationExplanation: string;
    userId: string;
    managementConversationSlugId?: string;
}

async function requireOpinionModerationAccess({
    db,
    commentSlugId,
    userId,
    lock,
    managementConversationSlugId,
}: {
    db: PostgresJsDatabase;
    commentSlugId: string;
    userId: string;
    lock: boolean;
    managementConversationSlugId?: string;
}) {
    const query = db
        .select({
            conversationId: conversationTable.id,
            projectId: conversationTable.projectId,
            isSiteModerator: siteModeratorViewerCondition({ db, userId }),
            opinionId: opinionTable.id,
            authorId: opinionTable.authorId,
            contentId: opinionTable.currentContentId,
            isSeed: opinionTable.isSeed,
        })
        .from(conversationTable)
        .innerJoin(
            opinionTable,
            eq(opinionTable.conversationId, conversationTable.id),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .where(
            and(
                eq(opinionTable.slugId, commentSlugId),
                isNotNull(opinionTable.currentContentId),
                readableAnalysisConversationCondition(db),
                managementConversationSlugId === undefined
                    ? undefined
                    : and(
                          eq(
                              conversationTable.slugId,
                              managementConversationSlugId,
                          ),
                          eq(conversationTable.conversationType, "polis"),
                          currentOpinionSourceCondition(),
                          notExists(
                              db
                                  .select({ id: opinionModerationTable.id })
                                  .from(opinionModerationTable)
                                  .where(
                                      and(
                                          eq(
                                              opinionModerationTable.opinionId,
                                              opinionTable.id,
                                          ),
                                          eq(
                                              opinionModerationTable.moderationAction,
                                              "hide",
                                          ),
                                          isNull(
                                              opinionModerationTable.deletedAt,
                                          ),
                                      ),
                                  ),
                          ),
                      ),
            ),
        );
    const scopes = await (lock
        ? query.for("no key update", { of: conversationTable })
        : query);
    const row = scopes.at(0);
    if (row === undefined) throw httpErrors.notFound("Statement not found");
    const scope = {
        ...row,
        isSiteModerator:
            managementConversationSlugId === undefined && row.isSiteModerator,
    };
    if (
        !scope.isSiteModerator &&
        !(await hasProjectCapability({
            db,
            userId,
            projectId: scope.projectId,
            capability: "conversation_moderate",
        }))
    ) {
        if (managementConversationSlugId !== undefined)
            throw httpErrors.forbidden("Missing moderation capability");
        throw httpErrors.unauthorized(
            "User is not authorized to moderate this conversation",
        );
    }
    if (lock && !scope.isSiteModerator) {
        if (row.isSeed)
            throw httpErrors.conflict("Seed statements cannot be moved");
        if (row.authorId === userId)
            throw httpErrors.conflict("Cannot moderate your own statement");
    }
    return scope;
}

export async function moderateByCommentSlugId({
    commentSlugId,
    db,
    moderationReason,
    userId,
    moderationExplanation,
    moderationAction,
    managementConversationSlugId,
}: ModerateByCommentSlugIdProps) {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const {
            opinionId,
            conversationId,
            isSiteModerator,
            authorId,
            contentId,
            isSeed,
        } = await requireOpinionModerationAccess({
            db: tx,
            commentSlugId,
            userId,
            lock: true,
            managementConversationSlugId,
        });
        if (moderationAction === "hide" && !isSiteModerator)
            throw httpErrors.forbidden(
                "Only site moderators can hide opinions",
            );
        const now = nowZeroMs();
        const moderationRows = await tx
            .select({
                id: opinionModerationTable.id,
                siteDecision: opinionModerationTable.siteDecision,
                moderationAction: opinionModerationTable.moderationAction,
            })
            .from(opinionModerationTable)
            .where(
                and(
                    eq(opinionModerationTable.opinionId, opinionId),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .limit(1);

        const existingModeration = moderationRows.at(0);
        if (existingModeration !== undefined) {
            if (managementConversationSlugId !== undefined)
                throw httpErrors.conflict("Statement moderation changed");
            if (
                (existingModeration.moderationAction === "hide" ||
                    existingModeration.siteDecision !== false) &&
                !isSiteModerator
            ) {
                throw httpErrors.forbidden(
                    "Only site moderators can modify hidden opinions",
                );
            }

            // Already moderated - just update the moderation record (no count change)
            await tx
                .update(opinionModerationTable)
                .set({
                    siteDecision: isSiteModerator,
                    authorId: userId,
                    moderationAction: moderationAction,
                    moderationReason: moderationReason,
                    moderationExplanation: moderationExplanation,
                    updatedAt: now,
                })
                .where(eq(opinionModerationTable.id, existingModeration.id));
        } else {
            // New moderation - insert record
            await tx.insert(opinionModerationTable).values({
                siteDecision: isSiteModerator,
                opinionId: opinionId,
                authorId: userId,
                moderationAction: moderationAction,
                moderationReason: moderationReason,
                moderationExplanation: moderationExplanation,
            });
        }

        if (!isSiteModerator)
            await recordLocalAction({
                tx,
                table: opinionTable,
                id: opinionId,
                userId,
                action: moderationAction,
            });
        if (existingModeration?.moderationAction !== moderationAction) {
            if (
                moderationAction === "move" &&
                !existingModeration &&
                !isSeed &&
                authorId &&
                contentId
            )
                await notifyContributionDecision({
                    tx,
                    authorId,
                    contentId,
                    content: "opinionContentId",
                    decision: "moved",
                });
            // A cached statement or moderation-history entry can change
            // visibility before either Closing or Live finishes recalculating.
            await queueSourceInvalidationEvent(tx);
            await scheduleConversationAnalysisRefresh({
                db: tx,
                conversationId,
                log,
                moderationChanged: true,
            });
        }

        if (moderationAction === "hide") {
            await cancelPendingOpinionTranslationWorkForOpinion({
                db: tx,
                opinionId,
                now,
            });
        }
    });
}

interface FetchModerationReportByPostSlugIdProps {
    postSlugId: string;
    db: PostgresJsDatabase;
}

export async function fetchModerationReportByPostSlugId({
    db,
    postSlugId,
}: FetchModerationReportByPostSlugIdProps): Promise<ConversationModerationProperties> {
    const moderationPostsTableResponse = await db
        .select({
            moderationAction: conversationModerationTable.moderationAction,
            moderationReason: conversationModerationTable.moderationReason,
            moderationExplanation:
                conversationModerationTable.moderationExplanation,
            moderationCreatedAt: conversationModerationTable.createdAt,
            moderationUpdatedAt: conversationModerationTable.updatedAt,
        })
        .from(conversationModerationTable)
        .innerJoin(
            conversationTable,
            eq(
                conversationTable.id,
                conversationModerationTable.conversationId,
            ),
        )
        .where(
            and(
                eq(conversationTable.slugId, postSlugId),
                eq(conversationTable.isImporting, false),
                isNotNull(conversationTable.currentContentId),
                isNull(conversationModerationTable.deletedAt),
            ),
        );

    if (moderationPostsTableResponse.length != 1) {
        return {
            status: "unmoderated",
        };
    } else {
        const response = moderationPostsTableResponse[0];
        return {
            status: "moderated",
            action: response.moderationAction,
            explanation: response.moderationExplanation ?? "",
            reason: response.moderationReason,
            createdAt: response.moderationCreatedAt,
            updatedAt: response.moderationUpdatedAt,
        };
    }
}

interface FetchModerationReportByCommentSlugIdProps {
    userId: string;
    commentSlugId: string;
    db: PostgresJsDatabase;
    managementConversationSlugId?: string;
}

export async function fetchModerationReportByCommentSlugId({
    db,
    commentSlugId,
    userId,
    managementConversationSlugId,
}: FetchModerationReportByCommentSlugIdProps): Promise<OpinionModerationProperties> {
    const primary = getPrimaryDatabase(db);
    await requireOpinionModerationAccess({
        db: primary,
        commentSlugId,
        userId,
        lock: false,
        managementConversationSlugId,
    });
    const moderationTableResponse = await primary
        .select({
            moderationAction: opinionModerationTable.moderationAction,
            moderationReason: opinionModerationTable.moderationReason,
            moderationExplanation: opinionModerationTable.moderationExplanation,
            moderationCreatedAt: opinionModerationTable.createdAt,
            moderationUpdatedAt: opinionModerationTable.updatedAt,
        })
        .from(opinionModerationTable)
        .innerJoin(
            opinionTable,
            eq(opinionTable.id, opinionModerationTable.opinionId),
        )
        .innerJoin(
            conversationTable,
            eq(conversationTable.id, opinionTable.conversationId),
        )
        .where(
            and(
                eq(opinionTable.slugId, commentSlugId),
                isNotNull(opinionTable.currentContentId),
                readableAnalysisConversationCondition(primary),
                or(
                    eq(opinionModerationTable.moderationAction, "move"),
                    managementConversationSlugId === undefined
                        ? siteModeratorViewerCondition({ db: primary, userId })
                        : undefined,
                ),
                isNull(opinionModerationTable.deletedAt),
            ),
        );

    if (moderationTableResponse.length != 1) {
        return {
            status: "unmoderated",
        };
    } else {
        const response = moderationTableResponse[0];
        return {
            status: "moderated",
            action: response.moderationAction,
            explanation: response.moderationExplanation ?? "",
            reason: response.moderationReason,
            createdAt: response.moderationCreatedAt,
            updatedAt: response.moderationUpdatedAt,
        };
    }
}

interface WithdrawModerationReportByPostSlugIdProps {
    postSlugId: string;
    db: PostgresJsDatabase;
}

export async function withdrawModerationReportByPostSlugId({
    db,
    postSlugId,
}: WithdrawModerationReportByPostSlugIdProps) {
    const { getPostMetadataFromSlugId } = useCommonPost();
    const postDetails = await getPostMetadataFromSlugId({
        db: db,
        conversationSlugId: postSlugId,
    });

    const moderationPostTableResponse = await db
        .update(conversationModerationTable)
        .set({ deletedAt: nowZeroMs(), updatedAt: nowZeroMs() })
        .where(
            and(
                eq(conversationModerationTable.conversationId, postDetails.id),
                isNull(conversationModerationTable.deletedAt),
            ),
        )
        .returning();

    if (moderationPostTableResponse.length != 1) {
        throw httpErrors.notFound(
            "Failed to delete report for post slug ID: " + postSlugId,
        );
    }
}

interface WithdrawModerationReportByCommentSlugIdProps {
    commentSlugId: string;
    db: PostgresJsDatabase;
    userId: string;
    managementConversationSlugId?: string;
}

export async function withdrawModerationReportByCommentSlugId({
    db,
    commentSlugId,
    userId,
    managementConversationSlugId,
}: WithdrawModerationReportByCommentSlugIdProps) {
    await getPrimaryDatabase(db).transaction(async (tx) => {
        const {
            opinionId,
            conversationId,
            isSiteModerator,
            authorId,
            contentId,
            isSeed,
        } = await requireOpinionModerationAccess({
            db: tx,
            commentSlugId,
            userId,
            lock: true,
            managementConversationSlugId,
        });
        const moderationRows = await tx
            .select({
                id: opinionModerationTable.id,
                siteDecision: opinionModerationTable.siteDecision,
                moderationAction: opinionModerationTable.moderationAction,
            })
            .from(opinionModerationTable)
            .where(
                and(
                    eq(opinionModerationTable.opinionId, opinionId),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .limit(1);

        if (moderationRows.length !== 1) {
            throw httpErrors.notFound(
                "Failed to delete moderation action for opinion slug ID: " +
                    commentSlugId,
            );
        }

        const moderation = moderationRows[0];
        if (
            (moderation.moderationAction === "hide" ||
                moderation.siteDecision !== false) &&
            !isSiteModerator
        ) {
            throw httpErrors.forbidden(
                "Only site moderators can withdraw hidden opinions",
            );
        }
        if (!isSiteModerator)
            await recordLocalAction({
                tx,
                table: opinionTable,
                id: opinionId,
                userId,
                action: "restore",
            });

        const moderationCommentsTableResponse = await tx
            .update(opinionModerationTable)
            .set({ deletedAt: nowZeroMs(), updatedAt: nowZeroMs() })
            .where(
                and(
                    eq(opinionModerationTable.id, moderation.id),
                    isNull(opinionModerationTable.deletedAt),
                ),
            )
            .returning();

        if (moderationCommentsTableResponse.length != 1) {
            throw httpErrors.notFound(
                "Failed to delete moderation action for opinion slug ID: " +
                    commentSlugId,
            );
        }

        if (
            moderation.moderationAction === "move" &&
            !isSeed &&
            authorId &&
            contentId
        )
            await notifyContributionDecision({
                tx,
                authorId,
                contentId,
                content: "opinionContentId",
                decision: "restored",
            });
        await queueSourceInvalidationEvent(tx);
        // Reconcile counters (automatically enqueues math update)
        // Removing moderation affects opinionCount, voteCount, and participantCount
        await scheduleConversationAnalysisRefresh({
            db: tx,
            conversationId,
            log,
            moderationChanged: true,
        });
    });
}

export function createPostModerationPropertyObject(
    moderationAction: ConversationModerationAction | null,
    moderationExplanation: string | null,
    moderationReason: ModerationReason | null,
    moderationCreatedAt: Date | null,
    moderationUpdatedAt: Date | null,
) {
    let moderationProperties: ConversationModerationProperties = {
        status: "unmoderated",
    };

    if (
        moderationAction != null &&
        moderationReason != null &&
        moderationCreatedAt != null &&
        moderationUpdatedAt != null
    ) {
        moderationProperties = {
            status: "moderated",
            action: moderationAction,
            explanation: moderationExplanation ?? "",
            reason: moderationReason,
            createdAt: moderationCreatedAt,
            updatedAt: moderationUpdatedAt,
        };
    }
    return moderationProperties;
}

export function createCommentModerationPropertyObject(
    moderationAction: OpinionModerationAction | null,
    moderationExplanation: string | null,
    moderationReason: ModerationReason | null,
    moderationCreatedAt: Date | null,
    moderationUpdatedAt: Date | null,
) {
    let moderationProperties: OpinionModerationProperties = {
        status: "unmoderated",
    };

    if (
        moderationAction != null &&
        moderationReason != null &&
        moderationCreatedAt != null &&
        moderationUpdatedAt != null
    ) {
        moderationProperties = {
            status: "moderated",
            action: moderationAction,
            explanation: moderationExplanation ?? "",
            reason: moderationReason,
            createdAt: moderationCreatedAt,
            updatedAt: moderationUpdatedAt,
        };
    }
    return moderationProperties;
}
