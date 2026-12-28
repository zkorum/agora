import { expect, test } from "vitest";

import { comparisonChange, comparisonTurn } from "./comparison-turn.js";

const initial = { best: "parks", worst: "parking" };
const revised = { best: "parking", worst: "parks" };

test("a late save cannot turn the page over a replacement or a cancellation", () => {
  const turn = {
    advanceRequested: true,
    active: true,
    phase: "idle",
  } as const;
  const change = comparisonChange({
    selection: revised,
    saved: initial,
    conflicts: 0,
  });
  expect(comparisonTurn({ ...turn, change, phase: "sending" })).toBe("sending");
  expect(comparisonTurn({ ...turn, change })).toBe("save");
  expect(comparisonTurn({ ...turn, change, phase: "unconfirmed" })).toBe(
    "check-again",
  );
  const cleared = comparisonChange({
    selection: { best: "parking" },
    saved: revised,
    conflicts: 0,
  });
  expect(comparisonTurn({ ...turn, change: cleared })).toBe("cancel");
});

test("returning to the original choice during a save needs no correction", () => {
  const turn = {
    change: comparisonChange({
      saved: initial,
      selection: initial,
      conflicts: 0,
    }),
    active: true,
    phase: "idle",
    advanceRequested: true,
  } as const;
  expect(comparisonTurn(turn)).toBe("advance");
  expect(comparisonTurn({ ...turn, active: false })).toBe("stay");
  expect(comparisonTurn({ ...turn, advanceRequested: false })).toBe("stay");
  expect(comparisonTurn({ ...turn, phase: "interrupted" })).toBe("stay");
});

test("an incomplete new set stays local", () => {
  for (const selection of [{}, { worst: "a" }, { best: "a", worst: "a" }]) {
    const turn = {
      active: true,
      phase: "idle",
      advanceRequested: true,
    } as const;
    expect(
      comparisonTurn({
        ...turn,
        change: comparisonChange({
          selection,
          saved: undefined,
          conflicts: 0,
        }),
      }),
    ).toBe("stay");
  }
});

test("a replacement that removes conflicting answers needs approval", () => {
  expect(
    comparisonTurn({
      active: true,
      phase: "idle",
      advanceRequested: true,
      change: comparisonChange({
        selection: revised,
        saved: initial,
        conflicts: 1,
      }),
    }),
  ).toBe("confirm-removal");
});
