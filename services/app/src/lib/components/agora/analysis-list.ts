import type { PolisOpinion } from "$logic/agora/polis-analysis.js";
import { foldSearchText } from "$logic/shared/search-highlights.js";

export function createAnalysisSearch<T>({
  rows,
  text,
}: {
  rows: readonly T[];
  text: (row: T) => string | null | undefined;
}) {
  const entries = rows.map((row) => ({
    row,
    value: foldSearchText(text(row) ?? ""),
  }));
  return (query: string): readonly T[] => {
    const terms = foldSearchText(query).trim().split(/\s+/);
    const matches: T[] = [];
    for (const { row, value } of entries) {
      if (value && terms.every((term) => value.includes(term)))
        matches.push(row);
    }
    return matches;
  };
}

function opinionVoteCount({ votes }: PolisOpinion) {
  return votes.agree + votes.disagree + votes.pass;
}

export function mappingOpinionList({
  opinions,
  sort,
  votes,
  origin,
}: {
  opinions: readonly PolisOpinion[];
  sort: "most" | "least" | "newest" | "oldest";
  votes: "all" | "voted" | "unvoted";
  origin: "all" | "seed" | "participant";
}): readonly PolisOpinion[] {
  const rows = opinions.filter((opinion) => {
    const hasVotes = opinionVoteCount(opinion) > 0;
    if (votes !== "all" && hasVotes !== (votes === "voted")) return false;
    if (origin === "all") return true;
    return origin === "seed"
      ? opinion.identity.kind === "seed"
      : opinion.identity.kind === "submitted" ||
          opinion.identity.kind === "deleted-account";
  });
  if (sort === "most" || sort === "least") {
    const direction = sort === "most" ? -1 : 1;
    return rows.sort(
      (a, b) => direction * (opinionVoteCount(a) - opinionVoteCount(b)),
    );
  }
  // The catalogue is newest first, even when public attribution omits dates.
  return sort === "oldest" ? rows.reverse() : rows;
}
