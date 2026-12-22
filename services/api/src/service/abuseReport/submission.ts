import { createHash, randomUUID } from "node:crypto";
import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    getPrimaryDatabase,
    type PostgresTransaction,
} from "@/shared-backend/db.js";
import {
    abuseReportTable as report,
    abuseReportRequestTable as attempt,
    facilitatorReportReviewTable as review,
    abuseReportSiteReviewTable as site,
    abuseEvidenceTable as evidence,
    userTable,
    opinionTable,
    opinionContentTable,
    conversationTable,
} from "@/shared-backend/schema.js";
import type {
    reportReceipt,
    submitAbuseReport,
} from "@/shared/types/abuse-report.js";
import type { UserReportReason } from "@/shared/types/zod.js";
import { resolveReportTarget, type Presentation } from "./targets.js";
import { rateLimitError } from "../rateLimitError.js";

type Submission = z.infer<typeof submitAbuseReport>;
type Receipt = z.infer<typeof reportReceipt>;
export interface Viewer {
    db: PostgresJsDatabase;
    userId: string;
}
const selection = {
    reportSlugId: report.slugId,
    reason: report.reason,
    createdAt: report.createdAt,
    siteStatus: report.siteStatus,
    facilitatorStatus: review.status,
    opinionId: report.opinionId,
    responseId: report.responseId,
    itemId: report.itemId,
    conversationId: report.conversationId,
    organizationId: report.organizationId,
    projectId: report.projectId,
};
function receipt(
    row: Pick<
        typeof report.$inferSelect,
        | "reason"
        | "createdAt"
        | "siteStatus"
        | "opinionId"
        | "responseId"
        | "itemId"
        | "conversationId"
        | "organizationId"
        | "projectId"
    > & {
        reportSlugId: string;
        facilitatorStatus: typeof review.$inferSelect.status | null;
    },
): Receipt {
    return {
        reportSlugId: row.reportSlugId,
        createdAt: row.createdAt.toISOString(),
        reason: row.reason,
        siteStatus: row.siteStatus,
        facilitatorStatus: row.facilitatorStatus ?? undefined,
        kind: row.opinionId
            ? "opinion"
            : row.itemId
              ? "prioritizationItem"
              : row.responseId
                ? "gatheringResponse"
                : row.projectId
                  ? "project"
                  : row.organizationId
                    ? "organization"
                    : row.conversationId
                      ? "conversation"
                      : "user",
    };
}
async function findReceipt({
    tx,
    userId,
    slugId,
    fingerprint,
}: {
    tx: PostgresTransaction;
    userId: string;
    slugId: string;
    fingerprint?: string;
}) {
    const row = (
        await tx
            .select({ ...selection, fingerprint: attempt.fingerprint })
            .from(attempt)
            .innerJoin(report, eq(report.id, attempt.reportId))
            .leftJoin(review, eq(review.reportId, report.id))
            .where(
                and(
                    eq(attempt.slugId, slugId),
                    eq(report.reporterUserId, userId),
                ),
            )
    ).at(0);
    if (!row) return undefined;
    if (fingerprint && row.fingerprint !== fingerprint)
        throw httpErrors.conflict("Report reference reused");
    return receipt(row);
}

export async function readReportOutcome({
    db,
    userId,
    slugId,
}: Viewer & { slugId: string }) {
    const result = await getPrimaryDatabase(db).transaction(
        async (tx) => await findReceipt({ tx, userId, slugId }),
    );
    return result
        ? ({ status: "received", receipt: result } as const)
        : ({ status: "unconfirmed" } as const);
}

export async function myReports({
    db,
    userId,
    before,
    slugId,
}: Viewer & { before?: string; slugId?: string }) {
    const primary = getPrimaryDatabase(db);
    const mine = eq(report.reporterUserId, userId);
    const cursor = before
        ? (
              await primary
                  .select({ id: report.id })
                  .from(report)
                  .where(and(mine, eq(report.slugId, before)))
          ).at(0)
        : undefined;
    if (before && !cursor) throw httpErrors.notFound();
    const rows = await primary
        .select(selection)
        .from(report)
        .leftJoin(review, eq(review.reportId, report.id))
        .where(
            and(
                mine,
                cursor ? lt(report.id, cursor.id) : undefined,
                slugId ? eq(report.slugId, slugId) : undefined,
            ),
        )
        .orderBy(desc(report.id))
        .limit(31);
    return {
        reports: rows.slice(0, 30).map(receipt),
        next: rows.length > 30 ? rows[29]?.reportSlugId : undefined,
    };
}

function targetPredicate(
    key: Awaited<ReturnType<typeof resolveReportTarget>>["key"],
) {
    if (key.opinionId) return eq(report.opinionId, key.opinionId);
    if (key.responseId) return eq(report.responseId, key.responseId);
    if (key.itemId) return eq(report.itemId, key.itemId);
    if (key.projectId) return eq(report.projectId, key.projectId);
    if (key.conversationId)
        return eq(report.conversationId, key.conversationId);
    if (key.organizationId)
        return eq(report.organizationId, key.organizationId);
    if (key.reportedUserId)
        return eq(report.reportedUserId, key.reportedUserId);
    throw httpErrors.notFound();
}

export async function submitReport({
    db,
    userId,
    request,
    presentation,
}: Viewer & { request: Submission; presentation: Presentation }) {
    const { reportSlugId, reason, explanation, target } = request;
    if (
        (reason === "other" && !explanation) ||
        (reason === "facilitator_misconduct" &&
            target.kind !== "conversation" &&
            target.kind !== "projectConversation")
    )
        throw httpErrors.badRequest("Invalid report reason");
    const fingerprint = createHash("sha256")
        .update(JSON.stringify(request))
        .digest("hex");
    return await getPrimaryDatabase(db).transaction(async (tx) => {
        // Serialize duplicate and budget checks per reporter, including different devices.
        const account = (
            await tx
                .select({ id: userTable.id })
                .from(userTable)
                .where(
                    and(
                        eq(userTable.id, userId),
                        eq(userTable.isDeleted, false),
                        isNull(userTable.authRestrictedAt),
                    ),
                )
                .for("no key update")
        ).at(0);
        if (!account) throw httpErrors.forbidden();
        const previous = await findReceipt({
            tx,
            userId,
            slugId: reportSlugId,
            fingerprint,
        });
        if (previous) return previous;
        const hourlyRequestLimit = 60;
        const mine = eq(report.reporterUserId, userId);
        const blocked = (
            await tx
                .select({
                    retryAfterSeconds: sql<number>`extract(epoch from
                    ${attempt.createdAt} + interval '1 hour' - statement_timestamp())`.mapWith(
                        Number,
                    ),
                })
                .from(report)
                .innerJoin(attempt, eq(attempt.reportId, report.id))
                .where(
                    and(
                        mine,
                        gt(attempt.createdAt, sql`now() - interval '1 hour'`),
                    ),
                )
                .orderBy(desc(attempt.createdAt))
                .offset(hourlyRequestLimit - 1)
                .limit(1)
        ).at(0);
        if (blocked) throw rateLimitError(blocked);
        const resolved = await resolveReportTarget({
            tx,
            target,
            userId,
            presentation,
        });
        const { key, field, sourceVersion } = resolved;
        const snapshot = {
            version: 1,
            language: presentation.displayLanguage,
            source: resolved.evidence,
            reportedDisplay: request.displayedText,
        };
        const existing = (
            await tx
                .select({ id: report.id })
                .from(report)
                .innerJoin(evidence, eq(evidence.reportId, report.id))
                .leftJoin(review, eq(review.reportId, report.id))
                .where(
                    and(
                        mine,
                        targetPredicate(key),
                        eq(report.targetField, field),
                        eq(report.reason, reason),
                        explanation
                            ? eq(report.explanation, explanation)
                            : isNull(report.explanation),
                        resolved.mediaAssetId
                            ? eq(evidence.mediaAssetId, resolved.mediaAssetId)
                            : isNull(evidence.mediaAssetId),
                        isNull(review.reviewedAt),
                        // A translated rendering or a mutable organization profile
                        // can change without a new source version.
                        eq(evidence.snapshot, snapshot),
                        sourceVersion
                            ? eq(report.sourceVersion, sourceVersion)
                            : isNull(report.sourceVersion),
                        isNull(report.legacyReference),
                        isNull(report.siteResolvedAt),
                        gt(report.createdAt, sql`now() - interval '24 hours'`),
                    ),
                )
                .limit(1)
        ).at(0);
        let reportId = existing?.id;
        if (!reportId) {
            const saved = (
                await tx
                    .insert(report)
                    .values({
                        ...key,
                        reporterUserId: userId,
                        slugId: reportSlugId,
                        sourceVersion,
                        targetField: field,
                        reason,
                        explanation,
                    })
                    .onConflictDoNothing()
                    .returning({ id: report.id })
            ).at(0);
            if (!saved) throw httpErrors.conflict("Report reference reused");
            reportId = saved.id;
            await tx.insert(site).values({ reportId });
            await tx.insert(evidence).values({
                reportId,
                mediaAssetId: resolved.mediaAssetId,
                snapshot,
            });
            if (key.opinionId || key.responseId || key.itemId)
                await tx.insert(review).values({ reportId });
        }
        const inserted = await tx
            .insert(attempt)
            .values({ slugId: reportSlugId, reportId, fingerprint })
            .onConflictDoNothing()
            .returning();
        if (!inserted.length)
            throw httpErrors.conflict("Report reference reused");
        const result = await findReceipt({ tx, userId, slugId: reportSlugId });
        if (!result) throw httpErrors.internalServerError();
        return result;
    });
}

export async function legacyReport({
    db,
    userId,
    presentation,
    body,
}: Viewer & {
    presentation: Presentation;
    body: { reportReason: UserReportReason; reportExplanation?: string } & (
        | { conversationSlugId: string }
        | { opinionSlugId: string }
    );
}) {
    let target: Submission["target"];
    if ("opinionSlugId" in body) {
        const source = (
            await getPrimaryDatabase(db)
                .select({
                    conversationSlugId: conversationTable.slugId,
                    sourceVersion: opinionContentTable.publicId,
                })
                .from(opinionTable)
                .innerJoin(
                    opinionContentTable,
                    eq(opinionContentTable.id, opinionTable.currentContentId),
                )
                .innerJoin(
                    conversationTable,
                    eq(conversationTable.id, opinionTable.conversationId),
                )
                .where(eq(opinionTable.slugId, body.opinionSlugId))
        ).at(0);
        if (!source) throw httpErrors.notFound();
        target = {
            kind: "opinion",
            opinionSlugId: body.opinionSlugId,
            ...source,
        };
    } else
        target = {
            kind: "conversation",
            conversationSlugId: body.conversationSlugId,
        };
    const reason =
        body.reportReason === "antisocial"
            ? "harassment"
            : body.reportReason === "sexual"
              ? "inappropriate"
              : body.reportReason;
    const explanation = body.reportExplanation?.trim();
    await submitReport({
        db,
        userId,
        presentation,
        request: {
            reportSlugId: randomUUID(),
            target,
            reason,
            explanation: explanation === "" ? undefined : explanation,
        },
    });
}
