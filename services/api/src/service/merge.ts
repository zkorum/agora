import {
    deviceTable,
    retiredDeviceKeyTable,
    emailTable,
    notificationTable,
    notificationContributionDecisionTable as decision,
    participantModerationTable as moderation,
    gatheringResponseContentTable,
    rankingItemTable,
    opinionTable,
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseSubmissionTable,
    organizationMembershipTable,
    phoneTable,
    surveyResponseTable,
    comparisonResponseTable,
    userDisplayLanguageTable,
    userSpokenLanguagesTable,
    userTable,
    voteTable,
    voteContentTable,
    zkPassportTable,
} from "@/shared-backend/schema.js";
import {
    and,
    eq,
    exists,
    inArray,
    isNull,
    isNotNull,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { log } from "@/app.js";
import { reconcileOpinionVoteCounters } from "@/shared-backend/conversationCounters.js";
import { scheduleAnalysisUpdate } from "@/shared-backend/analysisScheduler.js";
import { lockAccountConversations } from "@/shared-backend/accountContributions.js";
import { mergeQvResponses } from "@/shared-backend/qvAccountLifecycle.js";
import { setRetainedParticipantAccountHidden } from "@/shared-backend/retainedParticipantEligibility.js";
import { gatheringResponseTable } from "@/shared-backend/schema.js";
import type { LogContext } from "@/shared-backend/logPrivacy.js";
import { recordIdentityChangedUsers } from "./authSession.js";
import { refreshClosedQvLiveInputs } from "./qvLifecycle.js";
import { reconcilePrivateResponses } from "./mergeResponses.js";

interface MergeGuestIntoVerifiedUserProps {
    db: PostgresTransaction;
    verifiedUserId: string;
    guestUserId: string;
    now: Date;
    didWrite?: string;
}

/**
 * Shares the authentication transaction so ownership and the new session commit
 * together. The sign-in service checks both vote buffers under the account locks.
 * Phone/email/passport credentials and retired signing keys never transfer.
 * The deletion worker owns residual guest cleanup.
 */
export async function lockMergeAccounts({
    db,
    verifiedUserId,
    guestUserId,
}: Omit<MergeGuestIntoVerifiedUserProps, "now" | "didWrite">): Promise<
    string | undefined
> {
    if (verifiedUserId === guestUserId) {
        return "Cannot merge a user into itself";
    }
    const lockedUsers = await db
        .select({
            id: userTable.id,
            isDeleted: userTable.isDeleted,
            authRestrictedAt: userTable.authRestrictedAt,
            imported: userTable.isImported,
            siteAdmin: userTable.isSiteOrgAdmin,
            moderator: userTable.isSiteModerator,
        })
        .from(userTable)
        .where(inArray(userTable.id, [verifiedUserId, guestUserId]))
        .orderBy(userTable.id)
        .for("no key update");
    if (
        lockedUsers.length !== 2 ||
        lockedUsers.some(
            (user) =>
                user.isDeleted ||
                user.imported ||
                user.authRestrictedAt !== null ||
                (user.id === guestUserId && (user.siteAdmin || user.moderator)),
        )
    ) {
        return "Cannot merge inactive users";
    }

    // Read after locking users: a credential writer may have committed while
    // these locks were being acquired. Deleted credentials still identify a
    // formerly verified account, not a source eligible for automatic guest merge.
    const credentials = await db
        .select({
            phone: exists(
                db
                    .select({ id: phoneTable.id })
                    .from(phoneTable)
                    .where(eq(phoneTable.userId, guestUserId)),
            ).mapWith(Boolean),
            email: exists(
                db
                    .select({ id: emailTable.id })
                    .from(emailTable)
                    .where(eq(emailTable.userId, guestUserId)),
            ).mapWith(Boolean),
            passport: exists(
                db
                    .select({ id: zkPassportTable.id })
                    .from(zkPassportTable)
                    .where(eq(zkPassportTable.userId, guestUserId)),
            ).mapWith(Boolean),
        })
        .from(userTable)
        .where(eq(userTable.id, guestUserId));
    if (
        credentials.some(
            (source) => source.phone || source.email || source.passport,
        )
    ) {
        return "Cannot merge a source user with credentials";
    }

    const memberships = await db
        .select({ id: organizationMembershipTable.id })
        .from(organizationMembershipTable)
        .where(
            and(
                eq(organizationMembershipTable.userId, guestUserId),
                isNull(organizationMembershipTable.deletedAt),
            ),
        )
        .limit(1);
    if (memberships.length)
        return "Cannot merge a guest with organization access";
}

async function mergeRestrictions({
    db,
    verifiedUserId,
    guestUserId,
    now,
}: Pick<
    MergeGuestIntoVerifiedUserProps,
    "db" | "verifiedUserId" | "guestUserId" | "now"
>) {
    const existing = alias(moderation, "existing");
    const collisions = await db
        .select({
            guestId: moderation.decisionSlugId,
            existingId: existing.decisionSlugId,
            guestRestriction: moderation.restriction,
            existingRestriction: existing.restriction,
        })
        .from(moderation)
        .innerJoin(
            existing,
            and(
                eq(existing.userId, verifiedUserId),
                isNotNull(existing.restriction),
                isNull(existing.liftedAt),
                eq(existing.projectWide, moderation.projectWide),
                eq(existing.projectId, moderation.projectId),
                or(
                    eq(moderation.projectWide, true),
                    eq(existing.conversationId, moderation.conversationId),
                ),
            ),
        )
        .where(
            and(
                eq(moderation.userId, guestUserId),
                isNotNull(moderation.restriction),
                isNull(moderation.liftedAt),
            ),
        );
    if (collisions.length) {
        const superseded = collisions.map((row) =>
            row.guestRestriction === "all" && row.existingRestriction !== "all"
                ? row.existingId
                : row.guestId,
        );
        await db
            .update(moderation)
            .set({ liftedAt: now, liftSlugId: sql`gen_random_uuid()` })
            .where(inArray(moderation.decisionSlugId, superseded));
    }
    await db
        .update(moderation)
        .set({ userId: verifiedUserId })
        .where(eq(moderation.userId, guestUserId));
}

export async function mergeGuestIntoVerifiedUser({
    db,
    verifiedUserId,
    guestUserId,
    now,
    didWrite,
}: MergeGuestIntoVerifiedUserProps): Promise<void> {
    const refusal = await lockMergeAccounts({
        db,
        verifiedUserId,
        guestUserId,
    });
    if (refusal) throw new Error(refusal);
    const conversationIds = await lockAccountConversations({
        db,
        userId: guestUserId,
        projectSurveyDestinationId: verifiedUserId,
    });
    // Bind the complete locked scope as one array parameter.
    const lockedScope = sql`ANY(${sql.param(conversationIds)}::integer[])`;
    const lockedOpinionIds = db
        .select({ id: opinionTable.id })
        .from(opinionTable)
        .where(sql`${opinionTable.conversationId} = ${lockedScope}`);

    log.info(
        {
            event: "application_event",
            verifiedUserId,
            guestUserId,
            count: conversationIds.length,
        } satisfies LogContext,
        "[Merge] Starting guest-to-verified user merge",
    );

    const movedSessions = await db
        .update(deviceTable)
        .set({
            // Only the device that proved account ownership may change user.
            userId:
                didWrite === undefined
                    ? undefined
                    : sql`case when ${deviceTable.didWrite} = ${didWrite} then ${verifiedUserId}::uuid else ${deviceTable.userId} end`,
            sessionExpiry: now,
            updatedAt: now,
        })
        .where(
            and(
                eq(deviceTable.userId, guestUserId),
                notExists(
                    db
                        .select({ key: retiredDeviceKeyTable.didWrite })
                        .from(retiredDeviceKeyTable)
                        .where(
                            eq(
                                retiredDeviceKeyTable.didWrite,
                                deviceTable.didWrite,
                            ),
                        ),
                ),
            ),
        );
    await recordIdentityChangedUsers({
        db,
        userIds: movedSessions.count === 0 ? [] : [guestUserId, verifiedUserId],
    });

    const opinions = await db
        .update(opinionTable)
        .set({ authorId: verifiedUserId })
        .where(
            and(
                eq(opinionTable.authorId, guestUserId),
                eq(opinionTable.isSeed, false),
                sql`${opinionTable.conversationId} = ${lockedScope}`,
            ),
        )
        .returning({
            current: opinionTable.currentContentId,
            deleted: opinionTable.deletedAt,
        });

    const movedCount = opinions.filter(
        (row) => row.current !== null && row.deleted === null,
    ).length;
    if (movedCount) {
        await db
            .update(userTable)
            .set({
                totalOpinionCount: sql`${userTable.totalOpinionCount} + ${movedCount}`,
            })
            .where(eq(userTable.id, verifiedUserId));
    }
    await db
        .update(rankingItemTable)
        .set({ authorId: verifiedUserId })
        .where(
            and(
                eq(rankingItemTable.authorId, guestUserId),
                eq(rankingItemTable.isSeed, false),
                sql`${rankingItemTable.conversationId} = ${lockedScope}`,
            ),
        );

    // Move nonconflicting preference roots; never reactivate deleted preferences.
    const destinationLanguage = alias(
        userSpokenLanguagesTable,
        "merge_destination_language",
    );
    await db
        .update(userSpokenLanguagesTable)
        .set({ userId: verifiedUserId })
        .where(
            and(
                eq(userSpokenLanguagesTable.userId, guestUserId),
                eq(userSpokenLanguagesTable.isDeleted, false),
                notExists(
                    db
                        .select({ id: destinationLanguage.id })
                        .from(destinationLanguage)
                        .where(
                            and(
                                eq(destinationLanguage.userId, verifiedUserId),
                                eq(
                                    destinationLanguage.languageCode,
                                    userSpokenLanguagesTable.languageCode,
                                ),
                            ),
                        ),
                ),
            ),
        );

    const destinationDisplayLanguage = alias(
        userDisplayLanguageTable,
        "merge_destination_display_language",
    );
    await db
        .update(userDisplayLanguageTable)
        .set({ userId: verifiedUserId, updatedAt: now })
        .where(
            and(
                eq(userDisplayLanguageTable.userId, guestUserId),
                notExists(
                    db
                        .select({ userId: destinationDisplayLanguage.userId })
                        .from(destinationDisplayLanguage)
                        .where(
                            eq(
                                destinationDisplayLanguage.userId,
                                verifiedUserId,
                            ),
                        ),
                ),
            ),
        );

    // A withdrawn root still owns its old versions. Copy only the guest's
    // current choice into a new destination-owned version, never share a pointer.
    const destinationVote = alias(voteTable, "merge_destination_vote");
    const replacements = await db
        .select({
            voteId: destinationVote.id,
            opinionContentId: voteContentTable.opinionContentId,
            vote: voteContentTable.vote,
            createdAt: voteContentTable.createdAt,
        })
        .from(voteTable)
        .innerJoin(
            voteContentTable,
            eq(voteContentTable.id, voteTable.currentContentId),
        )
        .innerJoin(
            destinationVote,
            and(
                eq(destinationVote.opinionId, voteTable.opinionId),
                eq(destinationVote.authorId, verifiedUserId),
                isNull(destinationVote.currentContentId),
            ),
        )
        .where(
            and(
                eq(voteTable.authorId, guestUserId),
                inArray(voteTable.opinionId, lockedOpinionIds),
            ),
        );
    for (let offset = 0; offset < replacements.length; offset += 1000) {
        const versions = await db
            .insert(voteContentTable)
            .values(replacements.slice(offset, offset + 1000))
            .returning({ id: voteContentTable.id });
        await db
            .update(voteTable)
            .set({
                currentContentId: voteContentTable.id,
                withdrawnAt: null,
                retiredAt: null,
                updatedAt: now,
            })
            .from(voteContentTable)
            .where(
                and(
                    eq(voteContentTable.voteId, voteTable.id),
                    inArray(
                        voteContentTable.id,
                        versions.map((v) => v.id),
                    ),
                ),
            );
    }
    const transferredVotes = await db
        .update(voteTable)
        .set({ authorId: verifiedUserId })
        .where(
            and(
                eq(voteTable.authorId, guestUserId),
                inArray(voteTable.opinionId, lockedOpinionIds),
                notExists(
                    db
                        .select({ id: destinationVote.id })
                        .from(destinationVote)
                        .where(
                            and(
                                eq(destinationVote.authorId, verifiedUserId),
                                eq(
                                    destinationVote.opinionId,
                                    voteTable.opinionId,
                                ),
                            ),
                        ),
                ),
            ),
        )
        .returning({ opinionId: voteTable.opinionId });
    const retiredVotes = await db
        .update(voteTable)
        .set({ currentContentId: null, retiredAt: now, updatedAt: now })
        .where(
            and(
                eq(voteTable.authorId, guestUserId),
                inArray(voteTable.opinionId, lockedOpinionIds),
                isNotNull(voteTable.currentContentId),
            ),
        )
        .returning({ opinionId: voteTable.opinionId });

    const surveyQvIds = await reconcilePrivateResponses({
        db,
        guestUserId,
        verifiedUserId,
        now,
    });
    const destinationResponse = alias(
        surveyResponseTable,
        "merge_destination_response",
    );
    await db
        .update(surveyResponseTable)
        .set({ participantId: verifiedUserId })
        .where(
            and(
                eq(surveyResponseTable.participantId, guestUserId),
                sql`${surveyResponseTable.conversationId} = ${lockedScope}`,
                notExists(
                    db
                        .select({ id: destinationResponse.id })
                        .from(destinationResponse)
                        .where(
                            and(
                                eq(
                                    destinationResponse.participantId,
                                    verifiedUserId,
                                ),
                                eq(
                                    destinationResponse.conversationId,
                                    surveyResponseTable.conversationId,
                                ),
                            ),
                        ),
                ),
            ),
        );
    const destinationRanking = alias(
        comparisonResponseTable,
        "merge_destination_ranking",
    );
    await db
        .update(comparisonResponseTable)
        .set({ participantId: verifiedUserId })
        .where(
            and(
                eq(comparisonResponseTable.participantId, guestUserId),
                sql`${comparisonResponseTable.conversationId} = ${lockedScope}`,
                notExists(
                    db
                        .select({ id: destinationRanking.id })
                        .from(destinationRanking)
                        .where(
                            and(
                                eq(
                                    destinationRanking.participantId,
                                    verifiedUserId,
                                ),
                                eq(
                                    destinationRanking.conversationId,
                                    comparisonResponseTable.conversationId,
                                ),
                            ),
                        ),
                ),
            ),
        );

    const qvIds = await mergeQvResponses({
        db,
        guestUserId,
        verifiedUserId,
        now,
    });
    const destinationGathering = alias(
        gatheringResponseTable,
        "merge_destination_gathering",
    );
    for (const table of [
        opinionSubmissionTable,
        prioritizationItemSubmissionTable,
    ]) {
        await db
            .update(table)
            .set({ authorId: verifiedUserId })
            .where(
                and(
                    eq(table.authorId, guestUserId),
                    inArray(table.conversationId, conversationIds),
                ),
            );
    }
    // Keep the destination's single response slot, including a pending first response.
    const destinationSubmission = alias(
        gatheringResponseSubmissionTable,
        "destination_submission",
    );
    const guest = gatheringResponseSubmissionTable;
    await db
        .update(guest)
        .set({ authorId: verifiedUserId })
        .where(
            and(
                eq(guest.authorId, guestUserId),
                inArray(guest.conversationId, conversationIds),
                or(
                    eq(guest.status, "rejected"),
                    and(
                        notExists(
                            db
                                .select({ id: destinationSubmission.id })
                                .from(destinationSubmission)
                                .where(
                                    and(
                                        eq(
                                            destinationSubmission.authorId,
                                            verifiedUserId,
                                        ),
                                        eq(
                                            destinationSubmission.conversationId,
                                            guest.conversationId,
                                        ),
                                        eq(
                                            destinationSubmission.status,
                                            "pending",
                                        ),
                                    ),
                                ),
                        ),
                        notExists(
                            db
                                .select({ id: destinationGathering.id })
                                .from(destinationGathering)
                                .where(
                                    and(
                                        eq(
                                            destinationGathering.authorId,
                                            verifiedUserId,
                                        ),
                                        eq(
                                            destinationGathering.conversationId,
                                            guest.conversationId,
                                        ),
                                        eq(destinationGathering.isSeed, false),
                                        isNull(destinationGathering.deletedAt),
                                    ),
                                ),
                        ),
                    ),
                ),
            ),
        );
    await db
        .update(gatheringResponseTable)
        .set({ authorId: verifiedUserId })
        .where(
            and(
                eq(gatheringResponseTable.authorId, guestUserId),
                inArray(gatheringResponseTable.conversationId, conversationIds),
                // A pending first submission must still be approvable after
                // merge. A transferred pending edit needs its own root.
                notExists(
                    db
                        .select({ id: destinationSubmission.id })
                        .from(destinationSubmission)
                        .where(
                            and(
                                eq(
                                    destinationSubmission.authorId,
                                    verifiedUserId,
                                ),
                                eq(
                                    destinationSubmission.conversationId,
                                    gatheringResponseTable.conversationId,
                                ),
                                eq(destinationSubmission.status, "pending"),
                                isNull(destinationSubmission.baseContentId),
                                isNull(gatheringResponseTable.deletedAt),
                            ),
                        ),
                ),
                notExists(
                    db
                        .select({ id: destinationGathering.id })
                        .from(destinationGathering)
                        .where(
                            and(
                                eq(
                                    destinationGathering.authorId,
                                    verifiedUserId,
                                ),
                                eq(
                                    destinationGathering.conversationId,
                                    gatheringResponseTable.conversationId,
                                ),
                                eq(destinationGathering.isSeed, false),
                                isNull(destinationGathering.deletedAt),
                                isNull(gatheringResponseTable.deletedAt),
                            ),
                        ),
                ),
            ),
        );
    // Only an active destination wins. Withdrawn copies retain amendment eligibility.
    await db
        .update(gatheringResponseTable)
        .set({ accountHiddenAt: now })
        .where(
            and(
                eq(gatheringResponseTable.authorId, guestUserId),
                inArray(gatheringResponseTable.conversationId, conversationIds),
            ),
        );

    await mergeRestrictions({ db, verifiedUserId, guestUserId, now });

    // Gathering can lose its single slot. Never transfer its notice without
    // the corresponding submission/response, or inherit privileged inbox events.
    const ownedDecisions = db
        .select({ id: decision.notificationId })
        .from(decision)
        .where(
            or(
                and(
                    isNull(decision.gatheringResponseSubmissionId),
                    isNull(decision.gatheringResponseContentId),
                ),
                inArray(
                    decision.gatheringResponseSubmissionId,
                    db
                        .select({ id: guest.id })
                        .from(guest)
                        .where(eq(guest.authorId, verifiedUserId)),
                ),
                inArray(
                    decision.gatheringResponseContentId,
                    db
                        .select({ id: gatheringResponseContentTable.id })
                        .from(gatheringResponseContentTable)
                        .innerJoin(
                            gatheringResponseTable,
                            eq(
                                gatheringResponseTable.id,
                                gatheringResponseContentTable.responseId,
                            ),
                        )
                        .where(
                            eq(gatheringResponseTable.authorId, verifiedUserId),
                        ),
                ),
            ),
        );
    const existing = alias(notificationTable, "existing_notice");
    const existingFollowUps = db
        .select({ id: existing.followUpConversationId })
        .from(existing)
        .where(
            and(
                eq(existing.userId, verifiedUserId),
                eq(
                    existing.followUpConversationId,
                    notificationTable.followUpConversationId,
                ),
            ),
        );
    await db
        .update(notificationTable)
        .set({ userId: verifiedUserId })
        .where(
            and(
                eq(notificationTable.userId, guestUserId),
                or(
                    eq(notificationTable.notificationType, "opinion_vote"),
                    and(
                        eq(
                            notificationTable.notificationType,
                            "follow_up_published",
                        ),
                        notExists(existingFollowUps),
                    ),
                    eq(
                        notificationTable.notificationType,
                        "participant_moderation",
                    ),
                    and(
                        eq(
                            notificationTable.notificationType,
                            "contribution_decision",
                        ),
                        inArray(notificationTable.id, ownedDecisions),
                    ),
                ),
            ),
        );

    // Sealed history keeps its original participant, never a replacement account.
    // Retiring the guest must exclude that historical identity just like a
    // capture that observes the already-retired account.
    await setRetainedParticipantAccountHidden({
        db,
        userId: guestUserId,
    });

    await db
        .update(userTable)
        .set({
            isDeleted: true,
            deletedAt: now,
            deletionReason: "guest_merge",
            totalOpinionCount: 0,
            contributionRevision: sql`${userTable.contributionRevision} + 1`,
            updatedAt: now,
        })
        .where(eq(userTable.id, guestUserId));

    await refreshClosedQvLiveInputs({
        db,
        conversationIds: [...new Set([...qvIds, ...surveyQvIds])],
    });
    await reconcileOpinionVoteCounters({
        db,
        opinionIds: [...transferredVotes, ...retiredVotes].map(
            (vote) => vote.opinionId,
        ),
    });
    for (const conversationId of conversationIds) {
        await scheduleAnalysisUpdate({
            db,
            conversationId,
            log,
        });
    }
}
