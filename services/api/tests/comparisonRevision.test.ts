import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { applyComparisonChange } from "../src/service/comparisonBallot.js";
import { generateCandidateSets } from "../src/service/comparisonRouting.js";

const ab = { best: "a", worst: "b", set: ["a", "b"] };
const ba = { ...ab, best: "b", worst: "a" };
const ac = { best: "a", worst: "c", set: ["a", "c"] };
const cb = { best: "c", worst: "b", set: ["c", "b"] };
const bc = { ...cb, best: "b", worst: "c" };
const request = {
    conversationSlugId: "activity",
    revision: "a".repeat(64),
    operationId: randomUUID(),
    comparisonMethod: "pairwise",
    position: 0,
    answer: ba,
    discardCount: 0,
} satisfies Parameters<typeof applyComparisonChange>[0]["request"];
const items = ["a", "b", "c"];

test("an edit keeps redundant preferences and rejects stale withdrawal counts", () => {
    const previous = [ab, ac, bc];
    expect(applyComparisonChange({ items, previous, request })).toMatchObject({
        comparisons: [ba, ac, bc],
        ranking: ["b", "a", "c"],
        isComplete: true,
    });
    expect(() =>
        applyComparisonChange({ items, previous: [ab, ac, cb], request }),
    ).toThrow();
    expect(
        applyComparisonChange({
            items,
            previous: [ab, ac, cb],
            request: { ...request, discardCount: 1 },
        }),
    ).toMatchObject({
        comparisons: [ba, ac],
        ranking: ["b", "a", "c"],
    });
});

test("withdrawal reopens a completed ballot and routing offers only the unresolved pair", () => {
    const result = applyComparisonChange({
        items,
        previous: [ab, ac, cb],
        request: { ...request, position: 1, answer: null },
    });
    expect(result).toMatchObject({
        comparisons: [ab, cb],
        ranking: null,
        isComplete: false,
    });
    const [next] = generateCandidateSets({
        items,
        userComparisons: result.comparisons,
        globalUncertainty: new Map(),
        bufferSize: 1,
        candidateSetSize: 2,
    });
    expect(next?.sort()).toEqual(["a", "c"]);
    expect(() =>
        applyComparisonChange({
            items,
            previous: result.comparisons,
            request: { ...request, position: 2 },
        }),
    ).toThrow();
});

test("one contradictory relation removes a whole BWS answer", () => {
    const first = { best: "a", worst: "d", set: ["a", "b", "c", "d"] };
    const second = { best: "b", worst: "e", set: ["b", "c", "e"] };
    const last = { best: "d", worst: "e", set: ["d", "e"] };
    const revised = { ...first, best: "c" };
    const ballot = {
        items: [...items, "d", "e"],
        previous: [first, second, last],
        request: {
            ...request,
            comparisonMethod: "bws",
            answer: revised,
            discardCount: 1,
        },
    } satisfies Parameters<typeof applyComparisonChange>[0];
    const result = applyComparisonChange(ballot);
    expect(result.comparisons).toEqual([revised, last]);
});

test("reversing a redundant choice can move its receipt to an earlier position", () => {
    expect(
        applyComparisonChange({
            items,
            previous: [ba, ac, bc],
            request: {
                ...request,
                position: 2,
                answer: cb,
                discardCount: 1,
            },
        }),
    ).toMatchObject({
        operation: { position: 1, removedPositions: [1] },
        comparisons: [ba, cb],
        ranking: ["c", "b", "a"],
    });
});
