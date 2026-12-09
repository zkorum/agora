import type {
  ComparisonAnswer,
  RankingMode,
} from "../../../../../shared/src/types/zod.js";
import {
  type ComparisonEngine,
  createComparisonEngine,
} from "../../../../../shared/src/utils/comparisonEngine.js";
import {
  getComparisonCandidateSetSize,
  getComparisonProgressPercent,
} from "../../../../../shared/src/utils/comparisonPresentation.js";

/** The demo routes its own offers. Vue uses the same ranking engine with
 * server-supplied offers. Only completed answers enter the ranking history. */
export function createParticipantComparisonSession<
  Item extends { id: string },
>({
  method,
  items,
  rounds = [],
}: {
  method: RankingMode;
  items: readonly Item[];
  rounds?: readonly ComparisonAnswer[];
}) {
  const limit = getComparisonCandidateSetSize(method);
  let engine: ComparisonEngine | undefined;
  let firstUnresolvedIndex = 0;

  function record(answer: ComparisonAnswer) {
    engine ??= createComparisonEngine(items.map(({ id }) => id));
    engine.recordAnswer(answer);
  }

  // Use catalog order to grow a single set of mutually unresolved items.
  // Querying individual pairs avoids building a second matrix on every Next.
  function nextTask() {
    // Recording more answers cannot reopen a resolved pair. A revision
    // creates a new session, so only that session needs to start over.
    while (firstUnresolvedIndex < items.length - 1) {
      const candidates = [items[firstUnresolvedIndex]];
      for (
        let i = firstUnresolvedIndex + 1;
        i < items.length && candidates.length < limit;
        i++
      ) {
        const item = items[i];
        const eligible = candidates.every(
          ({ id }) =>
            !engine || engine.isPairUnordered({ first: id, second: item.id }),
        );
        if (eligible) candidates.push(item);
      }
      if (candidates.length >= 2)
        return {
          id: JSON.stringify(candidates.map(({ id }) => id)),
          candidates,
        };
      firstUnresolvedIndex++;
    }
    return undefined;
  }

  function step() {
    const rankedIds = engine?.result;
    if (rankedIds) {
      const byId = new Map(items.map((item) => [item.id, item]));
      const ranking: readonly Item[] = rankedIds.map((id) => {
        const item = byId.get(id);
        if (!item) throw new Error("Ranked item is missing from the ballot");
        return item;
      });
      return { nextTask: undefined, progressPercent: 100, ranking };
    }
    return {
      nextTask: nextTask(),
      progressPercent: engine ? getComparisonProgressPercent(engine) : 0,
      ranking: undefined,
    };
  }

  for (const round of rounds) record(round);
  return {
    initialStep: step(),
    advance(answer: ComparisonAnswer) {
      record(answer);
      return step();
    },
  };
}
