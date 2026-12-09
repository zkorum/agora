import { describe, expect, it } from "vitest";

import { createParticipantComparisonSession } from "./participant-comparison-tasks.js";

describe("participant comparison progress", () => {
  const items = ["a", "b", "c", "d"].map((id) => ({ id }));

  it("counts inferred pairs and asks only for the remaining comparison", () => {
    const first = { set: ["a", "b", "c", "d"], best: "b", worst: "c" };
    const ballot = createParticipantComparisonSession({ method: "bws", items });
    const remaining = ballot.advance(first);
    expect(remaining.progressPercent).toBe(83);
    expect(remaining.ranking).toBeUndefined();
    expect(remaining.nextTask?.candidates).toEqual([items[0], items[3]]);
    expect(
      ballot.advance({
        set: ["a", "d"],
        best: "d",
        worst: "a",
      }),
    ).toEqual({
      progressPercent: 100,
      nextTask: undefined,
      ranking: [items[1], items[3], items[0], items[2]],
    });
    const revised = createParticipantComparisonSession({
      method: "bws",
      items,
      rounds: [first],
    });
    expect(revised.initialStep).toEqual(remaining);
    expect(
      revised.advance({ set: ["a", "d"], best: "a", worst: "d" }).ranking,
    ).toEqual([items[1], items[0], items[3], items[2]]);
  });
});
