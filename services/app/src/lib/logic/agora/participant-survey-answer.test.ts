import { expect, it } from "vitest";

import {
  matchesSurveyAnswer,
  savedSurveyAnswer,
  validSurveyOptionText,
} from "./participant-survey-answer.js";

it("confirms the exact text for each choice, including text-only edits and clearing", () => {
  const expected = savedSurveyAnswer({
    selected: ["a", "b"],
    optionTextValues: { a: " detail ", b: "  " },
  });
  const actual = { optionSlugIds: ["b", "a"] };
  expect(matchesSurveyAnswer({ expected, actual })).toBe(false);
  const mismatches: Record<string, string>[] = [
    { a: "old" },
    { b: "detail" },
    { a: "detail", b: "old" },
  ];
  for (const optionTextValues of mismatches)
    expect(
      matchesSurveyAnswer({
        expected,
        actual: { ...actual, optionTextValues },
      }),
    ).toBe(false);
  const saved = { ...actual, optionTextValues: { a: "detail" } };
  expect(matchesSurveyAnswer({ expected, actual: saved })).toBe(true);
  const cleared = savedSurveyAnswer({
    selected: ["a", "b"],
    optionTextValues: { a: " \n" },
  });
  expect(cleared.optionTextValues).toEqual({});
  expect(matchesSurveyAnswer({ expected: cleared, actual: saved })).toBe(false);
  expect(matchesSurveyAnswer({ expected: cleared, actual })).toBe(true);
});

it("counts the text limit in UTF-16 units and rejects unpaired surrogates", () => {
  const limit = "🚲".repeat(250);
  expect(validSurveyOptionText(limit)).toBe(true);
  expect(validSurveyOptionText(`${limit}a`)).toBe(false);
  expect(validSurveyOptionText(limit.slice(1))).toBe(false);
});
