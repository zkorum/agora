import { sql } from "drizzle-orm";
import {
    analysisSnapshotOpinionTable as opinion,
    opinionGroupCandidateOpinionMetricsTable as metrics,
} from "@/shared-backend/schema.js";
import type { AnalysisFrameOpinionListKind } from "@/shared/types/dto.js";

export const mappingVoteCount =
    sql<number>`(${opinion.numAgrees} + ${opinion.numDisagrees} + ${opinion.numPasses})`.mapWith(
        Number,
    );

export function getAnalysisFrameOpinionListScoreSql({
    kind,
    conversationParticipantCount,
}: {
    kind: AnalysisFrameOpinionListKind;
    conversationParticipantCount: number;
}) {
    const metric = {
        agreements: metrics.groupAwareConsensusAgree,
        disagreements: metrics.groupAwareConsensusDisagree,
        divisive: metrics.divisiveness,
    }[kind];
    const votes = sql`${mappingVoteCount}::double precision`;
    const smoothing = conversationParticipantCount * 0.1;
    return sql<number>`coalesce(${metric}, 0) * (${votes} / greatest(${votes} + ${smoothing}, 1.0))`;
}

export function mappingOutcomeFields(conversationParticipantCount: number) {
    const score = (kind: AnalysisFrameOpinionListKind) =>
        getAnalysisFrameOpinionListScoreSql({
            kind,
            conversationParticipantCount,
        }).mapWith(Number);
    return {
        agree: metrics.groupAwareConsensusAgree,
        disagree: metrics.groupAwareConsensusDisagree,
        divisiveness: metrics.divisiveness,
        approved: score("agreements"),
        rejected: score("disagreements"),
        divisive: score("divisive"),
    };
}

interface MappingOpinionScores {
    opinionSlugId: string;
    rankable: boolean;
    agree: number | null;
    disagree: number | null;
    divisiveness: number | null;
    approved: number;
    rejected: number;
    divisive: number;
}

// The worker only scores opinions in the vote matrix. Qualification uses raw
// consensus (or relative divisiveness), while ranking weights participation.
export function mappingOutcomes(catalogue: readonly MappingOpinionScores[]) {
    const reportMaxDivisiveness = catalogue.reduce(
        (max, row) => Math.max(max, row.divisiveness ?? 0),
        0,
    );
    const ranked = catalogue.filter((row) => row.rankable);
    const metrics = {
        approved: "agree",
        rejected: "disagree",
        divisive: "divisiveness",
    } as const;
    function outcome(score: keyof typeof metrics) {
        const metric = metrics[score];
        const threshold =
            score === "divisive" ? 0.6 * reportMaxDivisiveness : 0.6;
        const qualifiedOpinionIds: string[] = [];
        const lowerRankedOpinionIds: string[] = [];
        // Stable sort preserves the catalogue's creation time / ID tie-break.
        for (const row of [...ranked].sort((a, b) => b[score] - a[score])) {
            const value = row[metric] ?? 0;
            if (score === "divisive" && value <= 0) continue;
            if (value >= threshold) qualifiedOpinionIds.push(row.opinionSlugId);
            else lowerRankedOpinionIds.push(row.opinionSlugId);
        }
        return { qualifiedOpinionIds, lowerRankedOpinionIds };
    }
    return {
        approved: outcome("approved"),
        rejected: outcome("rejected"),
        divisive: outcome("divisive"),
    };
}
