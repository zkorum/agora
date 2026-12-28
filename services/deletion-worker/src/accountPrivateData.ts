import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { unlinkAccountSharedProvenance } from "@/shared-backend/deletionProvenance.js";
import {
  abuseReportTable as report,
  abuseReportActionTable as action,
  activitySurveySaveTable,
  authAttemptEmailTable,
  authAttemptPhoneTable,
  comparisonItemModerationTable,
  conversationEmailUpdateActionTokenTable as token,
  conversationEmailUpdateDeliveryAttemptTable as attempt,
  conversationEmailUpdateDeliveryTable as delivery,
  conversationEmailUpdateRecipientTable as recipient,
  conversationEmailUpdateScopeSafetyBlockTable as safety,
  conversationEmailUpdateTable as update,
  conversationEmailUpdateUserComplaintSuppressionTable as complaint,
  conversationEmailUpdateUserConversationPreferenceTable as conversationPreference,
  conversationEmailUpdateUserGlobalSettingTable,
  conversationEmailUpdateUserProjectPreferenceTable as projectPreference,
  conversationExportArtifactTable as artifact,
  conversationExportGenerationTable as generation,
  conversationExportObjectTable as object,
  conversationExportRequestTable as request,
  conversationImportTable as imported,
  deviceTable as device,
  emailTable,
  eventTicketTable as ticket,
  facilitatorReportReviewTable as review,
  gatheringModerationTable,
  gatheringResponseSubmissionTable,
  guestSignInTable as guest,
  mappingSetupSaveTable,
  mediaAssetTable as media,
  inboxReceiptTable,
  inboxEventTable,
  notificationContributionDecisionTable,
  notificationExportTable,
  notificationImportTable,
  notificationNewOpinionTable as published,
  notificationOpinionVoteTable,
  notificationTable as notification,
  opinionSubmissionTable,
  organizationInvitationTable as invitation,
  organizationMembershipAllProjectCapabilityTable,
  organizationMembershipCapabilityTable,
  organizationMembershipTable as membership,
  organizationTable as organization,
  phoneTable,
  prioritizationItemSubmissionTable,
  projectOwnerPreferenceTable,
  retiredDeviceKeyTable as retired,
  signupOutcomeTable,
  userDisplayLanguageTable,
  userSpokenLanguagesTable,
  zkPassportTable,
} from "@/shared-backend/schema.js";
import type { Page } from "./accountPurge.js";

export async function eraseNotifications({ db, userId, limit }: Page) {
  await db.delete(inboxEventTable).where(eq(inboxEventTable.userId, userId));
  await db.delete(inboxReceiptTable).where(eq(inboxReceiptTable.userId, userId));
  const rows = await db
    .select({ id: notification.id })
    .from(notification)
    .where(
      or(
        eq(notification.userId, userId),
        inArray(
          notification.id,
          db
            .select({ id: published.notificationId })
            .from(published)
            .where(eq(published.authorId, userId))
        )
      )
    )
    .orderBy(notification.id)
    .limit(limit)
    .for("update");
  if (!rows.length) return false;
  const ids = rows.map((r) => r.id);
  for (const table of [
    published,
    notificationOpinionVoteTable,
    notificationExportTable,
    notificationImportTable,
    notificationContributionDecisionTable,
  ]) {
    await db.delete(table).where(inArray(table.notificationId, ids));
  }
  await db.delete(notification).where(inArray(notification.id, ids));
  return true;
}

async function detachDeliveries({ db, userId, limit }: Page) {
  const rows = await db
    .select({ id: recipient.id, status: recipient.status })
    .from(recipient)
    .where(eq(recipient.userId, userId))
    .orderBy(recipient.id)
    .limit(limit)
    .for("update");
  if (!rows.length) return false;
  const ids = rows.map((r) => r.id);
  if (rows.some((r) => r.status === "claimed" || r.status === "attempting")) {
    throw new Error("Delivery in flight");
  }
  // Let the delivery worker aggregate skips and reconcile any late SES result.
  await db
    .update(recipient)
    .set({
      status: "skipped",
      skipReason: "account_ineligible",
      skippedAt: sql`now()`,
      nextAttemptAt: null,
      failureCode: null,
      failureDetails: null,
    })
    .where(and(inArray(recipient.id, ids), inArray(recipient.status, ["pending", "retry_wait"])));
  const attempts = db
    .select({ id: attempt.publicId })
    .from(attempt)
    .where(inArray(attempt.recipientId, ids));
  await db.delete(token).where(inArray(token.attemptPublicId, attempts));
  await db
    .update(attempt)
    .set({ emailCredentialId: null, emailSnapshot: null })
    .where(inArray(attempt.recipientId, ids));
  await db
    .update(recipient)
    .set({
      userId: null,
      materializedEmailCredentialId: null,
      materializedEmailSnapshot: null,
      displayLanguage: null,
    })
    .where(inArray(recipient.id, ids));
  return true;
}

async function detachExports({ db, userId, limit }: Page) {
  // A cancelled or expired request may still say "processing". The native
  // generation owns its lease and must observe cancellation before detachment.
  const cancelled = await db
    .update(request)
    .set({
      deletedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      inArray(
        request.id,
        db
          .select({ id: request.id })
          .from(request)
          .where(
            and(
              eq(request.userId, userId),
              eq(request.status, "processing"),
              isNull(request.deletedAt)
            )
          )
          .limit(limit)
      )
    );
  if (cancelled.count) return true;
  const drained = db
    .select({ id: request.id })
    .from(request)
    .innerJoin(generation, eq(generation.id, request.generationId))
    .where(
      and(
        eq(request.userId, userId),
        eq(request.status, "processing"),
        or(isNull(generation.format), inArray(generation.status, ["completed", "failed"]))
      )
    )
    .limit(limit);
  await db
    .update(request)
    .set({ status: "failed", failureReason: "snapshot_deleted" })
    .where(inArray(request.id, drained));
  const requests = db
    .select({ id: request.id })
    .from(request)
    .where(and(eq(request.userId, userId), ne(request.status, "processing")))
    .limit(limit);
  const detached = await db
    .update(request)
    .set({
      userId: null,
      deletedAt: sql`coalesce(${request.deletedAt}, now())`,
    })
    .where(inArray(request.id, requests));
  if (detached.count) return true;
  const subjects = await db
    .select({ id: artifact.id, key: artifact.s3Key, status: artifact.status })
    .from(artifact)
    .where(eq(artifact.subjectUserId, userId))
    .limit(limit)
    .for("update");
  if (subjects.length) {
    if (subjects.some((subject) => subject.status === "processing" || subject.status === "queued"))
      throw new Error("Export in flight");
    const ids = subjects.map((subject) => subject.id);
    // The export cleaner owns S3 deletion. Do not lose the last object locator.
    const objects = await db
      .select({ artifactId: object.artifactId, key: object.s3Key, removed: object.objectDeletedAt })
      .from(object)
      .where(inArray(object.artifactId, ids));
    if (
      objects.some((o) => o.removed === null) ||
      subjects.some(
        (subject) =>
          subject.key !== null &&
          !objects.some((o) => o.artifactId === subject.id && o.key === subject.key)
      )
    ) {
      throw new Error("Export cleanup outstanding");
    }
    await db
      .update(artifact)
      .set({ subjectUserId: null, subjectPurged: true, s3Key: null })
      .where(inArray(artifact.id, ids));
    return true;
  }
  if (
    (await db.select({ id: request.id }).from(request).where(eq(request.userId, userId)).limit(1))
      .length
  ) {
    throw new Error("Export request in flight");
  }
  return false;
}

export async function detachProvenance(page: Page) {
  const { db, userId, limit } = page;
  const cursors = await db
    .select({ id: delivery.id, status: delivery.status })
    .from(delivery)
    .where(eq(delivery.materializationCursorUserId, userId))
    .orderBy(delivery.id)
    .limit(limit)
    .for("update");
  if (cursors.some((row) => row.status === "preparing")) {
    throw new Error("Email audience materialization in progress");
  }
  if (cursors.length) {
    await db
      .update(delivery)
      .set({ materializationCursorUserId: null })
      .where(inArray(delivery.id, cursors.map((row) => row.id)));
    return true;
  }
  if ((await detachDeliveries(page)) || (await detachExports(page))) return true;
  const sending = await db
    .select({ id: delivery.id })
    .from(delivery)
    .innerJoin(update, eq(update.id, delivery.updateId))
    .where(
      and(
        eq(update.createdByUserId, userId),
        inArray(delivery.status, ["preparing", "queued", "sending", "stopping"])
      )
    )
    .limit(1);
  if (sending.length) throw new Error("Sender safety checks still required");
  await db
    .update(organization)
    .set({ autoProvisionedForUserId: null, autoProvisionedUserPurged: true })
    .where(eq(organization.autoProvisionedForUserId, userId));
  const changes = [
    db
      .update(ticket)
      .set({ userId: null, providerMetadata: null })
      .where(
        inArray(
          ticket.id,
          db
            .select({ id: ticket.id })
            .from(ticket)
            .where(and(eq(ticket.userId, userId), eq(ticket.isDeleted, true)))
            .limit(limit)
        )
      ),
    db
      .update(media)
      .set({ uploadedByUserId: null, uploaderPurged: true })
      .where(
        inArray(
          media.id,
          db
            .select({ id: media.id })
            .from(media)
            .where(eq(media.uploadedByUserId, userId))
            .limit(limit)
        )
      ),
    db
      .update(report)
      .set({ reporterUserId: null })
      .where(
        inArray(
          report.id,
          db
            .select({ id: report.id })
            .from(report)
            .where(eq(report.reporterUserId, userId))
            .limit(limit)
        )
      ),
    db
      .update(report)
      .set({ reportedUserId: null, reportedUserPurged: true })
      .where(
        inArray(
          report.id,
          db
            .select({ id: report.id })
            .from(report)
            .where(eq(report.reportedUserId, userId))
            .limit(limit)
        )
      ),
    db
      .update(review)
      .set({ reviewedByUserId: null })
      .where(
        inArray(
          review.reportId,
          db
            .select({ id: review.reportId })
            .from(review)
            .where(eq(review.reviewedByUserId, userId))
            .limit(limit)
        )
      ),
    db
      .update(action)
      .set({ userId: null, actorPurged: true })
      .where(
        and(
          eq(action.userId, userId),
          inArray(
            action.reportId,
            db
              .select({ id: action.reportId })
              .from(action)
              .where(eq(action.userId, userId))
              .limit(limit)
          )
        )
      ),
    db
      .update(complaint)
      .set({ userId: null, userPurged: true })
      .where(
        inArray(
          complaint.id,
          db
            .select({ id: complaint.id })
            .from(complaint)
            .where(eq(complaint.userId, userId))
            .limit(limit)
        )
      ),
    db
      .update(safety)
      .set({ facilitatorUserId: null, facilitatorPurged: true })
      .where(
        inArray(
          safety.id,
          db
            .select({ id: safety.id })
            .from(safety)
            .where(eq(safety.facilitatorUserId, userId))
            .limit(limit)
        )
      ),
    db.delete(imported).where(
      inArray(
        imported.id,
        db
          .select({ id: imported.id })
          .from(imported)
          .where(
            and(
              eq(imported.userId, userId),
              isNull(imported.conversationId),
              eq(imported.status, "failed")
            )
          )
          .limit(limit)
      )
    ),
    db
      .update(imported)
      .set({ csvFileMetadata: null })
      .where(
        inArray(
          imported.id,
          db
            .select({ id: imported.id })
            .from(imported)
            .where(and(eq(imported.userId, userId), isNotNull(imported.csvFileMetadata)))
            .limit(limit)
        )
      ),
  ];
  for (const change of changes) if ((await change).count >= limit) return true;
  for (const table of [
    opinionSubmissionTable,
    prioritizationItemSubmissionTable,
    gatheringResponseSubmissionTable,
  ]) {
    const rows = await db
      .update(table)
      .set({ reviewedByUserId: null, reviewerPurged: true })
      .where(
        inArray(
          table.id,
          db
            .select({ id: table.id })
            .from(table)
            .where(eq(table.reviewedByUserId, userId))
            .limit(limit)
        )
      );
    if (rows.count >= limit) return true;
  }
  for (const table of [comparisonItemModerationTable, gatheringModerationTable]) {
    const rows = await db
      .update(table)
      .set({ moderatorId: null })
      .where(
        inArray(
          table.id,
          db.select({ id: table.id }).from(table).where(eq(table.moderatorId, userId)).limit(limit)
        )
      );
    if (rows.count >= limit) return true;
  }
  const progress = await unlinkAccountSharedProvenance(page);
  if (progress.status === "blocked") throw new Error(progress.reason);
  return progress.updated > 0;
}

export async function erasePrivateData(page: Page) {
  const { db, userId, limit } = page;
  if (await eraseNotifications(page)) return true;
  const members = db
    .select({ id: membership.id })
    .from(membership)
    .where(and(eq(membership.userId, userId), isNotNull(membership.deletedAt)))
    .orderBy(membership.id)
    .limit(limit);
  await db
    .update(invitation)
    .set({
      acceptedEmailId: null,
      acceptedMembershipId: null,
      recipientPurged: true,
    })
    .where(inArray(invitation.acceptedMembershipId, members));
  for (const table of [
    organizationMembershipCapabilityTable,
    organizationMembershipAllProjectCapabilityTable,
  ]) {
    await db.delete(table).where(inArray(table.organizationMembershipId, members));
  }
  if ((await db.delete(membership).where(inArray(membership.id, members))).count) return true;
  // Lock only keys still bound to this account. Guest sign-in may have
  // transferred the proving device to the verified destination.
  const keys = await db
    .select({ didWrite: device.didWrite })
    .from(device)
    .where(eq(device.userId, userId))
    .orderBy(device.didWrite)
    .limit(limit)
    .for("update");
  const devices = keys.map((key) => key.didWrite);
  // An upsert can replace a pending proof on the same DID. Recheck ownership
  // on the target row after any lock wait, not just in the page subquery.
  const relatedReview = or(
    eq(guest.userId, userId),
    eq(guest.guestUserId, userId),
    inArray(guest.didWrite, devices)
  );
  const reviews = db.select({ id: guest.didWrite }).from(guest).where(relatedReview).limit(limit);
  const removed = await db
    .delete(guest)
    .where(and(relatedReview, inArray(guest.didWrite, reviews)));
  if (removed.count >= limit) return true;
  for (const table of [authAttemptEmailTable, authAttemptPhoneTable]) {
    const relatedAttempt = or(eq(table.userId, userId), inArray(table.didWrite, devices));
    const attempts = db
      .select({ id: table.didWrite })
      .from(table)
      .where(relatedAttempt)
      .limit(limit);
    const cleared = await db
      .delete(table)
      .where(and(relatedAttempt, inArray(table.didWrite, attempts)));
    if (cleared.count >= limit) return true;
  }
  if (keys.length) {
    await db.insert(retired).values(keys).onConflictDoNothing();
    await db.delete(device).where(inArray(device.didWrite, devices));
    return true;
  }
  for (const table of [emailTable, phoneTable, zkPassportTable]) {
    const ids = db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.isDeleted, true)))
      .limit(limit);
    if ((await db.delete(table).where(inArray(table.id, ids))).count >= limit) return true;
  }
  for (const table of [activitySurveySaveTable, mappingSetupSaveTable]) {
    const ids = db
      .select({ id: table.saveId })
      .from(table)
      .where(eq(table.userId, userId))
      .limit(limit);
    if ((await db.delete(table).where(inArray(table.saveId, ids))).count >= limit) return true;
  }
  for (const table of [projectPreference, conversationPreference]) {
    const scope = "projectId" in table ? table.projectId : table.conversationId;
    const ids = db.select({ id: scope }).from(table).where(eq(table.userId, userId)).limit(limit);
    if (
      (await db.delete(table).where(and(eq(table.userId, userId), inArray(scope, ids)))).count >=
      limit
    )
      return true;
  }
  for (const table of [
    userDisplayLanguageTable,
    userSpokenLanguagesTable,
    projectOwnerPreferenceTable,
    signupOutcomeTable,
    conversationEmailUpdateUserGlobalSettingTable,
  ]) {
    await db.delete(table).where(eq(table.userId, userId));
  }
  return false;
}
