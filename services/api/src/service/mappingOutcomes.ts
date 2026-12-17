interface MappingOpinionScores {
    opinionSlugId: string;
    metricId: number | null;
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
    const ranked = catalogue.filter((row) => row.metricId !== null);
    const maxDivisiveness = ranked.reduce(
        (max, row) => Math.max(max, row.divisiveness ?? 0),
        0,
    );
    const metrics = {
        approved: "agree",
        rejected: "disagree",
        divisive: "divisiveness",
    } as const;
    function outcome(score: keyof typeof metrics) {
        const metric = metrics[score];
        const threshold = 0.6 * (score === "divisive" ? maxDivisiveness : 1);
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
