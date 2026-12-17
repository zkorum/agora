import { describe, expect, it } from "vitest";

import { compareEdit } from "./compare-edit.js";

describe("compareEdit", () => {
  it.each([
    ["before", "before", "current"],
    ["elsewhere", "before", "current"],
    ["same", "same", "current"],
    ["before", "new", "mine"],
    ["elsewhere", "new", "conflict"],
  ])("current: %s, mine: %s → %s", (current, mine, result) => {
    expect(compareEdit({ original: "before", current, mine })).toBe(result);
  });

  it("does not combine individually changed parts of one dependent setting", () => {
    expect(
      compareEdit({
        original: { min: 1, max: 10 },
        current: { min: 8, max: 10 },
        mine: { min: 1, max: 3 },
        equals: ({ left, right }) =>
          left.min === right.min && left.max === right.max,
      }),
    ).toBe("conflict");
  });
});
