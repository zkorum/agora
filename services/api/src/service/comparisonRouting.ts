/**
 * Server-side comparison routing — generates candidate sets for voting.
 *
 * Uses greedy set cover over the user's unresolved pairs. Each task contains
 * only mutually unresolved items, so it does not ask participants to revisit
 * established orderings. Co-appearance alone does not resolve the relative
 * order of the middle items in a BWS task.
 *
 * Pure function — no DB access.
 */

import type { ComparisonAnswer, RankingMode } from "@/shared/types/zod.js";
import { getComparisonCandidateSetSize } from "@/shared/utils/comparisonPresentation.js";
import { buildComparisonMatrix } from "./comparisonEngine.js";
import { fisherYatesShuffle } from "@/utils/comparisonUtils.js";

export function nextComparisonCandidates({
    comparisons,
    items,
    uncertainty,
    comparisonMethod,
}: {
    comparisons: ComparisonAnswer[];
    items: string[];
    uncertainty: Map<string, number>;
    comparisonMethod: RankingMode;
}) {
    return generateCandidateSets({
        userComparisons: comparisons,
        items,
        globalUncertainty: uncertainty,
        bufferSize: 1,
        candidateSetSize: getComparisonCandidateSetSize(comparisonMethod),
    });
}

function setSignature(items: readonly string[]): string {
    return JSON.stringify(items.toSorted());
}

interface RoutingCandidate {
    item: string;
    unresolvedWith: ReadonlySet<string>;
    uncertainty: number;
}

function buildCandidatePool({
    unorderedPairs,
    globalUncertainty,
}: {
    unorderedPairs: [string, string][];
    globalUncertainty: ReadonlyMap<string, number>;
}): RoutingCandidate[] {
    const adjacency = new Map<string, Set<string>>();
    for (const [a, b] of unorderedPairs) {
        if (!adjacency.has(a)) adjacency.set(a, new Set());
        if (!adjacency.has(b)) adjacency.set(b, new Set());
        adjacency.get(a)?.add(b);
        adjacency.get(b)?.add(a);
    }
    // On equal coverage and exposure, more possible partners give the
    // greedy selection a better chance of filling the task.
    return Array.from(adjacency, ([item, unresolvedWith]) => ({
        item,
        unresolvedWith,
        uncertainty: globalUncertainty.get(item) ?? 0,
    })).sort((a, b) => b.unresolvedWith.size - a.unresolvedWith.size);
}

/**
 * At each pick, prefer new pair coverage within the buffer, then underexposure.
 * Only partners unresolved against every pick so far can extend the task.
 */
function buildOneSet({
    pool,
    size,
    bufferedPairs,
}: {
    pool: RoutingCandidate[];
    size: number;
    bufferedPairs: ReadonlySet<string>;
}): string[] {
    const selected: string[] = [];
    let eligible = pool;
    while (selected.length < size && eligible.length > 0) {
        let best = eligible[0];
        let mostUncovered = -1;
        for (const candidate of eligible) {
            let uncovered =
                selected.length === 0
                    ? candidate.unresolvedWith.size
                    : selected.length;
            if (bufferedPairs.size > 0) {
                const partners =
                    selected.length === 0 ? candidate.unresolvedWith : selected;
                for (const partner of partners) {
                    const pair = setSignature([candidate.item, partner]);
                    if (bufferedPairs.has(pair)) uncovered--;
                }
            }
            if (
                uncovered > mostUncovered ||
                (uncovered === mostUncovered &&
                    candidate.uncertainty > best.uncertainty)
            ) {
                best = candidate;
                mostUncovered = uncovered;
            }
        }
        selected.push(best.item);
        eligible = eligible.filter(({ item }) => best.unresolvedWith.has(item));
    }

    return selected;
}

/** Co-appearance counts towards coverage within this buffer only. */
function markPairsCovered({
    set,
    bufferedPairs,
}: {
    set: string[];
    bufferedPairs: Set<string>;
}): void {
    for (let i = 0; i < set.length; i++) {
        for (let j = i + 1; j < set.length; j++) {
            bufferedPairs.add(setSignature([set[i], set[j]]));
        }
    }
}

/**
 * Generate candidate sets for a user's next comparison rounds.
 *
 * Algorithm:
 * 1. Build user's comparison matrix → find unordered items
 * 2. Greedily group mutually unresolved items, favoring new pair coverage
 *    and underexposed items. Return a smaller set when it cannot grow further.
 * 3. Sets are shuffled (Fisher-Yates) to prevent position bias
 */
export function generateCandidateSets({
    userComparisons,
    items,
    globalUncertainty,
    bufferSize,
    candidateSetSize = 4,
}: {
    userComparisons: ComparisonAnswer[];
    items: string[];
    globalUncertainty: Map<string, number>;
    bufferSize: number;
    candidateSetSize?: number;
}): string[][] {
    if (items.length < 2 || bufferSize <= 0) return [];

    const { applyComparison, getUnorderedPairs } = buildComparisonMatrix({
        items,
    });
    for (const comparison of userComparisons) {
        applyComparison(comparison);
    }

    const unorderedPairs = getUnorderedPairs();
    if (unorderedPairs.length === 0) return [];

    const pool = buildCandidatePool({ unorderedPairs, globalUncertainty });
    const bufferedPairs = new Set<string>();
    const candidateSets: string[][] = [];
    const usedSignatures = new Set<string>();

    while (candidateSets.length < bufferSize) {
        if (bufferedPairs.size === unorderedPairs.length) bufferedPairs.clear();

        // If a set duplicates an earlier one, rotate the pool and retry to
        // give candidates with tied scores a chance to produce a new set.
        let nextSet: string[] | undefined;
        for (let offset = 0; offset < pool.length; offset++) {
            const rotatedPool =
                offset === 0
                    ? pool
                    : [...pool.slice(offset), ...pool.slice(0, offset)];

            const set = buildOneSet({
                pool: rotatedPool,
                size: candidateSetSize,
                bufferedPairs,
            });
            if (set.length < 2) return candidateSets;
            const signature = setSignature(set);
            if (usedSignatures.has(signature)) continue;
            usedSignatures.add(signature);
            nextSet = set;
            break;
        }

        if (nextSet === undefined) break;
        candidateSets.push(fisherYatesShuffle(nextSet));
        markPairsCovered({ set: nextSet, bufferedPairs });
    }

    return candidateSets;
}
