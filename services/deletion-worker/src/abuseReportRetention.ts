import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  abuseEvidenceTable as evidence,
  abuseReportActionTable as action,
  abuseReportRequestTable as attempt,
  abuseReportSiteReviewTable as site,
  abuseReportTable as report,
  facilitatorReportReviewTable as review,
} from "@/shared-backend/schema.js";

// The site row is the serialization point for holds. Never infer closure
// from a facilitator action, a deleted target, or a reporter leaving Agora.
export async function expireAbuseReports(db: PostgresJsDatabase) {
  await db.transaction(async (tx) => {
    // Use PostgreSQL's clock and calendar-month arithmetic for both cutoffs.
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
