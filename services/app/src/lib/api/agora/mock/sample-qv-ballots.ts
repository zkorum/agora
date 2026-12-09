import type { MappingGroupSolution } from "$logic/agora/polis-analysis.js";
import { hasSmallPublicSurveyCount } from "$logic/agora/polis-survey-visibility.js";

import type { PluralCoverage } from "../../../../../../shared/src/types/pluralCoverage.js";

// Fixed synthetic people, indexed only within this fixture. Never join these
// slots to a participant identity or their in-memory survey response.
interface Ballot {
  votes: readonly [number, number, number, number, number];
  age?: number;
  location?: number;
  cohort?: number;
}

const original: readonly Ballot[] = [
  { votes: [2, 1, 1, -1, 0], age: 0, cohort: 0 },
  { votes: [2, 2, -1, -2, 0], age: 1, cohort: 2 },
  { votes: [2, 1, 0, 1, 0], cohort: 4 },
  { votes: [1, 1, 0, 1, 0] },
];
const riverside: readonly Ballot[] = [
  { votes: [0, 1, 1, 0, 0], age: 0, location: 0, cohort: 0 },
  { votes: [0, 1, -1, 0, 0], age: 0, location: 1, cohort: 1 },
  { votes: [0, 1, 0, 0, 0], age: 1, location: 0, cohort: 2 },
  { votes: [0, 1, 0, 0, 0], age: 1, location: 1, cohort: 3 },
  { votes: [0, 1, 0, 0, 0], age: 1, cohort: 4 },
  { votes: [1, 0, 0, 1, 0], location: 1, cohort: 5 },
  { votes: [1, 0, 0, 1, 0], location: 0 },
  { votes: [1, 0, 0, -1, 0], location: 1 },
  { votes: [1, 0, 0, -1, 0] },
  { votes: [1, 0, 0, -1, 0] },
  { votes: [1, 0, 0, 0, 0] },
  { votes: [1, 0, 0, 0, 0] },
];
export function sampleQvBallots(capture: "riverside-groups" | undefined) {
  return capture ? riverside : original;
}

export type SampleGroupSource =
  | { kind: "age" | "location" | "unmatched" | "omitted" }
  | { kind: "linkedSurveyAnswer"; answers: readonly (number | undefined)[] }
  | {
      kind: "mapping";
      solution: MappingGroupSolution;
      partition: readonly (readonly number[])[];
    };

// Original survey answer slots, independent of the Mapping's opinion groups.
// An absent slot is not a "skipped" group. The two captures are distinct.
const linkedAnswers = new Map<
  string,
  {
    original: readonly (number | undefined)[];
    riverside: readonly (number | undefined)[];
  }
>([
  [
    "39a2ca95-4f3e-4d19-8f61-cddfb944ee93",
    { original: [0, 0, 1], riverside: [0, 1, 1, 2, 0, undefined, 2, 1] },
  ],
  [
    "8a014982-fd90-4f67-9ed1-8044d271f0ea",
    {
      original: [1, undefined, 0, 2],
      riverside: [1, 1, 2, undefined, 0, 1, 2],
    },
  ],
  [
    "3ebeb816-c5cd-45c8-8eb9-d394156a90c9",
    { original: [undefined, 0, 0], riverside: [0, undefined, 1, 1, 0, 2] },
  ],
  [
    "9040937f-d28d-442d-a280-db2593f540e0",
    { original: [2, 2, 1, 0], riverside: [2, 1, 1, 2, undefined, 0, 0, 2] },
  ],
]);
export function capturedLinkedQuestion({
  questionId,
  capture,
}: {
  questionId: string;
  capture: "riverside-groups" | undefined;
}): SampleGroupSource | undefined {
  const record = linkedAnswers.get(questionId.toLowerCase());
  return (
    record && {
      kind: "linkedSurveyAnswer",
      answers: capture ? record.riverside : record.original,
    }
  );
}

function membership({
  ballot,
  source,
  index,
}: {
  ballot: Ballot;
  source: SampleGroupSource;
  index: number;
}) {
  switch (source.kind) {
    case "age":
      return ballot.age;
    case "linkedSurveyAnswer":
      return source.answers[index];
    case "location":
      return ballot.location;
    case "mapping": {
      const { cohort } = ballot;
      if (cohort === undefined) return undefined;
      const index = source.partition.findIndex((group) =>
        group.includes(cohort),
      );
      return index < 0 ? undefined : index;
    }
    case "omitted":
    case "unmatched":
      return undefined;
  }
}

/** Direct pair-of-groups COCM (plural-qf d88292d), deliberately bounded to
 * the four/twelve synthetic ballots. Unmatched credits stay inside the root.
 * The production worker owns the sparse, high-precision implementation. */
export function samplePluralTally({
  ballots,
  sources,
}: {
  ballots: readonly Ballot[];
  sources: readonly SampleGroupSource[];
}) {
  const matchedSources = ballots.map((): number[] => []);
  const groups: number[][] = [];
  const matched: (number | undefined)[] = [];
  for (const [sourceIndex, source] of sources.entries()) {
    if (source.kind === "omitted") {
      matched.push(undefined);
      continue;
    }
    const members = new Map<number, number[]>();
    let count = 0;
    ballots.forEach((ballot, index) => {
      const group = membership({ ballot, source, index });
      if (group === undefined) return;
      const slots = members.get(group);
      if (slots) slots.push(index);
      else members.set(group, [index]);
      matchedSources[index].push(sourceIndex);
      count++;
    });
    matched.push(count);
    groups.push(...members.values());
  }
  const connected = ballots.map(() => new Set<number>());
  for (const group of groups)
    for (const i of group) for (const j of group) connected[i].add(j);
  function coverage(): PluralCoverage {
    let matchedAnySource = 0;
    let matchedEverySource = 0;
    const ballotsBySourceCombination = new Map<string, number>();
    for (const matches of matchedSources) {
      if (matches.length > 0) matchedAnySource++;
      if (matches.length === sources.length) matchedEverySource++;
      const key = matches.join(",");
      ballotsBySourceCombination.set(
        key,
        (ballotsBySourceCombination.get(key) ?? 0) + 1,
      );
    }
    // Every displayed count is a sum of these disjoint populations.
    if (
      !ballots.length ||
      hasSmallPublicSurveyCount([...ballotsBySourceCombination.values()])
    )
      return { status: "withheld" };
    if (!matched.every((count) => count !== undefined))
      return {
        status: "sourcesOmitted",
        eligibleBallots: ballots.length,
        sources: matched.map((matchedBallots) =>
          matchedBallots === undefined
            ? { status: "omitted" }
            : { status: "measured", matchedBallots },
        ),
      };
    return {
      status: "measured",
      eligibleBallots: ballots.length,
      matchedAnySource,
      matchedEverySource,
      sources: matched.map((matchedBallots) => ({
        status: "measured",
        matchedBallots,
      })),
    };
  }
  function side({ item, sign }: { item: number; sign: 1 | -1 }) {
    const votes = ballots.map((ballot) =>
      Math.max(0, sign * ballot.votes[item]),
    );
    let funding = votes.reduce((sum, vote) => sum + vote ** 2, 0);
    function towards({ from, to }: { from: number[]; to: number[] }) {
      return from.reduce(
        (sum, i) =>
          sum +
          (to.some((j) => connected[i].has(j)) ? votes[i] : votes[i] ** 2) /
            matchedSources[i].length,
        0,
      );
    }
    for (const [i, from] of groups.entries())
      for (let j = i + 1; j < groups.length; j++) {
        const to = groups[j];
        funding +=
          2 *
          Math.sqrt(towards({ from, to }) * towards({ from: to, to: from }));
      }
    return Math.sqrt(funding);
  }
  return {
    coverage: coverage(),
    score(item: number) {
      const net = side({ item, sign: 1 }) - side({ item, sign: -1 });
      return Number(net.toFixed(2)) || 0;
    },
  };
}
