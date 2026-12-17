import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { z } from "zod";
import {
    analysisSnapshotResultTable as result,
    conversationContentTable as content,
    conversationViewSnapshotTable as view,
    opinionGroupCandidateAssessmentTable as assessment,
    opinionGroupCandidateTable as candidate,
    opinionGroupTable as group,
    opinionGroupVariantTable as variant,
    polisAnalysisCloseGenerationTable as generation,
    polisAnalysisCloseTable as original,
    qvPluralMappingInputTable as pin,
} from "@/shared-backend/schema.js";
import type { Dto } from "@/shared/types/dto.js";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "@/shared/shared.js";

type Disclosed = Exclude<
    z.infer<typeof Dto.qvPluralRanking>["sources"][number],
    { kind: "unavailable" }
>;

/** Re-resolving Auto or the facilitator preference here would silently change
 * the explanation of an already published ranking. Read only the pinned groups. */
export async function loadPluralMappings({
    db,
    batchIds,
}: {
    db: PostgresJsDatabase;
    batchIds: number[];
}) {
    const rows = await db
        .select({
            batchId: pin.batchId,
            conversationId: pin.mappingConversationId,
            viewId: view.id,
            candidateId: candidate.id,
            title: content.title,
            checkpointAt: view.createdAt,
            replacement: view.closeReplacementGeneration,
            originalClose: original.closeId,
            participantCount: view.participantCount,
            groupCount: variant.groupCount,
            key: group.key,
            size: group.numUsers,
        })
        .from(pin)
        .innerJoin(
            view,
            and(
                eq(view.id, pin.viewSnapshotId),
                eq(view.conversationId, pin.mappingConversationId),
            ),
        )
        .leftJoin(
            content,
            and(
                eq(content.id, view.conversationContentId),
                eq(content.conversationId, view.conversationId),
            ),
        )
        .leftJoin(
            original,
            and(
                eq(original.conversationId, view.conversationId),
                eq(original.originalViewSnapshotId, view.id),
            ),
        )
        .leftJoin(
            generation,
            and(
                eq(generation.conversationId, view.conversationId),
                eq(generation.dataGeneration, view.closeReplacementGeneration),
            ),
        )
        .innerJoin(
            result,
            and(
                eq(result.analysisSnapshotId, view.analysisSnapshotId),
                eq(result.opinionGroupSpecId, view.opinionGroupSpecId),
                eq(result.conversationId, view.conversationId),
            ),
        )
        .innerJoin(
            candidate,
            and(
                eq(candidate.snapshotResultId, result.id),
                eq(candidate.id, pin.candidateId),
            ),
        )
        .innerJoin(assessment, eq(assessment.candidateId, candidate.id))
        .innerJoin(variant, eq(variant.id, candidate.opinionGroupVariantId))
        .innerJoin(group, eq(group.candidateId, candidate.id))
        .where(
            and(
                inArray(pin.batchId, batchIds),
                or(
                    and(
                        isNotNull(view.activatedAt),
                        isNull(view.closeReplacementGeneration),
                    ),
                    isNotNull(generation.publishedAt),
                ),
                eq(result.outcome, "success"),
                eq(candidate.outcome, "success"),
                isNull(assessment.hiddenReason),
                isNotNull(assessment.selectionScore),
            ),
        )
        .orderBy(asc(group.key));
    const details = new Map<
        string,
        {
            title: string | null;
            mapping: Required<NonNullable<Disclosed["mapping"]>>;
        }
    >();
    for (const row of rows) {
        const key = mappingKey(row);
        const entry = details.get(key) ?? {
            title: row.title,
            mapping: {
                groupCount: row.groupCount,
                checkpointAt: row.checkpointAt.toISOString(),
                inputMode:
                    row.originalClose !== null || row.replacement !== null
                        ? "closing"
                        : "live",
                participantCount: row.participantCount,
                groups: [],
            },
        };
        entry.mapping.groups.push({ key: row.key, participantCount: row.size });
        details.set(key, entry);
    }
    return (source: MappingPin) => {
        const entry = details.get(mappingKey(source));
        if (!entry || entry.mapping.groups.length !== entry.mapping.groupCount)
            return undefined;
        // Mapping counts are independent from QV coverage. A small remainder
        // could be recovered by subtracting group sizes from the population.
        const { groups, participantCount, ...summary } = entry.mapping;
        const sizes = groups.map((group) => group.participantCount);
        const remainder =
            participantCount - sizes.reduce((sum, size) => sum + size, 0);
        const suppress = [...sizes, remainder].some(
            (size) =>
                size !== 0 && size < PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD,
        );
        return {
            title: entry.title,
            mapping: suppress ? summary : entry.mapping,
        };
    };
}

interface MappingPin {
    batchId: number;
    conversationId: number;
    viewId: number;
    candidateId: number;
}

function mappingKey({
    batchId,
    conversationId,
    viewId,
    candidateId,
}: MappingPin) {
    return [batchId, conversationId, viewId, candidateId].join(":");
}
