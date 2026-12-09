/** **** WARNING: GENERATED FROM SHARED DIRECTORY, DO NOT MODIFY THIS FILE DIRECTLY! **** **/
import { z } from "zod";
import { PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD } from "../shared.js";

function isPublicCount(count: number): boolean {
    return count === 0 || count >= PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD;
}

const eligibleBallots = z.int().min(PUBLIC_AGGREGATE_SUPPRESSION_THRESHOLD);
const ballotCount = z.union([z.literal(0), eligibleBallots]);
const measuredSource = z.strictObject({
    status: z.literal("measured"),
    matchedBallots: ballotCount,
});
const source = z.discriminatedUnion("status", [
    measuredSource,
    z.strictObject({ status: z.literal("omitted") }),
]);

const measuredCoverage = z.strictObject({
    status: z.literal("measured"),
    eligibleBallots,
    matchedAnySource: ballotCount,
    matchedEverySource: ballotCount,
    sources: z.array(measuredSource).min(1),
});

function hasConsistentCounts(
    coverage: z.infer<typeof measuredCoverage>,
): boolean {
    const { eligibleBallots, matchedAnySource, matchedEverySource, sources } =
        coverage;
    const partial = matchedAnySource - matchedEverySource;
    if (
        !isPublicCount(eligibleBallots - matchedAnySource) ||
        !isPublicCount(partial)
    )
        return false;

    // Each partially matched ballot must appear in at least one source and
    // be absent from at least one. For a single source, no such ballot exists.
    let matches = 0;
    let misses = 0;
    for (const { matchedBallots } of sources) {
        const present = matchedBallots - matchedEverySource;
        const absent = matchedAnySource - matchedBallots;
        if (!isPublicCount(present) || !isPublicCount(absent)) return false;
        matches += present;
        misses += absent;
    }
    return matches >= partial && misses >= partial;
}

/** Counts are in published source order. The producer must check audience access
 * and private source-presence cells: the public margins cannot prove those safe. */
export const pluralCoverageSchema = z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("withheld") }),
    measuredCoverage.refine(hasConsistentCounts),
    z
        .strictObject({
            status: z.literal("sourcesOmitted"),
            eligibleBallots,
            sources: z.array(source).min(1),
        })
        .refine(
            ({ eligibleBallots, sources }) =>
                sources.some((entry) => entry.status === "omitted") &&
                sources.every(
                    (entry) =>
                        entry.status === "omitted" ||
                        isPublicCount(eligibleBallots - entry.matchedBallots),
                ),
        ),
]);

export type PluralCoverage = z.infer<typeof pluralCoverageSchema>;
