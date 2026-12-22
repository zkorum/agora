import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  abuseEvidenceTable as evidence,
  abuseReportActionTable as action,
  abuseReportRequestTable as attempt,
  abuseReportSiteReviewTable as site,
  abuseReportTable as report,
  conversationTable as activity,
  facilitatorReportReviewTable as review,
  gatheringResponseTable as response,
  opinionTable as opinion,
  projectTable as project,
  rankingItemTable as item,
} from "@/shared-backend/schema.js";

export async function expireAbuseReports(db: PostgresJsDatabase) {
  await db.transaction(async (tx) => {
    const unavailable = tx
      .select({
        reportId: review.reportId,
        unavailableAt: sql<Date>`least(${activity.deletedAt}, ${project.deletedAt})`
          .as("unavailable_at"),
      })
      .from(review)
      .innerJoin(report, eq(report.id, review.reportId))
      .innerJoin(site, eq(site.reportId, report.id))
      .leftJoin(opinion, eq(opinion.id, report.opinionId))
      .leftJoin(response, eq(response.id, report.responseId))
      .leftJoin(item, eq(item.id, report.itemId))
      .innerJoin(
        activity,
        eq(activity.id, sql`coalesce(${opinion.conversationId},
          ${response.conversationId}, ${item.conversationId})`)
      )
      .innerJoin(project, eq(project.id, activity.projectId))
      .where(and(
        eq(review.status, "open"),
        isNull(site.holdReference),
        or(isNotNull(activity.deletedAt), isNotNull(project.deletedAt))
      ))
      .orderBy(review.reportId)
      .limit(100)
      .for("update", { of: [site, review], skipLocked: true })
      .as("unavailable");
    await tx
      .update(review)
      .set({
        status: "unavailable",
        reviewedAt: sql`${unavailable.unavailableAt}`,
        decisionSlugId: sql`gen_random_uuid()`,
      })
      .from(unavailable)
      .where(and(eq(review.reportId, unavailable.reportId), eq(review.status, "open")));

    const closedAt = sql`greatest(${report.siteResolvedAt}, ${review.reviewedAt})`;
    const auditDue = sql<boolean>`${closedAt} + interval '12 months' <= now() and
      (${site.restrictionEndsAt} is null or ${site.restrictionEndsAt} <= now())`;
    const rows = await tx
      .select({ id: report.id, auditDue })
      .from(site)
      .innerJoin(report, eq(report.id, site.reportId))
      .leftJoin(review, eq(review.reportId, report.id))
      .leftJoin(evidence, eq(evidence.reportId, report.id))
      .where(
        and(
          isNull(site.holdReference),
          isNotNull(report.siteResolvedAt),
          inArray(report.siteStatus, ["action", "closed"]),
          or(isNull(review.reportId), isNotNull(review.reviewedAt)),
          or(
            auditDue,
            and(
              lte(closedAt, sql`now() - interval '180 days'`),
              or(
                // Migrated reports can have an explanation but no evidence row.
                isNotNull(report.explanation),
                and(isNotNull(evidence.reportId), isNull(evidence.releasedAt))
              )
            )
          )
        )
      )
      .orderBy(report.id)
      .limit(100)
      .for("update", { of: [site, report], skipLocked: true });
    const release = rows.filter((row) => !row.auditDue).map((row) => row.id);
    if (release.length) {
      await tx
        .update(evidence)
        .set({ snapshot: {}, mediaAssetId: null, releasedAt: sql`now()` })
        .where(inArray(evidence.reportId, release));
      await tx
        .update(report)
        .set({ explanation: null })
        .where(inArray(report.id, release));
    }
    const expired = rows.filter((row) => row.auditDue).map((row) => row.id);
    if (!expired.length) return;
    for (const table of [action, attempt, evidence, review, site]) {
      await tx.delete(table).where(inArray(table.reportId, expired));
    }
    await tx.delete(report).where(inArray(report.id, expired));
  });
}
