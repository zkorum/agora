import { expect, test } from "vitest";

import { liveEmailUpdateBookmark } from "./email-update-navigation.js";

const projectSlugId = "rZf4Wsd";

function readBookmark(search: string, view?: string) {
  return liveEmailUpdateBookmark({
    projectSlugId,
    searchParams: new URLSearchParams(search),
    view,
  });
}

test("a suggested activity does not restrict the composer to that activity", () => {
  expect(readBookmark("suggest=budgetQ1", "new")).toEqual({
    scope: { projectSlugId, conversationSlugId: undefined },
    suggestedConversationSlugId: "budgetQ1",
  });
});

test("a fixed activity scopes both the composer and sent history", () => {
  for (const view of ["new", undefined]) {
    expect(readBookmark("activity=budgetQ1", view)?.scope).toEqual({
      projectSlugId,
      conversationSlugId: "budgetQ1",
    });
  }
});

test("invalid or conflicting activity parameters are not widened to the project", () => {
  for (const search of [
    "activity=",
    "activity=invalid%2F",
    "activity=budgetQ1&suggest=budgetQ1",
    "suggest=budgetQ1&suggest=budgetQ1",
  ]) {
    expect(readBookmark(search, "new"), search).toBeUndefined();
  }
  expect(readBookmark("suggest=budgetQ1")).toBeUndefined();
});
