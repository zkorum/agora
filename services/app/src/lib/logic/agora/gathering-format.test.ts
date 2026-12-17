import { expect, test } from "vitest";

import {
  getGatheringCardFields,
  getGatheringExcerpt,
  getGatheringResponseFields,
} from "./gathering-format.js";

test("only answered fields in the current format are displayed, in format order", () => {
  const format = [
    { fieldId: "title", label: "Idea", required: true, characterLimit: 100 },
    { fieldId: "place", label: "Where?", required: false, characterLimit: 100 },
    { fieldId: "notes", label: "Notes", required: false, characterLimit: 100 },
  ];
  const fields = getGatheringResponseFields({
    responseFormat: format,
    answers: [
      { fieldId: "notes", value: "Line 1\n  Line 2" },
      { fieldId: "removed", value: "An answer to a removed field" },
      { fieldId: "place", value: " \n " },
      { fieldId: "title", value: "Share tools" },
    ],
  });

  expect(fields).toEqual([
    { fieldId: "title", label: "Idea", value: "Share tools" },
    { fieldId: "notes", label: "Notes", value: "Line 1\n  Line 2" },
  ]);
});

test("card previews preserve ordered labels, line breaks and whole graphemes without changing the response", () => {
  const excerpt = `${"a".repeat(119)}👩🏽‍🌾`;
  const fields = [
    { fieldId: "idea", label: "Idea", value: `${excerpt}b` },
    { fieldId: "why", label: "Why?", value: "One line\nAnother line" },
    { fieldId: "when", label: "When?", value: "In spring" },
    { fieldId: "who", label: "Who?", value: "Everyone" },
  ];
  expect(getGatheringCardFields({ fields, locale: "en" })).toEqual([
    { ...fields[0], value: `${excerpt}…` },
    fields[1],
    fields[2],
  ]);
  expect(fields[0].value).toBe(`${excerpt}b`);
  expect(fields).toHaveLength(4);
});

test("a single-line picker excerpt stops at a line break even below its length limit", () => {
  expect(
    getGatheringExcerpt({ text: "First\r\nSecond", limit: 96, locale: "en" }),
  ).toBe("First…");
});
