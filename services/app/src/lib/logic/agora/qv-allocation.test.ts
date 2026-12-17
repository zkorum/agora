import { describe, expect, it } from "vitest";

import {
  canChangeAllocation,
  getRemainingCredits,
  restoreQvRows,
  submittedQvBallot,
} from "./qv-allocation.js";

it("keeps votes across reordering without transferring them to revised or replacement statements", () => {
  const ballot = submittedQvBallot([
    { id: "park", content: "Extend park hours", votes: 2 },
    { id: "bus", content: "Add a night bus", votes: -3 },
    { id: "library", content: "Open on Sundays", votes: 1 },
  ]);
  const items = [
    { id: "bus", content: "Add a night bus" },
    { id: "library", content: "Close on Sundays" },
    { id: "another-park", content: "Extend park hours" },
  ];

  expect(restoreQvRows({ items, ballot }).map((row) => row.votes)).toEqual([
    -3, 0, 0,
  ]);
});

describe("quadratic allocation budget", () => {
  it.each([
    { votes: [], remaining: 100 },
    { votes: [7, 0, -4], remaining: 35 },
    { votes: [6, 0, -4], remaining: 48 },
    { votes: [7, 0, -3], remaining: 42 },
  ])(
    "leaves $remaining credits after allocating $votes",
    ({ votes, remaining }) => {
      const rows = votes.map((votes) => ({ votes }));
      expect(getRemainingCredits({ rows, totalCredits: 100 })).toBe(remaining);
    },
  );

  it.each(["more", "fewer"] as const)(
    "charges one credit for the first vote in the %s direction",
    (direction) => {
      const first = { votes: 0, direction, voteLimit: undefined };
      expect(canChangeAllocation({ ...first, remainingCredits: 0 })).toBe(
        false,
      );
      expect(canChangeAllocation({ ...first, remainingCredits: 1 })).toBe(true);
    },
  );

  it.each([
    { votes: 2, direction: "more" },
    { votes: -2, direction: "fewer" },
  ] satisfies { votes: number; direction: "fewer" | "more" }[])(
    "checks both marginal cost and the preview limit when increasing the magnitude of $votes votes",
    (change) => {
      const next = { ...change, voteLimit: undefined };
      expect(canChangeAllocation({ ...next, remainingCredits: 4 })).toBe(false);
      expect(canChangeAllocation({ ...next, remainingCredits: 5 })).toBe(true);
      expect(
        canChangeAllocation({ ...change, remainingCredits: 5, voteLimit: 2 }),
      ).toBe(false);
    },
  );

  it("allows refunding, but not adding, opposition on a support-only ballot", () => {
    const policy = {
      allowOpposition: false,
      remainingCredits: 100,
      voteLimit: undefined,
    };
    expect(
      canChangeAllocation({ ...policy, votes: 0, direction: "fewer" }),
    ).toBe(false);
    expect(
      canChangeAllocation({ ...policy, votes: -2, direction: "fewer" }),
    ).toBe(false);
    expect(
      canChangeAllocation({ ...policy, votes: -2, direction: "more" }),
    ).toBe(true);
  });

  it.each([
    { votes: 7, direction: "fewer" },
    { votes: -7, direction: "more" },
  ] satisfies { votes: number; direction: "fewer" | "more" }[])(
    "allows refunds at $votes votes even with no credits or a lowered limit",
    (change) => {
      expect(
        canChangeAllocation({
          ...change,
          remainingCredits: 0,
          voteLimit: undefined,
        }),
      ).toBe(true);
      expect(
        canChangeAllocation({ ...change, remainingCredits: -10, voteLimit: 3 }),
      ).toBe(true);
    },
  );
});
