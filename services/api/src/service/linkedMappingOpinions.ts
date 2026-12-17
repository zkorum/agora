import { httpErrors } from "@fastify/sensible";
import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { PostgresTransaction } from "@/shared-backend/db.js";
import { currentOpinionSourceCondition } from "@/shared-backend/opinionEligibility.js";
import {
    analysisSnapshotOpinionTable as snapshotOpinion,
    opinionContentTable,
    opinionGroupCandidateOpinionMetricsTable as metrics,
    opinionModerationTable,
    opinionTable,
    userTable,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { getSelectedOpinionGroupCandidate } from "./opinionGroupAnalysis.js";

/** The picker and draft selection must use the same current, copyable versions. */
export function eligibleMappingOpinions({
    tx,
    conversationId,
}: {
    tx: PostgresTransaction;
    conversationId: number;
}) {
    return tx
        .select({
            id: opinionContentTable.opinionId,
            isSeed: opinionTable.isSeed,
            opinionSlugId: opinionTable.slugId,
            contentId: opinionContentTable.id,
            sourceVersion: opinionContentTable.publicId,
            content: opinionContentTable.content,
        })
        .from(opinionTable)
        .innerJoin(
            opinionContentTable,
            and(
                eq(opinionContentTable.id, opinionTable.currentContentId),
                eq(opinionContentTable.opinionId, opinionTable.id),
            ),
        )
        .leftJoin(userTable, eq(userTable.id, opinionTable.authorId))
        .leftJoin(
            opinionModerationTable,
            and(
                eq(opinionModerationTable.opinionId, opinionTable.id),
                isNull(opinionModerationTable.deletedAt),
            ),
        )
        .where(
            and(
                eq(opinionTable.conversationId, conversationId),
                currentOpinionSourceCondition(),
                isNull(opinionModerationTable.id),
            ),
        )
        .as("eligible_mapping_opinions");
}

/** Read inside the transaction that authorized the draft and source. */
export async function readLinkedMappingOpinions({
    tx,
    conversationId,
    after,
    limit,
}: {
    tx: PostgresTransaction;
    conversationId: number;
} & Pick<
    z.infer<typeof Dto.listLinkedMappingOpinionsRequest>,
    "after" | "limit"
>): Promise<z.infer<typeof Dto.listLinkedMappingOpinionsResponse>> {
    const candidate = await getSelectedOpinionGroupCandidate({
        db: tx,
        conversationId,
    });
    const candidateId = candidate?.candidateId ?? null;
    if (after !== undefined && after.candidateId !== candidateId)
        throw httpErrors.conflict(
            "Mapping analysis changed; restart the opinion list",
        );

    // A score describes the wording in this analysis, not a subsequent edit.
    const scoredVersions = tx
        .select({
            opinionId: snapshotOpinion.opinionId,
            contentId: snapshotOpinion.opinionContentId,
            agreement: metrics.groupAwareConsensusAgree,
        })
        .from(metrics)
        .innerJoin(
            snapshotOpinion,
            eq(snapshotOpinion.id, metrics.analysisSnapshotOpinionId),
        )
        .where(
            candidate === undefined
                ? sql`false`
                : and(
                      eq(metrics.candidateId, candidate.candidateId),
                      eq(
                          snapshotOpinion.analysisSnapshotId,
                          candidate.snapshotId,
                      ),
                  ),
        )
        .as("scored_versions");
    const eligible = eligibleMappingOpinions({ tx, conversationId });
    const score = scoredVersions.agreement;
    function afterCursor() {
        if (after === undefined) return undefined;
        const olderOpinion = lt(eligible.id, after.opinionId);
        if (after.agreement === null) return and(isNull(score), olderOpinion);
        // Match PostgreSQL REAL precision, including subnormal cursor inputs.
        const agreement = Math.fround(after.agreement);
        return or(
            isNull(score),
            lt(score, agreement),
            and(eq(score, agreement), olderOpinion),
        );
    }
    const rows = await tx
        .select({
            opinionId: eligible.id,
            opinionSlugId: eligible.opinionSlugId,
            sourceVersion: eligible.sourceVersion,
            content: eligible.content,
            agreement: score,
        })
        .from(eligible)
        .leftJoin(
            scoredVersions,
            and(
                eq(scoredVersions.opinionId, eligible.id),
                eq(scoredVersions.contentId, eligible.contentId),
            ),
        )
        .where(afterCursor())
        .orderBy(isNull(score), desc(score), desc(eligible.id))
        .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
        opinions: page.map(({ opinionSlugId, sourceVersion, content }) => ({
            opinionSlugId,
            sourceVersion,
            content,
        })),
        next:
            rows.length > limit && last !== undefined
                ? {
                      candidateId,
                      agreement: last.agreement,
                      opinionId: last.opinionId,
                  }
                : undefined,
    };
}
