import { qvCreditsToChangeVote } from "../../../../../shared/src/utils/qv.js";

export interface QvAllocationRow {
  readonly id: string;
  readonly content: string;
  readonly votes: number;
}

type SubmittedAllocation = Pick<QvAllocationRow, "content" | "votes">;
export type SubmittedQvBallot = ReadonlyMap<string, SubmittedAllocation>;

export function submittedQvBallot(
  rows: readonly QvAllocationRow[],
): SubmittedQvBallot {
  const ballot = new Map<string, SubmittedAllocation>();
  for (const { id, content, votes } of rows) {
    if (votes !== 0) ballot.set(id, { content, votes });
  }
  return ballot;
}

export function restoreQvRows({
  items,
  ballot,
}: {
  items: readonly Omit<QvAllocationRow, "votes">[];
  ballot: SubmittedQvBallot | undefined;
}): readonly QvAllocationRow[] {
  return items.map(({ id, content }) => {
    const saved = ballot?.get(id);
    // The local preview has no item version. Never transfer a vote to revised wording.
    const votes = saved?.content === content ? saved.votes : 0;
    return { id, content, votes };
  });
}

export interface QvAllocationChange {
  id: string;
  direction: "fewer" | "more";
}

export function getRemainingCredits({
  rows,
  totalCredits,
}: {
  rows: readonly Pick<QvAllocationRow, "votes">[];
  totalCredits: number;
}): number {
  return totalCredits - rows.reduce((spent, row) => spent + row.votes ** 2, 0);
}

export function canChangeAllocation({
  votes,
  direction,
  remainingCredits,
  voteLimit,
  allowOpposition = true,
}: {
  votes: number;
  direction: QvAllocationChange["direction"];
  remainingCredits: number;
  voteLimit: number | undefined;
  allowOpposition?: boolean;
}): boolean {
  const nextVotes = votes + (direction === "more" ? 1 : -1);
  const additionalCost = qvCreditsToChangeVote({
    currentVotes: votes,
    nextVotes,
  });
  // A lowered allowance or limit must not trap an existing draft above it.
  if (additionalCost <= 0) return true;
  return (
    (allowOpposition || nextVotes >= 0) &&
    (voteLimit === undefined || Math.abs(nextVotes) <= voteLimit) &&
    additionalCost <= remainingCredits
  );
}
